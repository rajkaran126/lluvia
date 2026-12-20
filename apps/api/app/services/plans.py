"""
Plan definitions for the SQLite development database and tests. In Postgres the
rows are inserted by migration 20261204000001_foundation.sql — keep in step.
"""
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import SubscriptionPlan

_SHARED_FEATURES = {"vault": True, "diary_lock": True, "offline_journal": True}
_PLUS_ONLY = ["muse", "recurring_scheduling", "automated_delivery", "voice_greetings",
              "time_capsules", "together", "journal_ai", "life_replay", "advanced_memory", "writing_style",
              "virtual_gifts", "premium_templates", "gift_recommendations"]

PLAN_DEFINITIONS = [
    dict(
        code="free", name="LLUVIA Free", monthly_price_paise=0, annual_price_paise=None,
        limits={"contacts": 25, "ai_greetings_per_month": 10, "surprise_pages_per_month": 1,
                "journal_storage_mb": 500, "deliveries_per_month": 0, "card_images": 50,
                "memories": 100, "ai_assist_per_month": 0, "voice_tts_per_month": 0,
                "celebration_media": 30, "time_capsules": 0, "memory_books": 1, "memory_book_entries": 20,
                "video_renders_per_month": 0, "together_invites": 0},
        features={**{k: False for k in _PLUS_ONLY}, **_SHARED_FEATURES},
    ),
    dict(
        code="plus", name="LLUVIA Plus", monthly_price_paise=4900, annual_price_paise=49900,
        limits={"contacts": 100, "ai_greetings_per_month": 50, "surprise_pages_per_month": 10,
                "journal_storage_mb": 5000, "deliveries_per_month": 60, "card_images": 500,
                "memories": 2000, "ai_assist_per_month": 300, "voice_tts_per_month": 30,
                "celebration_media": 300, "time_capsules": 50, "memory_books": 20, "memory_book_entries": 500,
                "video_renders_per_month": 5, "together_invites": 20},
        features={**{k: True for k in _PLUS_ONLY}, **_SHARED_FEATURES},
    ),
]


async def ensure_plans(session: AsyncSession) -> None:
    existing = {p.code: p for p in (await session.scalars(select(SubscriptionPlan))).all()}
    for plan in PLAN_DEFINITIONS:
        row = existing.get(plan["code"])
        if row is None:
            session.add(SubscriptionPlan(**plan))
        else:  # dev databases created before a phase added limits
            row.limits = {**plan["limits"], **(row.limits or {})}
            row.features = {**plan["features"], **(row.features or {})}
    await session.flush()
