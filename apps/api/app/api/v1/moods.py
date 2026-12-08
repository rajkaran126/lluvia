"""Emotional calendar (spec §14). Moods are only what the person reports — never inferred, never used
for recommendations, and no clinical meaning is claimed."""

import uuid
from collections import Counter, defaultdict
from datetime import date
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import MoodRecord, Profile, utcnow
from app.schemas.journal import DayMoods, MoodCreate, MoodOut, MoodOverview, MoodUpdate
from app.services.circle import bump, conflict
from app.services.journal import aware, get_owned_entry

router = APIRouter(prefix="/journal/moods", tags=["journal"])
MAX_RANGE_DAYS = 400


async def _owned_mood(session: AsyncSession, owner_id: uuid.UUID, mood_id: uuid.UUID) -> MoodRecord:
    m = await session.get(MoodRecord, mood_id)
    if m is None or m.owner_id != owner_id or m.deleted_at is not None:
        raise ApiError(404, "not_found", "Mood not found.")
    return m


def _range(start: date, end: date) -> None:
    if end < start or (end - start).days > MAX_RANGE_DAYS:
        raise ApiError(422, "validation_failed", f"Ask for up to {MAX_RANGE_DAYS} days, with end after start.")


@router.get("", response_model=list[MoodOut])
async def list_moods(start: date, end: date, profile: Profile = Depends(current_profile),
                     session: AsyncSession = Depends(get_session)):
    _range(start, end)
    return (await session.scalars(select(MoodRecord).where(
        MoodRecord.owner_id == profile.id, MoodRecord.deleted_at.is_(None), MoodRecord.local_date.between(start, end))
        .order_by(MoodRecord.recorded_at.desc()))).all()


@router.post("", response_model=MoodOut, status_code=201)
async def record_mood(body: MoodCreate, response: Response, profile: Profile = Depends(current_profile),
                      session: AsyncSession = Depends(get_session)):
    """Device-generated id: recording the same mood twice (an offline retry) is a no-op."""
    existing = await session.get(MoodRecord, body.id)
    if existing is not None:
        if existing.owner_id != profile.id:
            raise ApiError(409, "id_in_use", "That id can't be used. Generate a new one.")
        if existing.deleted_at is not None:
            raise ApiError(409, "mood_deleted", "This mood was deleted on another device.")
        response.status_code = 200
        return existing
    recorded = aware(body.recorded_at)
    if (recorded - utcnow()).total_seconds() > 300:
        raise ApiError(422, "validation_failed", "A mood can't be recorded in the future.")
    if body.entry_id:
        await get_owned_entry(session, profile.id, body.entry_id)
    local = body.local_date or recorded.astimezone(ZoneInfo(profile.timezone)).date()
    m = MoodRecord(id=body.id, owner_id=profile.id, mood=body.mood, custom_label=(body.custom_label or "").strip() or None,
                   intensity=body.intensity, note=(body.note or "").strip() or None, recorded_at=recorded,
                   local_date=local, entry_id=body.entry_id)
    session.add(m)
    await session.commit()
    return m


@router.patch("/{mood_id}", response_model=MoodOut)
async def update_mood(mood_id: uuid.UUID, body: MoodUpdate, profile: Profile = Depends(current_profile),
                      session: AsyncSession = Depends(get_session)):
    m = await _owned_mood(session, profile.id, mood_id)
    if body.version != m.version:
        raise conflict("mood", MoodOut.model_validate(m).model_dump(mode="json"))
    changes = {k: getattr(body, k) for k in body.model_fields_set if k != "version"}
    if "mood" in changes and changes["mood"] is None:
        raise ApiError(422, "validation_failed", "Choose a mood.")
    if changes.get("entry_id"):
        await get_owned_entry(session, profile.id, changes["entry_id"])
    for k, v in changes.items():
        setattr(m, k, (v.strip() or None) if isinstance(v, str) else v)
    if m.mood == "custom" and not m.custom_label:
        raise ApiError(422, "validation_failed", "Name your mood.")
    if m.mood != "custom":
        m.custom_label = None
    bump(m)
    await session.commit()
    return m


@router.delete("/{mood_id}", status_code=204)
async def delete_mood(mood_id: uuid.UUID, profile: Profile = Depends(current_profile),
                      session: AsyncSession = Depends(get_session)):
    m = await _owned_mood(session, profile.id, mood_id)
    m.note = None
    m.custom_label = None if m.mood != "custom" else m.custom_label
    m.deleted_at = utcnow()
    bump(m)
    await session.commit()
    return Response(status_code=204)


@router.get("/overview", response_model=MoodOverview)
async def mood_overview(start: date, end: date, profile: Profile = Depends(current_profile),
                        session: AsyncSession = Depends(get_session)):
    """Counts for weekly, monthly or yearly views. Descriptive only — no scores or diagnoses."""
    _range(start, end)
    rows = (await session.scalars(select(MoodRecord).where(
        MoodRecord.owner_id == profile.id, MoodRecord.deleted_at.is_(None), MoodRecord.local_date.between(start, end))
        .order_by(MoodRecord.recorded_at))).all()
    counts = Counter(m.mood for m in rows)
    intensities: dict[str, list[int]] = defaultdict(list)
    days: dict[date, list[str]] = defaultdict(list)
    for m in rows:
        days[m.local_date].append(m.mood)
        if m.intensity:
            intensities[m.mood].append(m.intensity)
    return MoodOverview(
        start=start, end=end, total=len(rows), counts=dict(counts),
        average_intensity={k: round(sum(v) / len(v), 1) for k, v in intensities.items()},
        days=[DayMoods(date=d, moods=v) for d, v in sorted(days.items())])
