"""Time capsules (spec §24): letters, photos, voice, short video and memories that open on a future date.

Draft → add items → seal. Once sealed, a capsule can't be changed (only deleted), and until its opening time
the API withholds the contents from everyone, the owner included: only the title, date and a count of what's
inside are shown. This is a rule the server enforces, **not** cryptographic time-locking — someone with direct
database access could read it — and the app says so. Shared capsules get a private link that shows a countdown
until the opening time. Plus feature.
"""

from __future__ import annotations

import uuid
from datetime import timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, File, Form, Request, Response, UploadFile
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile
from app.api.v1.moments import media_count
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import MediaAsset, Memory, Profile, TimeCapsule, TimeCapsuleItem, VoiceGreeting, utcnow
from app.services import moments as msvc
from app.services.circle import bump, conflict
from app.services.media import get_media_store
from app.services.memories import check_contact
from app.services.usage import has_feature, plan_for

router = APIRouter(tags=["capsules"])
MAX_ITEMS = 30
MAX_VIDEO_BYTES = 50 * 1024 * 1024
MAX_VIDEO_MS = 2 * 60 * 1000
VIDEO_TYPES = {"video/mp4", "video/quicktime", "video/webm"}


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------
class CapsuleIn(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    audience: str = Field(default="private", pattern="^(private|shared)$")
    unlock_at: str  # ISO datetime with offset
    timezone: str = Field(default="Asia/Kolkata", max_length=64)
    contact_id: uuid.UUID | None = None
    recipient_name: str | None = Field(default=None, max_length=60)
    sender_name: str | None = Field(default=None, max_length=60)
    theme: str = Field(default="pearl", pattern="^(rose|midnight|pearl|gold)$")

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v):
        try:
            ZoneInfo(v)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError("Unknown timezone.") from None
        return v


class CapsuleUpdate(BaseModel):
    version: int
    title: str | None = Field(default=None, min_length=1, max_length=80)
    audience: str | None = Field(default=None, pattern="^(private|shared)$")
    unlock_at: str | None = None
    timezone: str | None = Field(default=None, max_length=64)
    contact_id: uuid.UUID | None = None
    recipient_name: str | None = Field(default=None, max_length=60)
    sender_name: str | None = Field(default=None, max_length=60)
    theme: str | None = Field(default=None, pattern="^(rose|midnight|pearl|gold)$")


class ItemIn(BaseModel):
    kind: str = Field(pattern="^(note|photo|audio|memory)$")
    title: str = Field(default="", max_length=120)
    body: str = Field(default="", max_length=5000)
    asset_id: uuid.UUID | None = None      # photo: a celebration photo you uploaded
    clip_id: uuid.UUID | None = None       # audio: one of your voice recordings
    memory_id: uuid.UUID | None = None     # memory: copied in (title, details, date)


class ItemOut(BaseModel):
    id: uuid.UUID
    kind: str
    title: str
    body: str
    url: str | None
    mime_type: str | None


class CapsuleOut(BaseModel):
    id: uuid.UUID
    title: str
    audience: str
    contact_id: uuid.UUID | None
    recipient_name: str | None
    sender_name: str | None
    theme: str
    unlock_at: str
    timezone: str
    status: str
    sealed_at: str | None
    is_open: bool
    public_url: str | None
    opened_at: str | None
    summary: dict[str, int]
    items: list[ItemOut] | None   # None while sealed and not yet open
    version: int


class PublicCapsuleOut(BaseModel):
    state: str  # locked | open
    title: str
    theme: str
    recipient_name: str | None
    sender_name: str | None
    unlock_at: str
    items: list[ItemOut] | None = None


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _parse_when(value: str):
    from datetime import datetime
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise ApiError(422, "validation_failed", "Use a full date and time.") from None
    if dt.tzinfo is None:
        raise ApiError(422, "validation_failed", "Include a timezone with the opening time.")
    return dt


async def _owned(session: AsyncSession, owner_id: uuid.UUID, capsule_id: uuid.UUID) -> TimeCapsule:
    c = await session.get(TimeCapsule, capsule_id)
    if c is None or c.owner_id != owner_id or c.deleted_at is not None:
        raise ApiError(404, "not_found", "That time capsule doesn't exist.")
    return c


def _is_open(c: TimeCapsule) -> bool:
    return c.status == "sealed" and c.unlock_at <= utcnow()


async def _items(session: AsyncSession, c: TimeCapsule, request: Request) -> list[ItemOut]:
    rows = (await session.scalars(select(TimeCapsuleItem).where(TimeCapsuleItem.capsule_id == c.id)
                                  .order_by(TimeCapsuleItem.position, TimeCapsuleItem.created_at))).all()
    store = None
    out = []
    for it in rows:
        url = mime = None
        if it.asset_id:
            a = await session.get(MediaAsset, it.asset_id)
            if a and a.deleted_at is None:
                store = store or get_media_store(msvc.CELEBRATION_BUCKET)
                url, mime = await store.signed_url(a.storage_path, str(request.base_url)), a.mime_type
        out.append(ItemOut(id=it.id, kind=it.kind, title=it.title, body=it.body, url=url, mime_type=mime))
    return out


async def _out(session: AsyncSession, c: TimeCapsule, request: Request) -> CapsuleOut:
    counts = dict((await session.execute(select(TimeCapsuleItem.kind, func.count()).where(
        TimeCapsuleItem.capsule_id == c.id).group_by(TimeCapsuleItem.kind))).all())
    visible = c.status == "draft" or _is_open(c)
    return CapsuleOut(
        id=c.id, title=c.title, audience=c.audience, contact_id=c.contact_id, recipient_name=c.recipient_name,
        sender_name=c.sender_name, theme=c.theme, unlock_at=c.unlock_at.isoformat(), timezone=c.timezone,
        status=c.status, sealed_at=c.sealed_at.isoformat() if c.sealed_at else None, is_open=_is_open(c),
        public_url=msvc.public_url(c.public_slug, "c") if c.audience == "shared" else None,
        opened_at=c.opened_at.isoformat() if c.opened_at else None, summary={k: int(v) for k, v in counts.items()},
        items=await _items(session, c, request) if visible else None, version=c.version)


def _editable(c: TimeCapsule) -> None:
    if c.status != "draft":
        raise ApiError(409, "capsule_sealed", "This time capsule is sealed. It can't be changed now, only deleted.")


async def _require_plan(session: AsyncSession, owner_id: uuid.UUID) -> None:
    if not await has_feature(session, owner_id, "time_capsules"):
        raise ApiError(403, "plan_required", "Time capsules are part of LLUVIA Plus.")


# ---------------------------------------------------------------------------
# Owner endpoints
# ---------------------------------------------------------------------------
@router.get("/capsules", response_model=list[CapsuleOut])
async def list_capsules(request: Request, profile: Profile = Depends(current_profile),
                        session: AsyncSession = Depends(get_session)):
    rows = (await session.scalars(select(TimeCapsule).where(
        TimeCapsule.owner_id == profile.id, TimeCapsule.deleted_at.is_(None)).order_by(TimeCapsule.unlock_at))).all()
    return [await _out(session, c, request) for c in rows]


@router.post("/capsules", response_model=CapsuleOut, status_code=201)
async def create_capsule(body: CapsuleIn, request: Request, profile: Profile = Depends(current_profile),
                         session: AsyncSession = Depends(get_session)):
    await _require_plan(session, profile.id)
    await check_contact(session, profile.id, body.contact_id)
    limit = int((await plan_for(session, profile.id)).limits.get("time_capsules", 0))
    count = await session.scalar(select(func.count()).select_from(TimeCapsule).where(
        TimeCapsule.owner_id == profile.id, TimeCapsule.deleted_at.is_(None))) or 0
    if count >= limit:
        raise ApiError(409, "capsule_limit_reached", f"Your plan includes {limit} time capsules.")
    c = TimeCapsule(owner_id=profile.id, title=body.title.strip(), audience=body.audience, unlock_at=_parse_when(body.unlock_at),
                    timezone=body.timezone, contact_id=body.contact_id, recipient_name=(body.recipient_name or "").strip() or None,
                    sender_name=(body.sender_name or profile.display_name.split(" ")[0] or "").strip()[:60] or None,
                    theme=body.theme)
    session.add(c)
    await session.commit()
    return await _out(session, c, request)


@router.get("/capsules/{capsule_id}", response_model=CapsuleOut)
async def get_capsule(capsule_id: uuid.UUID, request: Request, profile: Profile = Depends(current_profile),
                      session: AsyncSession = Depends(get_session)):
    c = await _owned(session, profile.id, capsule_id)
    if _is_open(c) and c.opened_at is None:
        c.opened_at = utcnow()
        await session.commit()
    return await _out(session, c, request)


@router.patch("/capsules/{capsule_id}", response_model=CapsuleOut)
async def update_capsule(capsule_id: uuid.UUID, body: CapsuleUpdate, request: Request,
                         profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    c = await _owned(session, profile.id, capsule_id)
    _editable(c)
    if body.version != c.version:
        raise conflict("time capsule", (await _out(session, c, request)).model_dump(mode="json"))
    fields = body.model_fields_set
    for f in ("title", "audience", "theme"):
        if getattr(body, f) is not None:
            setattr(c, f, getattr(body, f).strip() if f == "title" else getattr(body, f))
    if body.unlock_at is not None:
        c.unlock_at = _parse_when(body.unlock_at)
    if body.timezone is not None:
        try:
            ZoneInfo(body.timezone)
        except (ZoneInfoNotFoundError, ValueError):
            raise ApiError(422, "validation_failed", "Unknown timezone.") from None
        c.timezone = body.timezone
    if "contact_id" in fields:
        await check_contact(session, profile.id, body.contact_id)
        c.contact_id = body.contact_id
    for f in ("recipient_name", "sender_name"):
        if f in fields:
            setattr(c, f, (getattr(body, f) or "").strip() or None)
    bump(c)
    await session.commit()
    return await _out(session, c, request)


async def _next_position(session: AsyncSession, c: TimeCapsule) -> int:
    n = await session.scalar(select(func.count()).select_from(TimeCapsuleItem).where(TimeCapsuleItem.capsule_id == c.id)) or 0
    if n >= MAX_ITEMS:
        raise ApiError(409, "capsule_full", f"A time capsule can hold up to {MAX_ITEMS} things.")
    return int(n)


@router.post("/capsules/{capsule_id}/items", response_model=CapsuleOut, status_code=201)
async def add_item(capsule_id: uuid.UUID, body: ItemIn, request: Request, profile: Profile = Depends(current_profile),
                   session: AsyncSession = Depends(get_session)):
    owner = profile.id
    c = await _owned(session, owner, capsule_id)
    _editable(c)
    pos = await _next_position(session, c)
    item = TimeCapsuleItem(capsule_id=c.id, owner_id=owner, kind=body.kind, title=body.title.strip(), position=pos)
    if body.kind == "note":
        if not body.body.strip():
            raise ApiError(422, "validation_failed", "Write something first.")
        item.body = body.body.strip()
    elif body.kind == "photo":
        a = await session.get(MediaAsset, body.asset_id) if body.asset_id else None
        if a is None or a.owner_id != owner or a.kind != "celebration_image" or a.deleted_at:
            raise ApiError(422, "validation_failed", "That photo isn't available.")
        item.asset_id = a.id
    elif body.kind == "audio":
        clip = await session.get(VoiceGreeting, body.clip_id) if body.clip_id else None
        if clip is None or clip.owner_id != owner or clip.deleted_at or not clip.asset_id:
            raise ApiError(422, "validation_failed", "That recording isn't available.")
        item.asset_id = clip.asset_id
        item.title = item.title or clip.title
    else:  # memory: copied in, so the capsule keeps it even if the memory changes later
        m = await session.get(Memory, body.memory_id) if body.memory_id else None
        if m is None or m.owner_id != owner:
            raise ApiError(422, "validation_failed", "That memory isn't available.")
        item.title = m.title
        item.body = (m.body + (f"\n\n{m.happened_on:%d %B %Y}" if m.happened_on else "")).strip()[:5000]
    session.add(item)
    bump(c)
    await session.commit()
    return await _out(session, c, request)


@router.post("/capsules/{capsule_id}/video", response_model=CapsuleOut, status_code=201)
async def add_video(capsule_id: uuid.UUID, request: Request, file: UploadFile = File(...),
                    title: str = Form(default="", max_length=120), duration_ms: int | None = Form(default=None, ge=0),
                    profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    """A short video (up to 2 minutes, 50 MB). Stored as uploaded; the server doesn't transcode video."""
    owner = profile.id
    c = await _owned(session, owner, capsule_id)
    _editable(c)
    mime = (file.content_type or "").split(";")[0].strip()
    if mime not in VIDEO_TYPES:
        raise ApiError(422, "unsupported_file", "Use an MP4, MOV or WebM video.")
    if duration_ms is not None and duration_ms > MAX_VIDEO_MS:
        raise ApiError(422, "validation_failed", "Videos can be up to 2 minutes long.")
    raw = await file.read(MAX_VIDEO_BYTES + 1)
    if len(raw) > MAX_VIDEO_BYTES:
        raise ApiError(413, "file_too_large", "Videos can be up to 50 MB.")
    if not (raw[4:8] == b"ftyp" or raw.startswith(b"\x1a\x45\xdf\xa3")):
        raise ApiError(422, "unsupported_file", "That file doesn't look like a video.")
    used, limit = await media_count(session, owner)
    if used >= limit:
        raise ApiError(409, "media_limit_reached", f"Your plan includes {limit} photos and recordings for celebrations.")
    pos = await _next_position(session, c)
    asset_id = uuid.uuid4()
    path = f"{owner}/celebrations/{asset_id}"
    await get_media_store(msvc.CELEBRATION_BUCKET).put(path, raw, mime)
    session.add(MediaAsset(id=asset_id, owner_id=owner, kind="video", mime_type=mime, size_bytes=len(raw),
                           storage_path=path, duration_ms=duration_ms, created_at=utcnow()))
    session.add(TimeCapsuleItem(capsule_id=c.id, owner_id=owner, kind="video", title=title.strip(), asset_id=asset_id,
                                position=pos))
    bump(c)
    await session.commit()
    return await _out(session, c, request)


@router.delete("/capsules/{capsule_id}/items/{item_id}", response_model=CapsuleOut)
async def remove_item(capsule_id: uuid.UUID, item_id: uuid.UUID, request: Request,
                      profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    c = await _owned(session, profile.id, capsule_id)
    _editable(c)
    it = await session.get(TimeCapsuleItem, item_id)
    if it is None or it.capsule_id != c.id:
        raise ApiError(404, "not_found", "That item isn't in this capsule.")
    await session.delete(it)
    bump(c)
    await session.commit()
    return await _out(session, c, request)


@router.post("/capsules/{capsule_id}/seal", response_model=CapsuleOut)
async def seal(capsule_id: uuid.UUID, request: Request, profile: Profile = Depends(current_profile),
               session: AsyncSession = Depends(get_session)):
    owner = profile.id
    await _require_plan(session, owner)
    c = await _owned(session, owner, capsule_id)
    _editable(c)
    n = await session.scalar(select(func.count()).select_from(TimeCapsuleItem).where(TimeCapsuleItem.capsule_id == c.id)) or 0
    if n == 0:
        raise ApiError(422, "not_ready", "Put something in the capsule before sealing it.")
    if c.unlock_at < utcnow() + timedelta(hours=1):
        raise ApiError(422, "not_ready", "Choose an opening time at least an hour from now.")
    if c.audience == "shared" and not c.recipient_name:
        raise ApiError(422, "not_ready", "Add who it's for before sealing a shared capsule.")
    c.status, c.sealed_at = "sealed", utcnow()
    if c.audience == "shared":
        c.public_slug = msvc.new_slug()
    bump(c)
    await session.commit()
    return await _out(session, c, request)


@router.delete("/capsules/{capsule_id}", status_code=204)
async def delete_capsule(capsule_id: uuid.UUID, profile: Profile = Depends(current_profile),
                         session: AsyncSession = Depends(get_session)):
    c = await _owned(session, profile.id, capsule_id)
    c.deleted_at = utcnow()
    c.public_slug = None
    await session.commit()
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# Public (shared capsules)
# ---------------------------------------------------------------------------
@router.get("/public/c/{slug}", response_model=PublicCapsuleOut)
async def public_capsule(slug: str, request: Request, response: Response, session: AsyncSession = Depends(get_session)):
    response.headers["X-Robots-Tag"] = "noindex, nofollow"
    response.headers["Cache-Control"] = "private, no-store"
    c = None
    if 16 <= len(slug) <= 40:
        c = await session.scalar(select(TimeCapsule).where(TimeCapsule.public_slug == slug))
    if c is None or c.deleted_at is not None or c.status != "sealed" or c.audience != "shared" or c.taken_down_at:
        raise ApiError(404, "not_found", "This time capsule isn't available.")
    base = dict(title=c.title, theme=c.theme, recipient_name=c.recipient_name, sender_name=c.sender_name,
                unlock_at=c.unlock_at.isoformat())
    if not _is_open(c):
        return PublicCapsuleOut(state="locked", **base)
    return PublicCapsuleOut(state="open", items=await _items(session, c, request), **base)
