"""Relationship rituals (spec §24): weekly calls, monthly thank-yous, yearly traditions — recurring moments with
the people you love. Each ritual is backed by a Flow reminder. Marking one done records the date and an
optional note; there are no streaks, scores or "you missed it" messages.
"""

from __future__ import annotations

import uuid
from datetime import date, time

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile, local_today
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import Contact, Profile, RelationshipRitual, RitualLog, ScheduledJob, utcnow
from app.services.circle import bump, conflict
from app.services.flow import ACTIVE_STATUSES, MAX_ACTIVE_JOBS, compute_next_run
from app.services.memories import check_contact
from app.services.usage import has_feature

router = APIRouter(tags=["rituals"])
MAX_RITUALS = 100
KIND = "call|message|visit|appreciation|tradition|custom"


class RitualIn(BaseModel):
    contact_id: uuid.UUID | None = None
    kind: str = Field(pattern=f"^({KIND})$")
    title: str = Field(min_length=1, max_length=120)
    note: str = Field(default="", max_length=500)
    recurrence: str = Field(pattern="^(weekly|monthly|yearly)$")
    weekdays: list[int] = Field(default_factory=list, max_length=7)  # ISO: 1 = Monday … 7 = Sunday
    start_date: date
    at: str = Field(default="19:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")


class RitualUpdate(BaseModel):
    version: int
    title: str | None = Field(default=None, min_length=1, max_length=120)
    note: str | None = Field(default=None, max_length=500)
    active: bool | None = None


class RitualLogOut(BaseModel):
    id: uuid.UUID
    done_on: date
    note: str


class RitualOut(BaseModel):
    id: uuid.UUID
    contact_id: uuid.UUID | None
    contact_name: str | None
    kind: str
    title: str
    note: str
    active: bool
    recurrence: str | None
    weekdays: list[int]
    at: str | None
    next_at: str | None
    last_done_at: str | None
    times_done: int
    recent: list[RitualLogOut]
    version: int


class DoneIn(BaseModel):
    note: str = Field(default="", max_length=300)
    done_on: date | None = None


async def _owned(session: AsyncSession, owner_id: uuid.UUID, ritual_id: uuid.UUID) -> RelationshipRitual:
    r = await session.get(RelationshipRitual, ritual_id)
    if r is None or r.owner_id != owner_id:
        raise ApiError(404, "not_found", "That ritual doesn't exist.")
    return r


async def _out(session: AsyncSession, r: RelationshipRitual) -> RitualOut:
    job = await session.get(ScheduledJob, r.job_id) if r.job_id else None
    c = await session.get(Contact, r.contact_id) if r.contact_id else None
    logs = (await session.scalars(select(RitualLog).where(RitualLog.ritual_id == r.id)
                                  .order_by(RitualLog.done_on.desc()).limit(5))).all()
    n = await session.scalar(select(func.count()).select_from(RitualLog).where(RitualLog.ritual_id == r.id)) or 0
    return RitualOut(id=r.id, contact_id=r.contact_id, contact_name=c.display_name if c and c.deleted_at is None else None,
                     kind=r.kind, title=r.title, note=r.note, active=r.active,
                     recurrence=job.recurrence if job else None, weekdays=list(job.weekdays or []) if job else [],
                     at=job.local_time.strftime("%H:%M") if job else None,
                     next_at=job.next_run_at.isoformat() if job and job.next_run_at and r.active else None,
                     last_done_at=r.last_done_at.isoformat() if r.last_done_at else None, times_done=int(n),
                     recent=[RitualLogOut(id=x.id, done_on=x.done_on, note=x.note) for x in logs], version=r.version)


@router.get("/rituals", response_model=list[RitualOut])
async def list_rituals(contact_id: uuid.UUID | None = None, profile: Profile = Depends(current_profile),
                       session: AsyncSession = Depends(get_session)):
    q = select(RelationshipRitual).where(RelationshipRitual.owner_id == profile.id)
    if contact_id:
        q = q.where(RelationshipRitual.contact_id == contact_id)
    return [await _out(session, r) for r in (await session.scalars(q.order_by(RelationshipRitual.created_at))).all()]


@router.post("/rituals", response_model=RitualOut, status_code=201)
async def create_ritual(body: RitualIn, profile: Profile = Depends(current_profile),
                        session: AsyncSession = Depends(get_session)):
    owner = profile.id
    if not await has_feature(session, owner, "recurring_scheduling"):
        raise ApiError(403, "plan_required", "Rituals repeat, and repeating reminders are part of LLUVIA Plus.")
    contact = await check_contact(session, owner, body.contact_id)
    if body.recurrence == "weekly" and (not body.weekdays or any(d not in range(1, 8) for d in body.weekdays)):
        raise ApiError(422, "validation_failed", "Choose at least one day of the week.")
    count = await session.scalar(select(func.count()).select_from(RelationshipRitual).where(
        RelationshipRitual.owner_id == owner)) or 0
    if count >= MAX_RITUALS:
        raise ApiError(409, "ritual_limit_reached", f"You can keep up to {MAX_RITUALS} rituals.")
    active = await session.scalar(select(func.count()).select_from(ScheduledJob).where(
        ScheduledJob.owner_id == owner, ScheduledJob.status.in_(ACTIVE_STATUSES))) or 0
    if active >= MAX_ACTIVE_JOBS:
        raise ApiError(409, "job_limit_reached", f"You can have up to {MAX_ACTIVE_JOBS} active schedules.")
    now = utcnow()
    hh, mm = (int(x) for x in body.at.split(":"))
    who = (contact.first_name or contact.display_name) if contact else None
    job = ScheduledJob(owner_id=owner, kind="custom_reminder", title=body.title.strip(), contact_id=contact.id if contact else None,
                       note=(f"A ritual with {who}." if who else "A ritual.") + " Open Rituals in LLUVIA to mark it done.",
                       channel="in_app", timezone=profile.timezone, local_time=time(hh, mm), start_date=body.start_date,
                       recurrence=body.recurrence, weekdays=sorted(set(body.weekdays)) if body.recurrence == "weekly" else [],
                       status="scheduled", created_at=now, updated_at=now)
    nxt, occ = compute_next_run(job, now)
    if nxt is None:
        raise ApiError(422, "validation_failed", "Choose a start date that's still to come.")
    job.next_run_at, job.next_occurrence_date = nxt, occ
    session.add(job)
    await session.flush()
    r = RelationshipRitual(owner_id=owner, contact_id=contact.id if contact else None, kind=body.kind,
                           title=body.title.strip(), note=body.note.strip(), job_id=job.id)
    session.add(r)
    await session.commit()
    return await _out(session, r)


@router.patch("/rituals/{ritual_id}", response_model=RitualOut)
async def update_ritual(ritual_id: uuid.UUID, body: RitualUpdate, profile: Profile = Depends(current_profile),
                        session: AsyncSession = Depends(get_session)):
    r = await _owned(session, profile.id, ritual_id)
    if body.version != r.version:
        raise conflict("ritual", (await _out(session, r)).model_dump(mode="json"))
    if body.title is not None:
        r.title = body.title.strip()
    if body.note is not None:
        r.note = body.note.strip()
    job = await session.get(ScheduledJob, r.job_id) if r.job_id else None
    if job is not None and body.title is not None:
        job.title, job.version, job.updated_at = r.title, job.version + 1, utcnow()
    if body.active is not None and body.active != r.active:
        r.active = body.active
        if job is not None:
            now = utcnow()
            if body.active:  # resume from now
                job.status = "scheduled"
                job.next_run_at, job.next_occurrence_date = compute_next_run(job, now)
            else:
                job.status, job.next_run_at = "draft", None  # paused: kept, but not scheduled
            job.version += 1
            job.updated_at = now
    bump(r)
    await session.commit()
    return await _out(session, r)


@router.post("/rituals/{ritual_id}/done", response_model=RitualOut)
async def mark_done(ritual_id: uuid.UUID, body: DoneIn, profile: Profile = Depends(current_profile),
                    session: AsyncSession = Depends(get_session)):
    r = await _owned(session, profile.id, ritual_id)
    session.add(RitualLog(ritual_id=r.id, owner_id=profile.id, done_on=body.done_on or local_today(profile),
                          note=body.note.strip()))
    r.last_done_at = utcnow()
    bump(r)
    await session.commit()
    return await _out(session, r)


@router.delete("/rituals/{ritual_id}", status_code=204)
async def delete_ritual(ritual_id: uuid.UUID, profile: Profile = Depends(current_profile),
                        session: AsyncSession = Depends(get_session)):
    r = await _owned(session, profile.id, ritual_id)
    if r.job_id:
        job = await session.get(ScheduledJob, r.job_id)
        if job is not None and job.status in ACTIVE_STATUSES:
            job.status, job.next_run_at, job.cancelled_at = "cancelled", None, utcnow()
            job.version += 1
    await session.delete(r)
    await session.commit()
    return Response(status_code=204)
