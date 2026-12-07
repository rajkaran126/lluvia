from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import CurrentUser
from app.models import Profile, Subscription, UserPreferences

LIVE_STATUSES = ("active", "trialing", "past_due", "grace")


async def ensure_account(session: AsyncSession, user: CurrentUser) -> Profile:
    """Return the caller's profile, bootstrapping it if missing.

    In Supabase the `handle_new_user` trigger does this on sign-up; this
    idempotent path covers the SQLite dev database and any trigger lag.
    """
    profile = await session.get(Profile, user.id)
    if profile is not None:
        return profile

    try:
        profile = Profile(id=user.id, display_name=(user.display_name_hint or "")[:60])
        session.add(profile)
        await session.flush()
        session.add(UserPreferences(user_id=user.id))
        session.add(Subscription(user_id=user.id, plan_code="free", status="active",
                                 provider="none", billing_interval="none"))
        await session.commit()
    except IntegrityError:
        # A concurrent request (e.g. another device) bootstrapped first.
        await session.rollback()
        profile = await session.get(Profile, user.id)
        if profile is None:
            raise
    return profile


async def get_live_subscription(session: AsyncSession, user_id) -> Subscription | None:
    return await session.scalar(
        select(Subscription)
        .where(Subscription.user_id == user_id, Subscription.status.in_(LIVE_STATUSES))
        .order_by(Subscription.created_at.desc())
        .limit(1)
    )
