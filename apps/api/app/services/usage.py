"""Monthly allowances on the transactional usage ledger (spec §29).

Charging happens *before* the expensive call and is committed, so concurrent requests can't both slip
under the limit (Postgres: per-account row lock; SQLite serialises writes). A failed call is refunded
with a compensating ledger row — the ledger is append-only.
"""

from __future__ import annotations

import uuid
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.models import CreditLedger, SubscriptionPlan
from app.services.accounts import get_live_subscription
from app.services.circle import lock_owner

METER_LIMITS = {"ai_greetings": "ai_greetings_per_month", "deliveries": "deliveries_per_month",
                "ai_assist": "ai_assist_per_month", "surprise_pages": "surprise_pages_per_month",
                "voice_tts": "voice_tts_per_month"}


async def plan_for(session: AsyncSession, user_id: uuid.UUID) -> SubscriptionPlan:
    sub = await get_live_subscription(session, user_id)
    plan = await session.get(SubscriptionPlan, sub.plan_code if sub else "free")
    if plan is None:
        raise RuntimeError("subscription plans missing — run migrations/seed")
    return plan


async def has_feature(session: AsyncSession, user_id: uuid.UUID, feature: str) -> bool:
    return bool((await plan_for(session, user_id)).features.get(feature))


async def meter_usage(session: AsyncSession, user_id: uuid.UUID, meter: str, today: date) -> tuple[int, int]:
    plan = await plan_for(session, user_id)
    limit = int(plan.limits.get(METER_LIMITS[meter], 0))
    used = await session.scalar(
        select(func.coalesce(func.sum(CreditLedger.delta), 0)).where(
            CreditLedger.user_id == user_id, CreditLedger.meter == meter,
            CreditLedger.period_start == today.replace(day=1)))
    return int(used or 0), limit


async def charge(session: AsyncSession, user_id: uuid.UUID, meter: str, key: str, reason: str, today: date,
                 *, limit_message: str) -> tuple[int, int]:
    """Record one unit of use. Re-charging the same key is a no-op. Caller commits."""
    await lock_owner(session, user_id)
    existing = await session.scalar(select(CreditLedger).where(
        CreditLedger.user_id == user_id, CreditLedger.idempotency_key == key))
    used, limit = await meter_usage(session, user_id, meter, today)
    if existing is not None:
        return used, limit
    if used >= limit:
        raise ApiError(409, f"{meter}_limit_reached", limit_message, {"used": used, "limit": limit})
    session.add(CreditLedger(user_id=user_id, meter=meter, delta=1, period_start=today.replace(day=1),
                             reason=reason[:120], idempotency_key=key))
    await session.flush()
    return used + 1, limit


async def refund(session: AsyncSession, user_id: uuid.UUID, meter: str, key: str, today: date) -> None:
    """Compensate a charge whose work failed. Idempotent. Caller commits."""
    charged = await session.scalar(select(CreditLedger).where(
        CreditLedger.user_id == user_id, CreditLedger.idempotency_key == key))
    if charged is None:
        return
    refund_key = f"{key}:refund"
    if await session.scalar(select(CreditLedger.id).where(
            CreditLedger.user_id == user_id, CreditLedger.idempotency_key == refund_key)):
        return
    session.add(CreditLedger(user_id=user_id, meter=meter, delta=-1, period_start=charged.period_start,
                             reason="refund: the work failed", idempotency_key=refund_key))
    await session.flush()
