"""The plan an account actually gets (spec §29 "centralised subscription entitlements").

Starts from the live subscription's plan (no live subscription → Free; personal data is never removed on
downgrade) and applies any unexpired per-account grants from the `entitlements` table: an integer grant
overrides a limit, a boolean grant overrides a feature. Every limit check in the API goes through here.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import EntitlementGrant, SubscriptionPlan, utcnow
from app.services.accounts import get_live_subscription


@dataclass
class EffectivePlan:
    code: str
    name: str
    monthly_price_paise: int
    annual_price_paise: int | None
    limits: dict = field(default_factory=dict)
    features: dict = field(default_factory=dict)
    granted: list[str] = field(default_factory=list)


async def effective_plan(session: AsyncSession, user_id: uuid.UUID) -> EffectivePlan:
    sub = await get_live_subscription(session, user_id)
    plan = await session.get(SubscriptionPlan, sub.plan_code if sub else "free")
    if plan is None:
        raise RuntimeError("subscription plans missing — run migrations/seed")
    out = EffectivePlan(code=plan.code, name=plan.name, monthly_price_paise=plan.monthly_price_paise,
                        annual_price_paise=plan.annual_price_paise, limits=dict(plan.limits or {}),
                        features=dict(plan.features or {}))
    grants = (await session.scalars(select(EntitlementGrant).where(
        EntitlementGrant.user_id == user_id,
        or_(EntitlementGrant.expires_at.is_(None), EntitlementGrant.expires_at > utcnow())))).all()
    for g in grants:
        if g.int_value is not None:
            out.limits[g.key] = g.int_value
            out.granted.append(g.key)
        elif g.bool_value is not None:
            out.features[g.key] = g.bool_value
            out.granted.append(g.key)
    return out
