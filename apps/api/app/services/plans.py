"""
Plan definitions for the SQLite development database and tests. In Postgres the
rows are inserted by migration 20261204000001_foundation.sql — keep in step.
"""
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import SubscriptionPlan

_SHARED_FEATURES = {"vault": True, "diary_lock": True, "offline_journal": True}
_PLUS_ONLY = ["muse", "recurring_scheduling", "automated_delivery", "voice_greetings",
              "time_capsules", "together", "journal_ai", "life_replay"]

PLAN_DEFINITIONS = [
    dict(
        code="free", name="LLUVIA Free", monthly_price_paise=0, annual_price_paise=None,
        limits={"contacts": 25, "ai_greetings_per_month": 10, "surprise_pages_per_month": 1,
                "journal_storage_mb": 500},
        features={**{k: False for k in _PLUS_ONLY}, **_SHARED_FEATURES},
    ),
    dict(
        code="plus", name="LLUVIA Plus", monthly_price_paise=4900, annual_price_paise=49900,
        limits={"contacts": 100, "ai_greetings_per_month": 50, "surprise_pages_per_month": 10,
                "journal_storage_mb": 5000},
        features={**{k: True for k in _PLUS_ONLY}, **_SHARED_FEATURES},
    ),
]


async def ensure_plans(session: AsyncSession) -> None:
    existing = set((await session.scalars(select(SubscriptionPlan.code))).all())
    for plan in PLAN_DEFINITIONS:
        if plan["code"] not in existing:
            session.add(SubscriptionPlan(**plan))
    await session.flush()
