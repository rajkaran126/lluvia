"""Background worker: runs periodic maintenance jobs against the same database as the API.

Run with ``python -m app.worker`` (loop) or ``python -m app.worker --once`` (single pass, for
Cloud Scheduler / cron). It shares settings and models with the API on purpose, so there is one
definition of the schema-facing code.

Phase 1 ships one job. Reminder delivery, AI generation queues and scheduled messages arrive with
their modules (Phase 4+) and register here.
"""

from __future__ import annotations

import argparse
import asyncio
import logging
import signal
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime

from datetime import timedelta

from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_engine, session_scope
from app.models import AuditLog, Contact, JournalEntry, MoodRecord, Occasion, Subscription

log = logging.getLogger("lluvia.worker")


@dataclass(frozen=True)
class Job:
    name: str
    interval_seconds: int
    run: Callable[[AsyncSession, datetime], Awaitable[int]]


async def expire_cancelled_subscriptions(session: AsyncSession, now: datetime) -> int:
    """Subscriptions the user cancelled whose paid period has ended become ``expired``.

    Only the unambiguous case is handled here; payment-failure grace handling belongs to the
    billing phase. Entitlements already fall back to Free for any non-live subscription, and
    personal data is never removed on downgrade.
    """
    result = await session.execute(
        update(Subscription)
        .where(
            Subscription.cancel_at_period_end.is_(True),
            Subscription.status.in_(("active", "trialing")),
            Subscription.current_period_end.is_not(None),
            Subscription.current_period_end < now,
        )
        .values(status="expired", version=Subscription.version + 1)
        .returning(Subscription.id, Subscription.user_id)
    )
    rows = result.all()
    for sub_id, user_id in rows:
        session.add(AuditLog(actor_id=None, action="subscription.expired", target_type="subscription",
                             target_id=str(sub_id), metadata_={"user_id": str(user_id), "by": "worker"}))
    await session.commit()
    return len(rows)


PURGE_AFTER = timedelta(days=30)


async def purge_deleted_circle_records(session: AsyncSession, now: datetime) -> int:
    """Permanently remove contacts and occasions deleted more than 30 days ago.

    Deletion is soft at first so every device can sync the removal; after the grace period the data
    is gone for good (cascades to preferences, group memberships and source links).
    """
    cutoff = now - PURGE_AFTER
    occasions = await session.execute(
        delete(Occasion).where(Occasion.deleted_at.is_not(None), Occasion.deleted_at < cutoff))
    contacts = await session.execute(
        delete(Contact).where(Contact.deleted_at.is_not(None), Contact.deleted_at < cutoff))
    await session.commit()
    return (occasions.rowcount or 0) + (contacts.rowcount or 0)


async def purge_deleted_journal_records(session: AsyncSession, now: datetime) -> int:
    """Remove diary tombstones older than 30 days.

    Deleting an entry wipes its words and files immediately (see services.journal.wipe_entry); only an
    empty row stays behind so other devices learn about the deletion. Moods work the same way.
    """
    cutoff = now - PURGE_AFTER
    entries = await session.execute(
        delete(JournalEntry).where(JournalEntry.deleted_at.is_not(None), JournalEntry.deleted_at < cutoff))
    moods = await session.execute(
        delete(MoodRecord).where(MoodRecord.deleted_at.is_not(None), MoodRecord.deleted_at < cutoff))
    await session.commit()
    return (entries.rowcount or 0) + (moods.rowcount or 0)


JOBS: tuple[Job, ...] = (
    Job("expire_cancelled_subscriptions", interval_seconds=15 * 60, run=expire_cancelled_subscriptions),
    Job("purge_deleted_circle_records", interval_seconds=6 * 60 * 60, run=purge_deleted_circle_records),
    Job("purge_deleted_journal_records", interval_seconds=6 * 60 * 60, run=purge_deleted_journal_records),
)


async def run_job(job: Job) -> None:
    async with session_scope() as session:
        try:
            changed = await job.run(session, datetime.now(UTC))
            log.info("job=%s ok changed=%d", job.name, changed)
        except Exception:  # one failing job must not stop the others
            await session.rollback()
            log.exception("job=%s failed", job.name)


async def run_once() -> None:
    for job in JOBS:
        await run_job(job)


async def run_forever(stop: asyncio.Event) -> None:
    last_run: dict[str, float] = {}
    loop = asyncio.get_running_loop()
    while not stop.is_set():
        for job in JOBS:
            if loop.time() - last_run.get(job.name, float("-inf")) >= job.interval_seconds:
                await run_job(job)
                last_run[job.name] = loop.time()
        try:
            await asyncio.wait_for(stop.wait(), timeout=30)
        except TimeoutError:
            pass


async def main(once: bool) -> None:
    get_engine()
    if once:
        await run_once()
        return
    stop = asyncio.Event()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            asyncio.get_running_loop().add_signal_handler(sig, stop.set)
        except NotImplementedError:  # Windows: Ctrl+C still raises KeyboardInterrupt
            pass
    log.info("worker started with %d job(s)", len(JOBS))
    await run_forever(stop)
    log.info("worker stopped")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="LLUVIA background worker")
    parser.add_argument("--once", action="store_true", help="run every job once and exit")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    try:
        asyncio.run(main(args.once))
    except KeyboardInterrupt:
        pass
