from fastapi import APIRouter, Depends
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile, local_today
from app.core.db import get_session
from app.dev_seed import DEMO_USER_ID
from app.models import Contact, Occasion, Profile
from app.schemas import DashboardStats, DashboardSummary, OccasionSummary
from app.services.entitlements import compute_entitlements
from app.services.occasions import next_for
from app.services.prompts import prompt_for

router = APIRouter(prefix="/dashboard", tags=["dashboard"])

UPCOMING_WINDOW_DAYS = 30


@router.get("/summary", response_model=DashboardSummary)
async def dashboard_summary(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    today = local_today(profile)

    circle_count = await session.scalar(
        select(func.count()).select_from(Contact)
        .where(Contact.owner_id == profile.id, Contact.deleted_at.is_(None), Contact.archived_at.is_(None))
    ) or 0

    rows = (await session.execute(
        select(Occasion, Contact.display_name)
        .outerjoin(Contact, Contact.id == Occasion.contact_id)
        .where(Occasion.owner_id == profile.id, Occasion.deleted_at.is_(None),
               # Occasions of deleted or archived people stay out of the dashboard.
               or_(Occasion.contact_id.is_(None), and_(Contact.deleted_at.is_(None), Contact.archived_at.is_(None))))
    )).all()

    upcoming: list[OccasionSummary] = []
    for occasion, contact_name in rows:
        nxt = next_for(occasion.occasion_date, occasion.recurrence or "yearly", today, occasion.feb29_policy or "feb28")
        if nxt is None:
            continue
        days = (nxt - today).days
        if days <= UPCOMING_WINDOW_DAYS:
            upcoming.append(OccasionSummary(
                id=occasion.id, contact_id=occasion.contact_id, contact_name=contact_name,
                kind=occasion.kind, title=occasion.title, next_date=nxt, days_until=days,
            ))
    upcoming.sort(key=lambda o: (o.days_until, o.title))

    return DashboardSummary(
        display_name=profile.display_name,
        stats=DashboardStats(
            circle_count=circle_count,
            upcoming_count=len(upcoming),
            scheduled_count=0,  # scheduled_jobs arrive with LLUVIA Flow (Phase 4)
        ),
        upcoming_occasions=upcoming[:8],
        hero_occasion=upcoming[0] if upcoming else None,
        entitlements=await compute_entitlements(session, profile.id, today),
        journal_prompt=prompt_for(today),
        is_demo_data=profile.id == DEMO_USER_ID,
    )
