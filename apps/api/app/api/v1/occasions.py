import uuid
from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile, local_today
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import Contact, Occasion, Profile, utcnow
from app.schemas.circle import CalendarItem, CalendarOut, OccasionCreate, OccasionOut, OccasionUpdate
from app.services import circle
from app.services.flow import sync_occasion_reminder
from app.services.ics import occasions_to_ics
from app.services.occasions import occurrences_between

router = APIRouter(tags=["occasions"])
MAX_RANGE_DAYS = 400


async def _owned_occasion(session: AsyncSession, owner_id: uuid.UUID, occasion_id: uuid.UUID,
                          for_update: bool = False) -> Occasion:
    stmt = select(Occasion).where(Occasion.id == occasion_id)
    if for_update:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    occasion = await session.scalar(stmt)
    if occasion is None or occasion.owner_id != owner_id or occasion.deleted_at is not None:
        raise ApiError(404, "not_found", "Occasion not found.")
    return occasion


async def _active_occasions(session: AsyncSession, owner_id: uuid.UUID, include_archived: bool = True):
    stmt = (select(Occasion, Contact)
            .outerjoin(Contact, Contact.id == Occasion.contact_id)
            .where(Occasion.owner_id == owner_id, Occasion.deleted_at.is_(None)))
    rows = (await session.execute(stmt)).all()
    return [(o, c) for o, c in rows
            if c is None or (c.deleted_at is None and (include_archived or c.archived_at is None))]


@router.get("/occasions", response_model=list[OccasionOut])
async def list_occasions(contact_id: uuid.UUID | None = None, profile: Profile = Depends(current_profile),
                         session: AsyncSession = Depends(get_session)):
    today = local_today(profile)
    rows = await _active_occasions(session, profile.id)
    out = [circle.occasion_out(o, today) for o, c in rows if contact_id is None or o.contact_id == contact_id]
    return sorted(out, key=lambda o: (o.days_until is None, o.days_until or 0, o.title))


@router.post("/occasions", response_model=OccasionOut, status_code=201)
async def create_occasion(body: OccasionCreate, profile: Profile = Depends(current_profile),
                          session: AsyncSession = Depends(get_session)):
    contact = await circle.get_owned_contact(session, profile.id, body.contact_id) if body.contact_id else None
    if contact is None and body.kind != "custom" and not (body.title or "").strip():
        raise ApiError(422, "validation_failed", "Give this occasion a name or choose a person.")
    d, year_known = circle.partial_to_date(body.date)
    occasion = Occasion(
        owner_id=profile.id, contact_id=contact.id if contact else None, kind=body.kind,
        title=circle.occasion_title(body.kind, contact.first_name or contact.display_name if contact else None,
                                    body.title),
        occasion_date=d, year_known=year_known, recurrence=body.recurrence, feb29_policy=body.feb29_policy,
        reminder_offsets_days=body.reminder_offsets_days, notes=(body.notes or "").strip() or None,
        timezone=profile.timezone,
    )
    session.add(occasion)
    await session.flush()
    await sync_occasion_reminder(session, occasion)
    await session.commit()
    return circle.occasion_out(occasion, local_today(profile))


@router.patch("/occasions/{occasion_id}", response_model=OccasionOut)
async def update_occasion(occasion_id: uuid.UUID, body: OccasionUpdate, profile: Profile = Depends(current_profile),
                          session: AsyncSession = Depends(get_session)):
    today = local_today(profile)
    occasion = await _owned_occasion(session, profile.id, occasion_id, for_update=True)
    if body.version != occasion.version:
        raise circle.conflict("occasion", circle.occasion_out(occasion, today).model_dump(mode="json"))
    changes = body.model_dump(exclude_unset=True, exclude={"version", "date"})
    if body.date is not None:
        occasion.occasion_date, occasion.year_known = circle.partial_to_date(body.date)
    for field, value in changes.items():
        setattr(occasion, field, value.strip() if isinstance(value, str) else value)
    if occasion.recurrence == "none" and not occasion.year_known:
        raise ApiError(422, "validation_failed", "A one-time occasion needs a year.")
    circle.bump(occasion)
    await sync_occasion_reminder(session, occasion)
    await session.commit()
    return circle.occasion_out(occasion, today)


@router.delete("/occasions/{occasion_id}", status_code=204)
async def delete_occasion(occasion_id: uuid.UUID, profile: Profile = Depends(current_profile),
                          session: AsyncSession = Depends(get_session)):
    occasion = await _owned_occasion(session, profile.id, occasion_id, for_update=True)
    occasion.deleted_at = utcnow()
    circle.bump(occasion)
    await sync_occasion_reminder(session, occasion)
    await session.commit()
    return Response(status_code=204)


@router.get("/calendar", response_model=CalendarOut)
async def calendar(
    start: date | None = None,
    end: date | None = None,
    kind: Literal["birthday", "anniversary", "custom"] | None = None,
    contact_id: uuid.UUID | None = None,
    include_archived: bool = False,
    profile: Profile = Depends(current_profile),
    session: AsyncSession = Depends(get_session),
):
    today = local_today(profile)
    start = start or today.replace(day=1)
    end = end or (start.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
    if end < start:
        raise ApiError(422, "validation_failed", "end must be on or after start.")
    if (end - start).days > MAX_RANGE_DAYS:
        raise ApiError(422, "validation_failed", f"Ask for at most {MAX_RANGE_DAYS} days at a time.")
    items: list[CalendarItem] = []
    for o, c in await _active_occasions(session, profile.id, include_archived=include_archived):
        if (kind and o.kind != kind) or (contact_id and o.contact_id != contact_id):
            continue
        for d in occurrences_between(o.occasion_date, o.recurrence or "yearly", start, end, o.feb29_policy):
            if o.year_known and d.year < o.occasion_date.year:
                continue  # no occurrences before the original date
            years = d.year - o.occasion_date.year if o.year_known and o.recurrence != "none" else None
            items.append(CalendarItem(occasion_id=o.id, contact_id=o.contact_id,
                                      contact_name=c.display_name if c else None, kind=o.kind, title=o.title,
                                      date=d, years=years if years else None))
    items.sort(key=lambda i: (i.date, i.title))
    return CalendarOut(start=start, end=end, items=items)


@router.get("/calendar/export.ics", response_class=Response)
async def export_ics(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    occasions = [o for o, _ in await _active_occasions(session, profile.id, include_archived=False)]
    body = occasions_to_ics(occasions, local_today(profile))
    return Response(content=body, media_type="text/calendar; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="lluvia-occasions.ics"',
                             "Cache-Control": "no-store"})
