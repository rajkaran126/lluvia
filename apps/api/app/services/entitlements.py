from datetime import date

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Contact, CreditLedger, SubscriptionPlan
from app.schemas import EntitlementsOut, UsageMeter
from app.services.accounts import get_live_subscription
from app.services.journal import storage_used_bytes


async def compute_entitlements(session: AsyncSession, user_id, today: date) -> EntitlementsOut:
    subscription = await get_live_subscription(session, user_id)
    # No live subscription (expired/cancelled) degrades to Free — personal data is never removed.
    plan_code = subscription.plan_code if subscription else "free"
    plan = await session.get(SubscriptionPlan, plan_code)
    if plan is None:
        raise RuntimeError(f"subscription plan '{plan_code}' missing — run migrations/seed")

    contacts_used = await session.scalar(
        select(func.count()).select_from(Contact)
        .where(Contact.owner_id == user_id, Contact.deleted_at.is_(None))
    ) or 0

    period_start = today.replace(day=1)

    async def meter_used(meter: str) -> int:
        total = await session.scalar(
            select(func.coalesce(func.sum(CreditLedger.delta), 0))
            .where(CreditLedger.user_id == user_id, CreditLedger.meter == meter,
                   CreditLedger.period_start == period_start)
        )
        return int(total or 0)

    return EntitlementsOut(
        plan=plan.code,
        contacts=UsageMeter(used=contacts_used, limit=plan.limits["contacts"]),
        ai_greetings_this_month=UsageMeter(used=await meter_used("ai_greetings"),
                                           limit=plan.limits["ai_greetings_per_month"]),
        surprise_pages_this_month=UsageMeter(used=await meter_used("surprise_pages"),
                                             limit=plan.limits["surprise_pages_per_month"]),
        deliveries_this_month=UsageMeter(used=await meter_used("deliveries"),
                                         limit=int(plan.limits.get("deliveries_per_month", 0))),
        journal_storage_bytes=UsageMeter(used=await storage_used_bytes(session, user_id),
                                         limit=int(plan.limits.get("journal_storage_mb", 500)) * 1024 * 1024),
        features={k: bool(v) for k, v in plan.features.items()},
    )
