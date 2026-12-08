"""
LLUVIA Flow — durable server-side scheduling (spec §25).

PostgreSQL is the source of truth. A job stores the wall-clock time and IANA timezone the person
chose; ``next_run_at`` is the UTC instant of its next occurrence, recomputed after every run so
daylight-saving changes and leap years are applied per occurrence.

Execution (worker loop, or Cloud Scheduler calling /internal/flow/tick):
1. *Claim* due jobs with a compare-and-set on ``locked_until`` (a lease). Two workers can't claim the
   same job; a crashed worker's lease simply expires and the job is claimed again.
2. Insert one ``deliveries`` row per occurrence — unique on (job, planned time), so an occurrence is
   never executed twice even if a job is claimed twice.
3. Check consent, opt-outs, plan and approval *at send time*, then call the channel adapter.
4. Retry transient failures with exponential backoff; give up after MAX_ATTEMPTS and tell the person.
5. Advance the job to its next occurrence (or finish it), release the lease, commit.

Time rules:
* A wall-clock time that doesn't exist (spring-forward gap) runs at the first valid instant after it;
  an ambiguous time (fall-back) runs at its first occurrence.
* Monthly on the 31st runs on the last day of shorter months. Yearly Feb 29 follows feb29_policy.
* Missed runs (worker down) are still executed within a grace window; older ones are recorded as
  "expired" and the job moves on — a stale "happy birthday" is never sent days late.
"""

from __future__ import annotations

import calendar
import logging
import uuid
from collections.abc import Iterator
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import and_, delete, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models import (
    Contact, Delivery, DeliveryAttempt, DevicePushToken, Greeting, Notification, Occasion, Profile,
    RecipientConsent, ScheduledJob, UserDevice, UserPreferences, utcnow,
)
from app.services import channels
from app.services.channels import EmailMessage, SendError
from app.services.greetings import occasion_label
from app.services.occasions import anniversary_in_year
from app.services.usage import charge, has_feature, refund

log = logging.getLogger("lluvia.flow")

LEASE = timedelta(minutes=5)
GRACE_REMINDER = timedelta(hours=12)
GRACE_DELIVERY = timedelta(hours=6)
RETRY_DELAYS = (60, 5 * 60, 25 * 60, 2 * 60 * 60)   # seconds; 5 attempts in total
MAX_ATTEMPTS = len(RETRY_DELAYS) + 1
APPROVAL_NOTICE = timedelta(days=3)
MAX_ACTIVE_JOBS = 500
ACTIVE_STATUSES = ("scheduled", "approval_required", "queued", "processing")
SELF_KINDS = ("occasion_reminder", "journal_reminder", "custom_reminder", "greeting_reminder")
OCCASION_TO_GREETING = {"birthday": "birthday", "anniversary": "anniversary", "custom": "custom"}


# ---------------------------------------------------------------------------
# Time math
# ---------------------------------------------------------------------------
def aware(dt: datetime | None) -> datetime | None:
    """SQLite returns naive datetimes (stored as UTC); Postgres returns aware ones."""
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def local_to_utc(d: date, t: time, tz: ZoneInfo) -> datetime:
    local = datetime.combine(d, t, tzinfo=tz)  # fold=0: first of an ambiguous pair
    utc = local.astimezone(UTC)
    if utc.astimezone(tz).replace(tzinfo=None) != local.replace(tzinfo=None):
        # Non-existent wall time (DST gap): Python resolved it with the pre-transition offset, which lands
        # just after the gap — the first valid instant. Normalise so callers see a consistent value.
        utc = utc.astimezone(tz).astimezone(UTC)
    return utc


def _clamp_day(year: int, month: int, day: int) -> date:
    return date(year, month, min(day, calendar.monthrange(year, month)[1]))


def fire_dates(job: ScheduledJob, start: date) -> Iterator[tuple[date, date]]:
    """(local date to fire on, occurrence date it belongs to), ascending, from ``start`` on."""
    first = job.start_date
    if job.kind == "occasion_reminder":
        offsets = sorted({int(k) for k in (job.offsets_days or [])})
        if not offsets:
            return
        years = [first.year] if job.recurrence == "none" else range(max(start.year - 1, first.year), start.year + 3)
        out = []
        for y in years:
            occ = first if job.recurrence == "none" else anniversary_in_year(first, y, job.feb29_policy)
            out += [(occ - timedelta(days=k), occ) for k in offsets]
        yield from sorted(f for f in out if f[0] >= start)
        return

    end = job.end_date or date.max
    begin = max(start, first)
    if job.recurrence == "none":
        if first >= start:
            yield first, first
        return
    if job.recurrence == "daily":
        d = begin
        while d <= end and d <= start + timedelta(days=800):
            yield d, d
            d += timedelta(days=1)
        return
    if job.recurrence == "weekly":
        days = set(job.weekdays or []) or {first.isoweekday()}
        d = begin
        while d <= end and d <= start + timedelta(days=800):
            if d.isoweekday() in days:
                yield d, d
            d += timedelta(days=1)
        return
    if job.recurrence == "monthly":
        y, m = begin.year, begin.month
        for _ in range(60):
            d = _clamp_day(y, m, first.day)
            if d > end:
                return
            if d >= begin:
                yield d, d
            y, m = (y + 1, 1) if m == 12 else (y, m + 1)
        return
    if job.recurrence == "yearly":
        for y in range(begin.year, begin.year + 6):
            d = anniversary_in_year(first, y, job.feb29_policy)
            if d > end:
                return
            if d >= begin:
                yield d, d


def compute_next_run(job: ScheduledJob, after: datetime) -> tuple[datetime | None, date | None]:
    tz = ZoneInfo(job.timezone)
    start = after.astimezone(tz).date() - timedelta(days=1)
    for fire, occ in fire_dates(job, start):
        at = local_to_utc(fire, job.local_time, tz)
        if at > after:
            return at, occ
    return None, None


def describe_status_after_run(delivery_status: str) -> str:
    return {"delivered": "delivered", "submitted": "submitted", "failed": "failed", "expired": "expired",
            "cancelled": "cancelled", "queued": "queued", "processing": "processing"}[delivery_status]


def refresh_schedule(job: ScheduledJob, now: datetime) -> None:
    """Recompute after an edit. Keeps a finished one-time job finished if its time has passed."""
    nxt, occ = compute_next_run(job, max(now, aware(job.last_run_at)) if job.last_run_at else now)
    job.next_run_at, job.next_occurrence_date = nxt, occ
    if job.status in ("cancelled",):
        return
    if nxt is None:
        if job.status in ("scheduled", "approval_required"):
            job.status = "expired" if job.last_run_at is None else job.status
        return
    job.status = "approval_required" if needs_approval(job) else "scheduled"


def needs_approval(job: ScheduledJob) -> bool:
    """An approval covers the next occurrence only: each run consumes it (process_job clears approved_at)."""
    return bool(job.requires_approval and job.approved_at is None)


# ---------------------------------------------------------------------------
# Occasion reminders: one derived job per occasion, kept in step with the occasion
# ---------------------------------------------------------------------------
def reminder_time(prefs: UserPreferences | None) -> time:
    raw = ((prefs.notifications or {}) if prefs else {}).get("reminder_time") or "09:00"
    try:
        h, m = (int(x) for x in raw.split(":"))
        return time(h, m)
    except ValueError:
        return time(9, 0)


async def sync_occasion_reminder(session: AsyncSession, occasion: Occasion, now: datetime | None = None) -> None:
    """Create, update or remove the reminder job for one occasion. Caller commits."""
    now = now or utcnow()
    job = await session.scalar(select(ScheduledJob).where(
        ScheduledJob.kind == "occasion_reminder", ScheduledJob.occasion_id == occasion.id))
    contact = await session.get(Contact, occasion.contact_id) if occasion.contact_id else None
    if occasion.deleted_at is not None or (contact is not None and contact.deleted_at is not None):
        if job is not None:
            await session.delete(job)
        return
    profile = await session.get(Profile, occasion.owner_id)
    prefs = await session.get(UserPreferences, occasion.owner_id)
    if job is None:
        job = ScheduledJob(owner_id=occasion.owner_id, kind="occasion_reminder", channel="in_app",
                           occasion_id=occasion.id, dedupe_key=f"occasion:{occasion.id}", status="scheduled")
        session.add(job)
    job.title = occasion.title[:120]
    job.contact_id = occasion.contact_id
    job.timezone = profile.timezone if profile else occasion.timezone
    job.local_time = reminder_time(prefs)
    job.start_date = occasion.occasion_date
    job.recurrence = "none" if occasion.recurrence == "none" else "yearly"
    job.feb29_policy = occasion.feb29_policy
    job.offsets_days = sorted({int(k) for k in (occasion.reminder_offsets_days or []) if 0 <= int(k) <= 60})
    job.updated_at = now
    if not job.offsets_days:
        job.status, job.next_run_at, job.next_occurrence_date = "cancelled", None, None
        return
    if job.status == "cancelled":
        job.status = "scheduled"
    nxt, occ = compute_next_run(job, now)
    job.next_run_at, job.next_occurrence_date = nxt, occ
    if nxt is None and job.status in ("scheduled", "approval_required"):
        job.status = "expired"
    await session.flush()


async def resync_owner_reminders(session: AsyncSession, owner_id: uuid.UUID, now: datetime | None = None) -> None:
    """After a timezone or reminder-time change: reminders to yourself follow you. Caller commits."""
    now = now or utcnow()
    profile = await session.get(Profile, owner_id)
    prefs = await session.get(UserPreferences, owner_id)
    jobs = (await session.scalars(select(ScheduledJob).where(
        ScheduledJob.owner_id == owner_id, ScheduledJob.kind.in_(SELF_KINDS),
        ScheduledJob.status.in_(("scheduled", "approval_required"))))).all()
    for job in jobs:
        job.timezone = profile.timezone
        if job.kind == "occasion_reminder":
            job.local_time = reminder_time(prefs)
        # Never re-schedule an occurrence that has already run.
        after = max(now, aware(job.last_run_at)) if job.last_run_at else now
        job.next_run_at, job.next_occurrence_date = compute_next_run(job, after)
        job.updated_at = now
        if job.next_run_at is None:
            job.status = "expired"
    await session.flush()


async def reconcile_occasion_reminders(session: AsyncSession, now: datetime, limit: int = 500) -> int:
    """Worker job: catch occasions created or changed outside the occasion endpoints (imports, merges,
    contact deletion) and reminder jobs whose occasion is gone."""
    missing_or_stale = (await session.scalars(
        select(Occasion).outerjoin(ScheduledJob, and_(ScheduledJob.occasion_id == Occasion.id,
                                                      ScheduledJob.kind == "occasion_reminder"))
        .outerjoin(Contact, Contact.id == Occasion.contact_id)
        .where(or_(
            and_(ScheduledJob.id.is_(None), Occasion.deleted_at.is_(None), Contact.deleted_at.is_(None)),
            Occasion.updated_at > ScheduledJob.updated_at,
            and_(ScheduledJob.id.is_not(None), or_(Occasion.deleted_at.is_not(None), Contact.deleted_at.is_not(None))),
        )).limit(limit))).all()
    for occasion in missing_or_stale:
        await sync_occasion_reminder(session, occasion, now)
    await session.commit()
    return len(missing_or_stale)


# ---------------------------------------------------------------------------
# Notifications (in-app + optional push). Diary content never goes into one.
# ---------------------------------------------------------------------------
async def notify(session: AsyncSession, owner_id: uuid.UUID, kind: str, title: str, body: str = "",
                 link: str | None = None, job_id: uuid.UUID | None = None, delivery_id: uuid.UUID | None = None,
                 push_body: str | None = None) -> Notification:
    n = Notification(owner_id=owner_id, kind=kind, title=title[:140], body=body[:400], link=link, job_id=job_id,
                     delivery_id=delivery_id)
    session.add(n)
    await session.flush()
    await _push(session, owner_id, kind, title, push_body if push_body is not None else body, link)
    return n


async def _push(session: AsyncSession, owner_id: uuid.UUID, kind: str, title: str, body: str, link: str | None) -> None:
    adapter = channels.push_adapter()
    if adapter is None:
        return
    prefs = await session.get(UserPreferences, owner_id)
    notif_prefs = (prefs.notifications if prefs else {}) or {}
    if notif_prefs.get("hide_sensitive_previews", True):
        title, body = "LLUVIA", "You have a new reminder."
    tokens = (await session.scalars(select(DevicePushToken.token).join(UserDevice, UserDevice.id == DevicePushToken.device_id)
                                    .where(UserDevice.user_id == owner_id, UserDevice.revoked_at.is_(None)))).all()
    try:
        dead = await adapter.send(list(tokens), title, body, {"link": link or "/app/notifications", "kind": kind})
    except (SendError, Exception):  # push is best effort; the in-app notification is the record
        log.warning("push failed for kind=%s", kind)
        return
    if dead:
        await session.execute(delete(DevicePushToken).where(DevicePushToken.token.in_(dead)))


# ---------------------------------------------------------------------------
# Execution
# ---------------------------------------------------------------------------
async def claim_due(session: AsyncSession, now: datetime, worker: str, limit: int = 50) -> list[uuid.UUID]:
    candidates = (await session.scalars(
        select(ScheduledJob.id).where(
            ScheduledJob.status.in_(("scheduled", "approval_required")),
            ScheduledJob.next_run_at.is_not(None), ScheduledJob.next_run_at <= now,
            or_(ScheduledJob.locked_until.is_(None), ScheduledJob.locked_until < now))
        .order_by(ScheduledJob.next_run_at).limit(limit))).all()
    claimed = []
    for job_id in candidates:
        result = await session.execute(
            update(ScheduledJob).where(
                ScheduledJob.id == job_id, ScheduledJob.status.in_(("scheduled", "approval_required")),
                or_(ScheduledJob.locked_until.is_(None), ScheduledJob.locked_until < now))
            .values(locked_until=now + LEASE, locked_by=worker))
        if result.rowcount == 1:
            claimed.append(job_id)
    await session.commit()
    return claimed


async def _contact_name(session: AsyncSession, contact_id: uuid.UUID | None) -> str | None:
    if contact_id is None:
        return None
    c = await session.get(Contact, contact_id)
    return c.display_name.replace("(Demo)", "").strip() if c else None


async def _reminder(session: AsyncSession, job: ScheduledJob, delivery: Delivery, now: datetime) -> None:
    prefs = await session.get(UserPreferences, job.owner_id)
    notif = (prefs.notifications if prefs else {}) or {}
    if (job.kind == "occasion_reminder" and not notif.get("occasion_reminders", True)) or \
            (job.kind == "journal_reminder" and not notif.get("journal_reminders", False)):
        delivery.status, delivery.error_code = "cancelled", "turned_off"
        delivery.error_message = "Reminders of this kind are turned off in Settings."
        return
    tz = ZoneInfo(job.timezone)
    link: str | None = None
    if job.kind == "occasion_reminder":
        fire_day = aware(delivery.occurrence_at).astimezone(tz).date()
        days = (delivery.occurrence_date - fire_day).days if delivery.occurrence_date else 0
        when = "is today" if days == 0 else "is tomorrow" if days == 1 else f"is in {days} days"
        title, body = f"{job.title} {when}", "Write them a greeting?"
        occasion = await session.get(Occasion, job.occasion_id) if job.occasion_id else None
        kind = OCCASION_TO_GREETING.get(occasion.kind, "custom") if occasion else "custom"
        link = (f"/app/wishes/new?type={kind}" + (f"&contact={job.contact_id}" if job.contact_id else "")
                + (f"&occasion={occasion.id}" if occasion else ""))
    elif job.kind == "journal_reminder":
        # Never diary content; no streaks or guilt (spec §13.6).
        title, body, link = "A moment to write, if you'd like", job.note or "", "/app/journal"
    elif job.kind == "greeting_reminder":
        name = await _contact_name(session, job.contact_id)
        title = f"Time to send your greeting{f' to {name}' if name else ''}"
        body, link = job.note or "Open it to share on WhatsApp or copy it.", (
            f"/app/wishes/{job.greeting_id}?share=1" if job.greeting_id else "/app/wishes")
    else:
        title, body = job.title, job.note or ""
    await notify(session, job.owner_id, job.kind, title, body, link, job.id, delivery.id)
    delivery.status, delivery.delivered_at, delivery.provider = "delivered", now, "in_app"


async def _fail_permanently(session: AsyncSession, job: ScheduledJob, delivery: Delivery, code: str, message: str,
                            now: datetime) -> None:
    delivery.status, delivery.error_code, delivery.error_message = "failed", code, message[:500]
    delivery.next_attempt_at = None
    await refund(session, job.owner_id, "deliveries", f"delivery:{delivery.id}", now.date())
    prefs = await session.get(UserPreferences, job.owner_id)
    if ((prefs.notifications if prefs else {}) or {}).get("delivery_updates", True):
        name = await _contact_name(session, job.contact_id)
        await notify(session, job.owner_id, "delivery_update",
                     f"Couldn't send your greeting{f' to {name}' if name else ''}", message,
                     f"/app/flow?job={job.id}", job.id, delivery.id)


async def attempt_delivery(session: AsyncSession, job: ScheduledJob, delivery: Delivery, now: datetime) -> None:
    """One try at an external greeting delivery. Every check runs again at send time."""
    delivery.attempts += 1
    attempt = DeliveryAttempt(delivery_id=delivery.id, attempt_no=delivery.attempts, started_at=now)
    session.add(attempt)
    delivery.status, delivery.updated_at = "processing", now

    async def fail(code: str, message: str) -> None:
        attempt.outcome, attempt.error_code, attempt.error_message, attempt.finished_at = "failed", code, message, now
        await _fail_permanently(session, job, delivery, code, message, now)

    fresh = await session.get(ScheduledJob, job.id)
    if fresh is None or fresh.status == "cancelled":
        delivery.status, attempt.outcome, attempt.finished_at = "cancelled", "skipped", now
        return
    if not await has_feature(session, job.owner_id, "automated_delivery"):
        return await fail("plan_inactive", "Scheduled sending is part of LLUVIA Plus, which isn't active on your account.")
    greeting = await session.get(Greeting, job.greeting_id) if job.greeting_id else None
    if greeting is None or greeting.deleted_at is not None or not greeting.body.strip():
        return await fail("greeting_missing", "The greeting was deleted or is empty.")
    profile = await session.get(Profile, job.owner_id)
    sender = (profile.display_name or "").strip() if profile else ""
    if not sender:
        return await fail("sender_name_missing", "Add your name in Settings so people know who it's from.")
    address = job.recipient_address or ""
    if await channels.is_opted_out(session, job.channel, address):
        return await fail("recipient_opted_out", "This person has asked not to receive messages through LLUVIA.")
    if job.channel == "whatsapp":
        consent = await session.scalar(select(RecipientConsent).where(
            RecipientConsent.owner_id == job.owner_id, RecipientConsent.channel == "whatsapp",
            RecipientConsent.address == channels.normalise_address("whatsapp", address)))
        if consent is None or consent.status != "granted":
            return await fail("consent_missing", "They haven't agreed to receive WhatsApp messages from LLUVIA.")
        if len(channels.whatsapp_param(greeting.body)) > channels.MAX_WHATSAPP_TEXT:
            return await fail("too_long", "This greeting is too long for WhatsApp. Shorten it and schedule again.")
    try:
        await charge(session, job.owner_id, "deliveries", f"delivery:{delivery.id}", "scheduled delivery", now.date(),
                     limit_message="You've used this month's scheduled sends.")
    except Exception as err:  # ApiError from the quota check
        return await fail("limit_reached", getattr(err, "message", "You've used this month's scheduled sends."))

    try:
        if job.channel == "email":
            adapter = channels.email_adapter()
            if adapter is None:
                raise SendError("channel_unavailable", "Email sending isn't set up on this server.", False)
            token = channels.sign_unsubscribe("email", address)
            settings = get_settings()
            unsub_page = f"{settings.public_web_url.rstrip('/')}/unsubscribe?t={token}"
            one_click = f"{settings.public_api_url.rstrip('/')}/api/v1/public/unsubscribe?t={token}"
            subject, body_html, text = channels.render_greeting_email(
                sender=sender, greeting=greeting.body,
                occasion_label=occasion_label(greeting.occasion, greeting.custom_occasion), unsubscribe_url=unsub_page)
            result = await adapter.send(EmailMessage(
                to=address, subject=subject, html=body_html, text=text, idempotency_key=str(delivery.id),
                headers={"List-Unsubscribe": f"<{one_click}>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"}))
        elif job.channel == "whatsapp":
            adapter = await channels.whatsapp_adapter(session)
            if adapter is None:
                raise SendError("channel_unavailable", "Automated WhatsApp isn't available yet.", False)
            result = await adapter.send(address, sender, greeting.body)
        else:
            raise SendError("channel_unavailable", "This channel can't deliver greetings.", False)
    except SendError as err:
        attempt.provider, attempt.error_code, attempt.error_message = None, err.code, err.message[:500]
        attempt.finished_at = utcnow()
        if err.retryable and delivery.attempts < MAX_ATTEMPTS:
            attempt.outcome = "retry"
            delivery.status, delivery.error_code, delivery.error_message = "queued", err.code, err.message[:500]
            delivery.next_attempt_at = now + timedelta(seconds=RETRY_DELAYS[delivery.attempts - 1])
            return
        attempt.outcome = "failed"
        return await _fail_permanently(session, job, delivery, err.code, err.message, now)

    attempt.outcome, attempt.provider, attempt.finished_at = "submitted", result.provider, utcnow()
    delivery.status, delivery.provider, delivery.provider_message_id = "submitted", result.provider, result.message_id
    delivery.simulated, delivery.submitted_at = result.simulated, now
    delivery.error_code = delivery.error_message = delivery.next_attempt_at = None


def _finish_one_time(job: ScheduledJob, delivery: Delivery) -> None:
    if job.next_run_at is None and job.status not in ("cancelled",):
        job.status = describe_status_after_run(delivery.status)


async def process_job(session: AsyncSession, job_id: uuid.UUID, now: datetime, worker: str) -> str:
    job = await session.scalar(select(ScheduledJob).where(ScheduledJob.id == job_id)
                               .execution_options(populate_existing=True))
    if job is None or job.locked_by != worker or job.next_run_at is None:
        return "skipped"
    occurrence_at = aware(job.next_run_at)
    is_delivery = job.kind == "greeting_delivery"
    delivery = Delivery(job_id=job.id, owner_id=job.owner_id, occurrence_at=occurrence_at,
                        occurrence_date=job.next_occurrence_date, channel=job.channel if is_delivery else "in_app",
                        status="processing")
    session.add(delivery)
    try:
        await session.flush()
    except IntegrityError:  # this occurrence already ran (duplicate claim): just move on
        await session.rollback()
        job = await session.get(ScheduledJob, job_id)
        outcome = "duplicate"
        delivery = None
    else:
        outcome = "ran"
        grace = GRACE_DELIVERY if is_delivery else GRACE_REMINDER
        if job.status == "approval_required" or needs_approval(job):
            delivery.status, delivery.error_code = "expired", "not_approved"
            delivery.error_message = "Not sent: it wasn't approved before its time."
            name = await _contact_name(session, job.contact_id)
            await notify(session, job.owner_id, "delivery_update",
                         f"Your greeting{f' to {name}' if name else ''} wasn't sent",
                         "It needed your approval before its scheduled time.", f"/app/flow?job={job.id}",
                         job.id, delivery.id)
        elif now - occurrence_at > grace:
            delivery.status, delivery.error_code = "expired", "missed"
            delivery.error_message = "Skipped: LLUVIA's scheduler couldn't run it on time."
            if is_delivery:
                await notify(session, job.owner_id, "delivery_update", "A scheduled greeting was skipped",
                             "LLUVIA couldn't send it on time, so it wasn't sent late. You can schedule it again.",
                             f"/app/flow?job={job.id}", job.id, delivery.id)
        elif is_delivery:
            await attempt_delivery(session, job, delivery, now)
        else:
            await _reminder(session, job, delivery, now)

    if job is not None:
        if job.requires_approval:
            job.approved_at = None  # the next occurrence needs its own approval
        job.last_run_at = now
        nxt, occ = compute_next_run(job, max(occurrence_at, now - (GRACE_DELIVERY if is_delivery else GRACE_REMINDER)))
        job.next_run_at, job.next_occurrence_date = nxt, occ
        job.locked_until = job.locked_by = None
        job.updated_at = now
        if job.status != "cancelled":
            if nxt is None:
                if delivery is not None:
                    job.status = describe_status_after_run(delivery.status)
            else:
                job.status = "approval_required" if needs_approval(job) else "scheduled"
        job.version += 1
        if delivery is not None and delivery.status in ("failed", "expired"):
            job.last_error = delivery.error_message
    await session.commit()
    return outcome


async def retry_due(session: AsyncSession, now: datetime, limit: int = 50) -> int:
    # Recover deliveries a crashed worker left in "processing". Email is re-sent safely (the provider
    # de-duplicates on the delivery id); WhatsApp has no such guarantee, so it's marked failed instead.
    stalled = (await session.scalars(select(Delivery).where(
        Delivery.status == "processing", Delivery.updated_at < now - 2 * LEASE).limit(limit))).all()
    for d in stalled:
        if d.channel == "email":
            d.status, d.next_attempt_at, d.updated_at = "queued", now, now
        else:
            job = await session.get(ScheduledJob, d.job_id)
            await _fail_permanently(session, job, d, "interrupted",
                                    "Sending was interrupted; it may not have arrived. Check with them or send again.",
                                    now)
            d.updated_at = now
            _finish_one_time(job, d)
    await session.commit()

    due = (await session.scalars(select(Delivery.id).where(
        Delivery.status == "queued", Delivery.next_attempt_at <= now).order_by(Delivery.next_attempt_at)
        .limit(limit))).all()
    done = 0
    for delivery_id in due:
        claimed = await session.execute(update(Delivery).where(
            Delivery.id == delivery_id, Delivery.status == "queued", Delivery.next_attempt_at <= now)
            .values(status="processing", updated_at=now))
        await session.commit()
        if claimed.rowcount != 1:
            continue
        delivery = await session.get(Delivery, delivery_id)
        job = await session.get(ScheduledJob, delivery.job_id)
        await attempt_delivery(session, job, delivery, now)
        _finish_one_time(job, delivery)
        await session.commit()
        done += 1
    return done


async def send_approval_requests(session: AsyncSession, now: datetime) -> int:
    jobs = (await session.scalars(select(ScheduledJob).where(
        ScheduledJob.status == "approval_required", ScheduledJob.next_run_at.is_not(None),
        ScheduledJob.next_run_at <= now + APPROVAL_NOTICE))).all()
    sent = 0
    for job in jobs:
        since = job.last_run_at or job.created_at
        exists = await session.scalar(select(Notification.id).where(
            Notification.job_id == job.id, Notification.kind == "approval_request", Notification.created_at > since))
        if exists:
            continue
        name = await _contact_name(session, job.contact_id)
        await notify(session, job.owner_id, "approval_request",
                     f"Approve your greeting{f' to {name}' if name else ''}",
                     "It's scheduled soon and won't be sent until you approve it.", f"/app/flow?job={job.id}", job.id)
        sent += 1
    await session.commit()
    return sent


async def run_dispatch(session: AsyncSession, now: datetime | None = None, worker: str | None = None) -> dict:
    now = now or utcnow()
    worker = worker or f"w-{uuid.uuid4().hex[:8]}"
    results = {"ran": 0, "duplicate": 0, "skipped": 0}
    for job_id in await claim_due(session, now, worker):
        try:
            results[await process_job(session, job_id, now, worker)] += 1
        except Exception:  # one bad job must not stop the rest; its lease expires and it is retried
            await session.rollback()
            log.exception("flow job %s failed", job_id)
    results["retried"] = await retry_due(session, now)
    results["approval_requests"] = await send_approval_requests(session, now)
    return results


async def apply_provider_status(session: AsyncSession, provider: str, message_id: str, status: str,
                                error: str | None, now: datetime) -> bool:
    """Webhook result for a submitted message. Returns False if the message isn't ours."""
    delivery = await session.scalar(select(Delivery).where(
        Delivery.provider == provider, Delivery.provider_message_id == message_id))
    if delivery is None:
        return False
    job = await session.get(ScheduledJob, delivery.job_id)
    if status == "delivered" and delivery.status in ("submitted", "processing"):
        delivery.status, delivery.delivered_at = "delivered", now
    elif status == "failed" and delivery.status in ("submitted", "processing", "delivered"):
        await _fail_permanently(session, job, delivery, "provider_failed", error or "The provider couldn't deliver it.", now)
    delivery.updated_at = now
    if job is not None:
        _finish_one_time(job, delivery)
    return True
