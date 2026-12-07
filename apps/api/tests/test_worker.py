from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app.core.db import session_scope
from app.dev_seed import DEMO_USER_ID
from app.models import AuditLog, Subscription
from app.worker import expire_cancelled_subscriptions

AUTH = {"Authorization": f"Bearer dev-{DEMO_USER_ID}"}


async def _set_demo_subscription(**values) -> None:
    async with session_scope() as session:
        sub = await session.scalar(select(Subscription).where(Subscription.user_id == DEMO_USER_ID))
        for key, value in values.items():
            setattr(sub, key, value)
        await session.commit()


async def _run_job(now: datetime) -> int:
    async with session_scope() as session:
        return await expire_cancelled_subscriptions(session, now)


async def test_cancelled_plus_expires_after_period_and_degrades_to_free(app, client):
    now = datetime.now(UTC)
    await _set_demo_subscription(plan_code="plus", provider="razorpay", billing_interval="month",
                                 current_period_end=now - timedelta(hours=1), cancel_at_period_end=True)
    assert (await client.get("/api/v1/me/entitlements", headers=AUTH)).json()["plan"] == "plus"

    assert await _run_job(now) == 1

    async with session_scope() as session:
        sub = await session.scalar(select(Subscription).where(Subscription.user_id == DEMO_USER_ID))
        assert sub.status == "expired"
        audit = await session.scalar(select(AuditLog).where(AuditLog.action == "subscription.expired"))
        assert audit is not None and audit.actor_id is None
    assert (await client.get("/api/v1/me/entitlements", headers=AUTH)).json()["plan"] == "free"
    # Downgrade never removes personal data.
    assert (await client.get("/api/v1/dashboard/summary", headers=AUTH)).json()["stats"]["circle_count"] == 4


async def test_job_leaves_renewing_and_unfinished_periods_alone(app):
    now = datetime.now(UTC)
    # Renewing subscription past its period end: billing (not this job) decides what happens.
    await _set_demo_subscription(plan_code="plus", current_period_end=now - timedelta(days=1),
                                 cancel_at_period_end=False)
    assert await _run_job(now) == 0
    # Cancelled but the paid period is still running.
    await _set_demo_subscription(current_period_end=now + timedelta(days=3), cancel_at_period_end=True)
    assert await _run_job(now) == 0
