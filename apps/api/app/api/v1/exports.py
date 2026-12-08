"""Diary export and account data export downloads (spec §13.10, §17.4)."""

import uuid

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile, local_today
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import AuditLog, Profile
from app.services.exports import build_account_export, build_journal_export, iter_file

router = APIRouter(tags=["exports"])
MAX_SELECTED = 500


def _download(buf, filename: str) -> StreamingResponse:
    return StreamingResponse(iter_file(buf), media_type="application/zip", headers={
        "Content-Disposition": f'attachment; filename="{filename}"', "Cache-Control": "no-store"})


@router.get("/journal/export")
async def export_journal(
    ids: str | None = Query(default=None, max_length=MAX_SELECTED * 37, description="Comma-separated entry ids"),
    media: bool = True,
    profile: Profile = Depends(current_profile),
    session: AsyncSession = Depends(get_session),
):
    entry_ids = None
    if ids:
        try:
            entry_ids = [uuid.UUID(x.strip()) for x in ids.split(",") if x.strip()]
        except ValueError:
            raise ApiError(422, "validation_failed", "ids must be entry ids separated by commas.") from None
        if len(entry_ids) > MAX_SELECTED:
            raise ApiError(422, "validation_failed", f"Export up to {MAX_SELECTED} selected entries at a time.")
    buf, stats = await build_journal_export(session, profile.id, entry_ids, include_media=media)
    session.add(AuditLog(actor_id=profile.id, action="journal.exported", target_type="journal",
                         target_id=str(profile.id), metadata_={**stats, "selected": bool(entry_ids), "media": media}))
    await session.commit()
    return _download(buf, f"lluvia-journal-{local_today(profile).isoformat()}.zip")


@router.get("/me/export")
async def export_account(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    buf = await build_account_export(session, profile)
    session.add(AuditLog(actor_id=profile.id, action="account.exported", target_type="profile",
                         target_id=str(profile.id)))
    await session.commit()
    return _download(buf, f"lluvia-account-{local_today(profile).isoformat()}.zip")
