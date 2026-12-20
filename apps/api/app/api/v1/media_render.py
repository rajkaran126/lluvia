"""Slideshow videos (spec §22.4): queue a render; the worker makes it with FFmpeg. Plus, monthly quota."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile, local_today
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import MediaAsset, MediaRenderJob, Profile, VoiceGreeting
from app.schemas import UsageMeter
from app.services import render
from app.services.media import get_media_store
from app.services.usage import charge, has_feature, meter_usage

router = APIRouter(tags=["media"])


class SlideshowIn(BaseModel):
    title: str = Field(default="", max_length=80)
    asset_ids: list[uuid.UUID] = Field(min_length=2, max_length=20)
    seconds_per_photo: float = Field(default=3, ge=2, le=6)
    clip_id: uuid.UUID | None = None


class SlideshowOut(BaseModel):
    id: uuid.UUID
    title: str
    status: str
    error: str | None
    url: str | None
    photos: int
    created_at: str


class SlideshowStatus(BaseModel):
    available: bool
    on_plan: bool
    usage: UsageMeter


async def _out(session: AsyncSession, j: MediaRenderJob, request: Request) -> SlideshowOut:
    url = None
    if j.output_asset_id:
        a = await session.get(MediaAsset, j.output_asset_id)
        if a is not None and a.deleted_at is None:
            url = await get_media_store(render.BUCKET).signed_url(a.storage_path, str(request.base_url))
    return SlideshowOut(id=j.id, title=j.title, status=j.status, error=j.error, url=url,
                        photos=len(j.input.get("asset_ids", [])), created_at=j.created_at.isoformat())


@router.get("/slideshows/status", response_model=SlideshowStatus)
async def slideshow_status(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    used, limit = await meter_usage(session, profile.id, "video_renders", local_today(profile))
    return SlideshowStatus(available=render.available(), on_plan=await has_feature(session, profile.id, "voice_greetings"),
                           usage=UsageMeter(used=used, limit=limit))


@router.get("/slideshows", response_model=list[SlideshowOut])
async def list_slideshows(request: Request, profile: Profile = Depends(current_profile),
                          session: AsyncSession = Depends(get_session)):
    rows = (await session.scalars(select(MediaRenderJob).where(MediaRenderJob.owner_id == profile.id)
                                  .order_by(MediaRenderJob.created_at.desc()).limit(50))).all()
    return [await _out(session, j, request) for j in rows]


@router.post("/slideshows", response_model=SlideshowOut, status_code=201)
async def create_slideshow(body: SlideshowIn, request: Request, profile: Profile = Depends(current_profile),
                           session: AsyncSession = Depends(get_session)):
    owner = profile.id
    if not await has_feature(session, owner, "voice_greetings"):
        raise ApiError(403, "plan_required", "Slideshow videos are part of LLUVIA Plus.")
    if not render.available():
        raise ApiError(503, "render_unavailable", "Video rendering isn't set up on this server yet (it needs FFmpeg).")
    found = set((await session.scalars(select(MediaAsset.id).where(
        MediaAsset.id.in_(body.asset_ids), MediaAsset.owner_id == owner, MediaAsset.kind == "celebration_image",
        MediaAsset.deleted_at.is_(None)))).all())
    if found != set(body.asset_ids):
        raise ApiError(422, "validation_failed", "One of those photos isn't available.")
    if body.clip_id:
        clip = await session.get(VoiceGreeting, body.clip_id)
        if clip is None or clip.owner_id != owner or clip.deleted_at:
            raise ApiError(422, "validation_failed", "That recording isn't available.")
    job = MediaRenderJob(owner_id=owner, title=body.title.strip(),
                         input={"asset_ids": [str(a) for a in body.asset_ids], "seconds": body.seconds_per_photo,
                                "clip_id": str(body.clip_id) if body.clip_id else None})
    session.add(job)
    await session.flush()
    await charge(session, owner, "video_renders", f"render:{job.id}", "slideshow video", local_today(profile),
                 limit_message="You've used this month's video renders.")
    await session.commit()
    return await _out(session, job, request)
