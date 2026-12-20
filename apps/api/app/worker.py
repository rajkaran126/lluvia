"""Background worker: runs periodic maintenance jobs against the same database as the API.

Run with ``python -m app.worker`` (loop) or ``python -m app.worker --once`` (single pass, for
Cloud Scheduler / cron). It shares settings and models with the API on purpose, so there is one
definition of the schema-facing code.

Phase 4 adds LLUVIA Flow: ``flow_dispatch`` runs due reminders and scheduled greetings every 30 seconds
(Cloud Scheduler can instead call POST /api/v1/internal/flow/tick), and ``reconcile_occasion_reminders``
keeps one reminder job per occasion.
"""

from __future__ import annotations

import argparse
import os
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
from sqlalchemy import select

from app.models import (
    Card, Contact, JournalEntry, MediaAsset, MoodRecord, Notification, Occasion, Template,
    WebhookEvent,
)
from app.services import flow
from app.services.card_doc import CardDoc, asset_ids
from app.services.media import CARD_BUCKET, get_media_store

log = logging.getLogger("lluvia.worker")


@dataclass(frozen=True)
class Job:
    name: str
    interval_seconds: int
    run: Callable[[AsyncSession, datetime], Awaitable[int]]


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


async def flow_dispatch(session: AsyncSession, now: datetime) -> int:
    results = await flow.run_dispatch(session, now)
    return results["ran"] + results["retried"]


async def reconcile_occasion_reminders(session: AsyncSession, now: datetime) -> int:
    return await flow.reconcile_occasion_reminders(session, now)


async def prune_flow_records(session: AsyncSession, now: datetime) -> int:
    """Read notifications go after 180 days, unread after a year; webhook ids after 30 days."""
    a = await session.execute(delete(Notification).where(
        Notification.read_at.is_not(None), Notification.created_at < now - timedelta(days=180)))
    b = await session.execute(delete(Notification).where(Notification.created_at < now - timedelta(days=365)))
    c = await session.execute(delete(WebhookEvent).where(WebhookEvent.received_at < now - timedelta(days=30)))
    await session.commit()
    return (a.rowcount or 0) + (b.rowcount or 0) + (c.rowcount or 0)


async def purge_orphan_card_images(session: AsyncSession, now: datetime) -> int:
    """Card images no card or saved template uses any more, a day after upload (so a card being edited
    keeps images that are uploaded before it's saved)."""
    candidates = (await session.scalars(select(MediaAsset).where(
        MediaAsset.kind == "card_image", MediaAsset.created_at < now - timedelta(days=1)).limit(500))).all()
    if not candidates:
        return 0
    owners = {a.owner_id for a in candidates}
    used: set = set()
    docs = (await session.scalars(select(Card.doc).where(Card.owner_id.in_(owners)))).all()
    docs += [d for d in (await session.scalars(select(Template.card_doc).where(
        Template.owner_id.in_(owners), Template.card_doc.is_not(None)))).all()]
    for doc in docs:
        try:
            used |= asset_ids(CardDoc.model_validate(doc))
        except Exception:  # an unreadable doc: keep everything for this pass
            return 0
    orphans = [a for a in candidates if a.id not in used]
    if orphans:
        await get_media_store(CARD_BUCKET).delete([a.storage_path for a in orphans])
        for a in orphans:
            await session.delete(a)
    await session.commit()
    return len(orphans)


async def index_for_search(session: AsyncSession, now: datetime) -> int:
    """Backfill search vectors for memories and authorised diary entries (no-op without an embedder)."""
    from app.services import journal_ai, memories
    n = await memories.backfill(session) + await journal_ai.index_entries(session)
    await session.commit()
    return n


async def expire_muse_proposals(session: AsyncSession, now: datetime) -> int:
    """Muse suggestions nobody approved within a week lapse."""
    from sqlalchemy import update

    from app.models import AIAction
    from app.services.muse import PROPOSAL_TTL
    res = await session.execute(update(AIAction).where(AIAction.status == "proposed",
                                                       AIAction.created_at < now - PROPOSAL_TTL)
                                .values(status="expired", decided_at=now))
    await session.commit()
    return res.rowcount or 0


async def purge_orphan_celebration_images(session: AsyncSession, now: datetime) -> int:
    """Celebration photos that no surprise page (draft or published) or gift uses, a day after upload."""
    from app.models import DigitalGift, SurprisePage
    from app.services.moments import CELEBRATION_BUCKET
    from app.services.moments_doc import MomentDoc, photo_ids
    candidates = (await session.scalars(select(MediaAsset).where(
        MediaAsset.kind == "celebration_image", MediaAsset.deleted_at.is_(None),
        MediaAsset.created_at < now - timedelta(days=1)).limit(500))).all()
    if not candidates:
        return 0
    owners = {a.owner_id for a in candidates}
    used: set = set()
    for doc, pub in (await session.execute(select(SurprisePage.doc, SurprisePage.published_doc).where(
            SurprisePage.owner_id.in_(owners), SurprisePage.deleted_at.is_(None)))).all():
        for d in (doc, pub):
            if d is None:
                continue
            try:
                used |= photo_ids(MomentDoc.model_validate(d))
            except Exception:  # an unreadable document: keep everything for this pass
                return 0
    used |= set((await session.scalars(select(DigitalGift.photo_asset_id).where(
        DigitalGift.owner_id.in_(owners), DigitalGift.deleted_at.is_(None),
        DigitalGift.photo_asset_id.is_not(None)))).all())
    orphans = [a for a in candidates if a.id not in used]
    if orphans:
        await get_media_store(CELEBRATION_BUCKET).delete([a.storage_path for a in orphans])
        for a in orphans:
            await session.delete(a)
    await session.commit()
    return len(orphans)


async def prune_rate_limits(session: AsyncSession, now: datetime) -> int:
    from app.services.moments import prune_rate_limits as prune
    n = await prune(session, now)
    await session.commit()
    return n


async def billing_lifecycle(session: AsyncSession, now: datetime) -> int:
    """End subscriptions whose grace or cancelled period is over; start grace for lapsed paid periods."""
    from app.services import billing
    n = await billing.expire_due(session, now) + await billing.mark_dev_checkouts_abandoned(session, now)
    await session.commit()
    return n


async def notify_unlocks(session: AsyncSession, now: datetime) -> int:
    """Time capsules and letters to your future self that have opened: tell the owner once. Notifications never
    contain the contents ("A letter to your future self is ready to open")."""
    from app.models import JournalEntry, TimeCapsule
    from app.services.flow import notify
    n = 0
    caps = (await session.scalars(select(TimeCapsule).where(
        TimeCapsule.status == "sealed", TimeCapsule.deleted_at.is_(None), TimeCapsule.owner_notified_at.is_(None),
        TimeCapsule.unlock_at <= now).limit(200))).all()
    for c in caps:
        body = ("It's open now. Share the link with " + (c.recipient_name or "them") + " if you haven't already."
                if c.audience == "shared" else "It's open now.")
        await notify(session, c.owner_id, "custom_reminder", f"Your time capsule “{c.title[:60]}” has opened", body,
                     f"/app/capsules/{c.id}", push_body="A time capsule has opened.")
        c.owner_notified_at = now
        n += 1
    letters = (await session.scalars(select(JournalEntry).where(
        JournalEntry.entry_type == "future_letter", JournalEntry.deleted_at.is_(None),
        JournalEntry.unlock_at.is_not(None), JournalEntry.unlock_at <= now,
        JournalEntry.unlock_notified_at.is_(None)).limit(200))).all()
    for e in letters:
        await notify(session, e.owner_id, "journal_reminder", "A letter to your future self is ready to open", "",
                     f"/app/journal?entry={e.id}")
        e.unlock_notified_at = now
        n += 1
    await session.commit()
    return n


async def render_videos(session: AsyncSession, now: datetime) -> int:
    from app.services.render import process_queue
    return await process_queue(session)


# Older name kept for callers and tests: subscription expiry is part of the billing lifecycle now.
expire_cancelled_subscriptions = billing_lifecycle


async def prune_operations(session: AsyncSession, now: datetime) -> int:
    """Retention (Phase 9): resolved abuse reports after a year; the audit log after two years."""
    from app.models import AbuseReport, AuditLog
    a = await session.execute(delete(AbuseReport).where(AbuseReport.status != "open",
                                                        AbuseReport.resolved_at < now - timedelta(days=365)))
    b = await session.execute(delete(AuditLog).where(AuditLog.created_at < now - timedelta(days=730)))
    await session.commit()
    return (a.rowcount or 0) + (b.rowcount or 0)


JOBS: tuple[Job, ...] = (
    Job("flow_dispatch", interval_seconds=30, run=flow_dispatch),
    Job("reconcile_occasion_reminders", interval_seconds=10 * 60, run=reconcile_occasion_reminders),
    Job("prune_flow_records", interval_seconds=24 * 60 * 60, run=prune_flow_records),
    Job("purge_orphan_card_images", interval_seconds=6 * 60 * 60, run=purge_orphan_card_images),
    Job("purge_deleted_circle_records", interval_seconds=6 * 60 * 60, run=purge_deleted_circle_records),
    Job("purge_deleted_journal_records", interval_seconds=6 * 60 * 60, run=purge_deleted_journal_records),
    Job("index_for_search", interval_seconds=5 * 60, run=index_for_search),
    Job("expire_muse_proposals", interval_seconds=60 * 60, run=expire_muse_proposals),
    Job("purge_orphan_celebration_images", interval_seconds=6 * 60 * 60, run=purge_orphan_celebration_images),
    Job("prune_rate_limits", interval_seconds=60 * 60, run=prune_rate_limits),
    Job("billing_lifecycle", interval_seconds=15 * 60, run=billing_lifecycle),
    Job("notify_unlocks", interval_seconds=5 * 60, run=notify_unlocks),
    Job("render_videos", interval_seconds=60, run=render_videos),
    Job("prune_operations", interval_seconds=24 * 60 * 60, run=prune_operations),
)
WORKER_NAME = os.environ.get("K_REVISION") or os.environ.get("HOSTNAME") or "worker"


async def heartbeat(job_name: str | None, failed: bool = False) -> None:
    """Record that this worker is alive (read by /internal/ready, /internal/metrics and the admin area)."""
    from app import __version__
    from app.models import WorkerHeartbeat
    try:
        async with session_scope() as session:
            row = await session.get(WorkerHeartbeat, WORKER_NAME[:120])
            if row is None:
                row = WorkerHeartbeat(worker=WORKER_NAME[:120], version=__version__)
                session.add(row)
            now = datetime.now(UTC)
            row.version, row.last_beat_at, row.last_job = __version__, now, job_name
            if failed:
                row.last_error_at = now
            await session.commit()
    except Exception:  # never let monitoring break the work
        log.exception("heartbeat failed")


async def run_job(job: Job) -> bool:
    async with session_scope() as session:
        try:
            changed = await job.run(session, datetime.now(UTC))
            log.info("job finished", extra={"job": job.name, "changed": changed})
            ok = True
        except Exception:  # one failing job must not stop the others
            await session.rollback()
            log.exception("job failed", extra={"job": job.name})
            ok = False
    await heartbeat(job.name, failed=not ok)
    return ok


async def run_once(only: str | None = None) -> bool:
    """Run every job, or the comma-separated ones named (one Cloud Scheduler trigger per group). False if any failed."""
    names = [n.strip() for n in only.split(",") if n.strip()] if only else None
    unknown = [n for n in names or [] if n not in {j.name for j in JOBS}]
    if unknown:
        raise SystemExit(f"unknown job(s) {', '.join(unknown)}; choose from: {', '.join(j.name for j in JOBS)}")
    jobs = [j for j in JOBS if names is None or j.name in names]
    results = [await run_job(job) for job in jobs]
    return all(results)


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


async def main(once: bool, only: str | None = None) -> int:
    get_engine()
    if once or only:
        return 0 if await run_once(only) else 1
    stop = asyncio.Event()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            asyncio.get_running_loop().add_signal_handler(sig, stop.set)
        except NotImplementedError:  # Windows: Ctrl+C still raises KeyboardInterrupt
            pass
    log.info("worker started with %d job(s)", len(JOBS))
    await run_forever(stop)
    log.info("worker stopped")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="LLUVIA background worker")
    parser.add_argument("--once", action="store_true", help="run every job once and exit")
    parser.add_argument("--job", help="run only these jobs (comma-separated) once and exit; exit code 1 if any fails")
    args = parser.parse_args()
    from app.core.middleware import configure_logging
    configure_logging()
    code = 0
    try:
        code = asyncio.run(main(args.once, args.job))
    except KeyboardInterrupt:
        pass
    raise SystemExit(code)
