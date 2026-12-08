"""LLUVIA Flow API (spec §25): reminders, scheduled greetings, delivery history, recipient consent."""

import hashlib
import secrets
import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, Header, Query, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile, local_today
from app.core.config import get_settings
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import (
    Card, Contact, Delivery, Greeting, Profile, RecipientConsent, ScheduledJob, utcnow,
)
from app.schemas.wishes import (
    AIUsage, ChannelInfo, ChannelsOut, ConsentCreate, ConsentLinkOut, ConsentOut, DeliveryOut, JobCreate, JobDetail,
    JobOut, JobUpdate,
)
from app.services import channels, idempotency
from app.services.circle import conflict
from app.services.flow import ACTIVE_STATUSES, MAX_ACTIVE_JOBS, aware, compute_next_run, refresh_schedule
from app.services.phones import default_region, normalise_email, normalise_phone
from app.services.usage import has_feature, meter_usage

router = APIRouter(prefix="/flow", tags=["flow"])
CONSENT_DAYS = 30


async def _names(session: AsyncSession, ids: set) -> dict:
    ids = {i for i in ids if i}
    if not ids:
        return {}
    return dict((await session.execute(select(Contact.id, Contact.display_name).where(Contact.id.in_(ids)))).all())


async def _jobs_out(session: AsyncSession, jobs: list[ScheduledJob]) -> list[JobOut]:
    names = await _names(session, {j.contact_id for j in jobs})
    out = []
    for j in jobs:
        item = JobOut.model_validate(j)
        item.contact_name = names.get(j.contact_id)
        item.editable = j.kind != "occasion_reminder" and j.status not in ("processing",)
        out.append(item)
    return out


async def _owned_job(session: AsyncSession, owner_id: uuid.UUID, job_id: uuid.UUID, lock: bool = False) -> ScheduledJob:
    stmt = select(ScheduledJob).where(ScheduledJob.id == job_id)
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    job = await session.scalar(stmt)
    if job is None or job.owner_id != owner_id:
        raise ApiError(404, "not_found", "Schedule not found.")
    return job


async def channel_info(session: AsyncSession, profile: Profile) -> ChannelsOut:
    settings = get_settings()
    email = channels.email_adapter(settings)
    wa = await channels.whatsapp_adapter(session, settings)
    used, limit = await meter_usage(session, profile.id, "deliveries", local_today(profile))
    return ChannelsOut(
        email=ChannelInfo(available=email is not None, simulated=bool(email and email.simulated),
                          reason=None if email else "Email sending isn't set up on this server yet."),
        whatsapp=ChannelInfo(available=wa is not None, simulated=bool(wa and wa.simulated),
                             reason=None if wa else "Automated WhatsApp needs LLUVIA's verified WhatsApp Business "
                                                    "sender, which isn't set up yet. You can still share on WhatsApp "
                                                    "yourself."),
        push=ChannelInfo(available=settings.push_enabled,
                         reason=None if settings.push_enabled else "Push notifications aren't switched on for this "
                                                                     "server yet; reminders appear in Notifications."),
        automated_delivery_on_plan=await has_feature(session, profile.id, "automated_delivery"),
        recurring_on_plan=await has_feature(session, profile.id, "recurring_scheduling"),
        deliveries_this_month=AIUsage(used=used, limit=limit),
    )


@router.get("/channels", response_model=ChannelsOut)
async def get_channels(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    return await channel_info(session, profile)


@router.get("/jobs", response_model=list[JobOut])
async def list_jobs(kind: str | None = Query(default=None, max_length=30),
                    active: bool | None = None,
                    limit: int = Query(default=200, ge=1, le=500),
                    profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    stmt = select(ScheduledJob).where(ScheduledJob.owner_id == profile.id)
    if kind:
        stmt = stmt.where(ScheduledJob.kind == kind)
    if active is True:
        stmt = stmt.where(ScheduledJob.status.in_(ACTIVE_STATUSES))
    elif active is False:
        stmt = stmt.where(ScheduledJob.status.not_in(ACTIVE_STATUSES))
    jobs = (await session.scalars(stmt.order_by(ScheduledJob.next_run_at.is_(None), ScheduledJob.next_run_at,
                                                ScheduledJob.updated_at.desc()).limit(limit))).all()
    return await _jobs_out(session, list(jobs))


async def _validate_delivery(session: AsyncSession, profile: Profile, body, job_channel: str, address: str | None,
                             greeting_id, contact_id) -> str:
    """Checks for a scheduled greeting delivery. Returns the normalised recipient address."""
    if not await has_feature(session, profile.id, "automated_delivery"):
        raise ApiError(403, "plan_required", "Scheduled sending by email or WhatsApp is part of LLUVIA Plus. "
                                             "You can schedule a reminder to send it yourself instead.")
    if not (profile.display_name or "").strip():
        raise ApiError(409, "sender_name_missing", "Add your name in Settings so people know who it's from.")
    info = await channel_info(session, profile)
    if job_channel == "email" and not info.email.available:
        raise ApiError(409, "channel_unavailable", info.email.reason)
    if job_channel == "whatsapp" and not info.whatsapp.available:
        raise ApiError(409, "channel_unavailable", info.whatsapp.reason)
    if job_channel not in ("email", "whatsapp"):
        raise ApiError(422, "validation_failed", "Choose email or WhatsApp.")
    greeting = await session.get(Greeting, greeting_id) if greeting_id else None
    if greeting is None or greeting.owner_id != profile.id or greeting.deleted_at is not None:
        raise ApiError(404, "not_found", "Choose the greeting to send.")
    if not greeting.body.strip():
        raise ApiError(422, "validation_failed", "The greeting is empty.")
    if not address:
        raise ApiError(422, "validation_failed", "Add who it's going to.")
    if job_channel == "email":
        normalised_email = normalise_email(address)
        if not normalised_email:
            raise ApiError(422, "validation_failed", "That email address doesn't look right.")
        address = normalised_email
    else:
        normalised = normalise_phone(address, default_region(profile.country_code, profile.timezone))
        if not normalised:
            raise ApiError(422, "validation_failed", "Use a full mobile number with country code.")
        address = normalised
        consent = await session.scalar(select(RecipientConsent).where(
            RecipientConsent.owner_id == profile.id, RecipientConsent.channel == "whatsapp",
            RecipientConsent.address == address))
        if consent is None or consent.status != "granted":
            raise ApiError(409, "consent_required", "They need to agree to WhatsApp messages from LLUVIA first. "
                                                    "Send them a consent link from this screen.")
        if len(channels.whatsapp_param(greeting.body)) > channels.MAX_WHATSAPP_TEXT:
            raise ApiError(422, "too_long", f"WhatsApp greetings can be up to {channels.MAX_WHATSAPP_TEXT} characters.")
    if await channels.is_opted_out(session, job_channel, address):
        raise ApiError(409, "recipient_opted_out", "This person has asked not to receive messages through LLUVIA.")
    if contact_id:
        c = await session.get(Contact, contact_id)
        if c is None or c.owner_id != profile.id or c.deleted_at is not None:
            raise ApiError(404, "not_found", "That person isn't in your Circle.")
    return address


@router.post("/jobs", response_model=JobOut, status_code=201)
async def create_job(body: JobCreate, profile: Profile = Depends(current_profile),
                     session: AsyncSession = Depends(get_session),
                     idempotency_key: str | None = Header(default=None)):
    key = idempotency.check_key(idempotency_key)
    if (cached := await idempotency.replay(session, profile.id, key, "flow.jobs.create")) is not None:
        return cached
    now = utcnow()
    active = await session.scalar(select(func.count()).select_from(ScheduledJob).where(
        ScheduledJob.owner_id == profile.id, ScheduledJob.status.in_(ACTIVE_STATUSES))) or 0
    if active >= MAX_ACTIVE_JOBS:
        raise ApiError(409, "schedule_limit_reached", f"You can have up to {MAX_ACTIVE_JOBS} active schedules.")
    if body.end_date and body.end_date < body.start_date:
        raise ApiError(422, "validation_failed", "The end date is before the start date.")
    if body.recurrence != "none" and body.kind in ("custom_reminder", "greeting_reminder", "greeting_delivery") \
            and not await has_feature(session, profile.id, "recurring_scheduling"):
        raise ApiError(403, "plan_required", "Repeating schedules are part of LLUVIA Plus. Diary and occasion "
                                             "reminders repeat on every plan.")
    if body.kind == "journal_reminder" and body.recurrence == "none":
        raise ApiError(422, "validation_failed", "Choose daily, weekly or monthly.")

    title = (body.title or "").strip()
    address = None
    channel = "in_app"
    contact_id = body.contact_id
    if body.kind in ("greeting_reminder", "greeting_delivery"):
        g = await session.get(Greeting, body.greeting_id) if body.greeting_id else None
        if g is None or g.owner_id != profile.id or g.deleted_at is not None:
            raise ApiError(404, "not_found", "Choose the greeting.")
        contact_id = contact_id or g.contact_id
        names = await _names(session, {contact_id})
        who = (names.get(contact_id) or g.recipient_name or "").replace("(Demo)", "").strip()
        title = title or (f"Greeting for {who}" if who else "Greeting")
    if body.kind == "greeting_delivery":
        channel = body.channel
        address = await _validate_delivery(session, profile, body, channel, body.recipient_address, body.greeting_id,
                                           contact_id)
    if body.card_id:
        card = await session.get(Card, body.card_id)
        if card is None or card.owner_id != profile.id or card.deleted_at is not None:
            raise ApiError(404, "not_found", "Card not found.")
    if body.kind == "journal_reminder":
        title = title or "Diary reminder"
    if not title:
        raise ApiError(422, "validation_failed", "Give the reminder a name.")

    requires_approval = body.requires_approval
    if requires_approval is None:  # repeating external sends ask each time by default
        requires_approval = body.kind == "greeting_delivery" and body.recurrence != "none"
    job = ScheduledJob(
        owner_id=profile.id, kind=body.kind, title=title[:120], note=(body.note or "").strip() or None,
        channel=channel, greeting_id=body.greeting_id, card_id=body.card_id, contact_id=contact_id,
        recipient_address=address,
        # Reminders to yourself follow your timezone; a greeting follows the zone chosen for it.
        timezone=body.timezone or profile.timezone, local_time=body.local_time, start_date=body.start_date,
        end_date=body.end_date, recurrence=body.recurrence, weekdays=sorted(set(body.weekdays)),
        feb29_policy=body.feb29_policy, requires_approval=bool(requires_approval),
        approved_at=None, status="scheduled", created_at=now, updated_at=now)
    nxt, occ = compute_next_run(job, now)
    if nxt is None:
        raise ApiError(422, "validation_failed", "That time has already passed. Choose a time in the future.")
    job.next_run_at, job.next_occurrence_date = nxt, occ
    job.status = "approval_required" if job.requires_approval else "scheduled"
    session.add(job)
    await session.flush()
    out = (await _jobs_out(session, [job]))[0]
    idempotency.remember(session, profile.id, key, "flow.jobs.create", 201, out.model_dump(mode="json"))
    await session.commit()
    return out


@router.get("/jobs/{job_id}", response_model=JobDetail)
async def get_job(job_id: uuid.UUID, profile: Profile = Depends(current_profile),
                  session: AsyncSession = Depends(get_session)):
    job = await _owned_job(session, profile.id, job_id)
    deliveries = (await session.scalars(select(Delivery).where(Delivery.job_id == job.id)
                                        .order_by(Delivery.occurrence_at.desc()).limit(50))).all()
    base = (await _jobs_out(session, [job]))[0]
    return JobDetail(**base.model_dump(), deliveries=[DeliveryOut.model_validate(d) for d in deliveries])


@router.patch("/jobs/{job_id}", response_model=JobOut)
async def update_job(job_id: uuid.UUID, body: JobUpdate, profile: Profile = Depends(current_profile),
                     session: AsyncSession = Depends(get_session)):
    job = await _owned_job(session, profile.id, job_id, lock=True)
    if body.version != job.version:
        raise conflict("schedule", (await _jobs_out(session, [job]))[0].model_dump(mode="json"))
    if job.kind == "occasion_reminder":
        raise ApiError(409, "managed_by_occasion", "Change this reminder from the occasion in My Circle.")
    if job.status == "processing" or (job.locked_until and aware(job.locked_until) > utcnow()):
        raise ApiError(409, "job_running", "This is being sent right now. Try again in a minute.")
    if job.status not in ("scheduled", "approval_required", "draft"):
        raise ApiError(409, "job_finished", "This schedule has finished or was cancelled. Create a new one.")
    changes = {k: getattr(body, k) for k in body.model_fields_set if k != "version"}
    if changes.get("recurrence") not in (None, "none") and job.kind != "journal_reminder" \
            and not await has_feature(session, profile.id, "recurring_scheduling"):
        raise ApiError(403, "plan_required", "Repeating schedules are part of LLUVIA Plus.")
    if job.kind == "journal_reminder" and changes.get("recurrence") == "none":
        raise ApiError(422, "validation_failed", "Choose daily, weekly or monthly.")
    if "recipient_address" in changes:
        if job.kind != "greeting_delivery":
            raise ApiError(422, "validation_failed", "Only scheduled greetings have a recipient.")
        changes["recipient_address"] = await _validate_delivery(
            session, profile, body, job.channel, changes["recipient_address"], job.greeting_id, job.contact_id)
    for k in ("title", "timezone", "local_time", "start_date", "recurrence"):
        if k in changes and changes[k] is None:
            raise ApiError(422, "validation_failed", f"{k.replace('_', ' ')} can't be empty.")
    if "weekdays" in changes:
        changes["weekdays"] = sorted(set(changes["weekdays"] or []))
    if "note" in changes:
        changes["note"] = (changes["note"] or "").strip() or None
    schedule_changed = bool({"timezone", "local_time", "start_date", "end_date", "recurrence", "weekdays"} & set(changes))
    for k, v in changes.items():
        setattr(job, k, v)
    if job.end_date and job.end_date < job.start_date:
        raise ApiError(422, "validation_failed", "The end date is before the start date.")
    now = utcnow()
    if schedule_changed or "requires_approval" in changes:
        refresh_schedule(job, now)
        if job.next_run_at is None:
            raise ApiError(422, "validation_failed", "That time has already passed. Choose a time in the future.")
    job.version += 1
    job.updated_at = now
    await session.commit()
    return (await _jobs_out(session, [job]))[0]


@router.post("/jobs/{job_id}/approve", response_model=JobOut)
async def approve_job(job_id: uuid.UUID, profile: Profile = Depends(current_profile),
                      session: AsyncSession = Depends(get_session)):
    """Approve the next occurrence of a greeting that asks before sending. The text sent is the greeting as it is
    at send time."""
    job = await _owned_job(session, profile.id, job_id, lock=True)
    if job.status != "approval_required":
        raise ApiError(409, "not_awaiting_approval", "This schedule isn't waiting for approval.")
    now = utcnow()
    job.approved_at, job.status, job.updated_at = now, "scheduled", now
    job.version += 1
    await session.commit()
    return (await _jobs_out(session, [job]))[0]


@router.post("/jobs/{job_id}/cancel", response_model=JobOut)
async def cancel_job(job_id: uuid.UUID, profile: Profile = Depends(current_profile),
                     session: AsyncSession = Depends(get_session)):
    job = await _owned_job(session, profile.id, job_id, lock=True)
    if job.kind == "occasion_reminder":
        raise ApiError(409, "managed_by_occasion", "Turn this reminder off from the occasion in My Circle.")
    if job.status not in ACTIVE_STATUSES:
        raise ApiError(409, "job_finished", "This schedule has already finished.")
    now = utcnow()
    job.status, job.next_run_at, job.cancelled_at, job.updated_at = "cancelled", None, now, now
    job.version += 1
    # Pending retries stop too. A message already handed to a provider can't be recalled.
    for d in (await session.scalars(select(Delivery).where(Delivery.job_id == job.id,
                                                           Delivery.status == "queued"))).all():
        d.status, d.next_attempt_at, d.updated_at = "cancelled", None, now
    await session.commit()
    return (await _jobs_out(session, [job]))[0]


@router.delete("/jobs/{job_id}", status_code=204)
async def delete_job(job_id: uuid.UUID, profile: Profile = Depends(current_profile),
                     session: AsyncSession = Depends(get_session)):
    job = await _owned_job(session, profile.id, job_id, lock=True)
    if job.kind == "occasion_reminder":
        raise ApiError(409, "managed_by_occasion", "Turn this reminder off from the occasion in My Circle.")
    if job.status in ACTIVE_STATUSES:
        raise ApiError(409, "job_active", "Cancel this schedule before deleting it.")
    await session.delete(job)
    await session.commit()
    return Response(status_code=204)


@router.get("/deliveries", response_model=list[DeliveryOut])
async def list_deliveries(limit: int = Query(default=50, ge=1, le=200), profile: Profile = Depends(current_profile),
                          session: AsyncSession = Depends(get_session)):
    rows = (await session.execute(select(Delivery, ScheduledJob.title).join(ScheduledJob, ScheduledJob.id == Delivery.job_id)
                                  .where(Delivery.owner_id == profile.id)
                                  .order_by(Delivery.created_at.desc()).limit(limit))).all()
    out = []
    for d, title in rows:
        item = DeliveryOut.model_validate(d)
        item.job_title = title
        out.append(item)
    return out


# ---------------------------------------------------------------------------
# WhatsApp consent: the recipient agrees on a LLUVIA page before any automated message
# ---------------------------------------------------------------------------
@router.get("/consents", response_model=list[ConsentOut])
async def list_consents(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    return (await session.scalars(select(RecipientConsent).where(RecipientConsent.owner_id == profile.id)
                                  .order_by(RecipientConsent.requested_at.desc()))).all()


@router.post("/consents", response_model=ConsentLinkOut, status_code=201)
async def request_consent(body: ConsentCreate, profile: Profile = Depends(current_profile),
                          session: AsyncSession = Depends(get_session)):
    """Creates a consent link for the person to forward themselves. LLUVIA never messages the recipient to ask.
    Requesting again replaces the link (the old one stops working)."""
    contact = await session.get(Contact, body.contact_id)
    if contact is None or contact.owner_id != profile.id or contact.deleted_at is not None:
        raise ApiError(404, "not_found", "That person isn't in your Circle.")
    phone = normalise_phone(body.phone, default_region(profile.country_code, profile.timezone))
    if not phone:
        raise ApiError(422, "validation_failed", "Use a full mobile number with country code.")
    if not (profile.display_name or "").strip():
        raise ApiError(409, "sender_name_missing", "Add your name in Settings so they know who's asking.")
    if await channels.is_opted_out(session, "whatsapp", phone):
        raise ApiError(409, "recipient_opted_out", "This number has asked not to receive messages through LLUVIA.")
    token = secrets.token_urlsafe(32)
    now = utcnow()
    consent = await session.scalar(select(RecipientConsent).where(
        RecipientConsent.owner_id == profile.id, RecipientConsent.channel == "whatsapp",
        RecipientConsent.address == phone))
    if consent is None:
        consent = RecipientConsent(owner_id=profile.id, contact_id=contact.id, channel="whatsapp", address=phone,
                                   token_hash="", expires_at=now)
        session.add(consent)
    elif consent.status == "granted":
        raise ApiError(409, "already_granted", "They've already agreed.")
    consent.contact_id = contact.id
    consent.token_hash = hashlib.sha256(token.encode()).hexdigest()
    consent.status, consent.requested_at, consent.responded_at = "pending", now, None
    consent.expires_at, consent.updated_at = now + timedelta(days=CONSENT_DAYS), now
    await session.commit()
    link = f"{get_settings().public_web_url.rstrip('/')}/consent/{token}"
    first = profile.display_name.split()[0]
    share = (f"Hi! I'd like to send you greetings on special days through LLUVIA. They'd come on WhatsApp from "
             f"LLUVIA's business number, not my own. If that's okay, tap here to agree (you can stop any time): {link}")
    return ConsentLinkOut(consent=ConsentOut.model_validate(consent), link=link, share_text=f"{share}\n— {first}")


@router.delete("/consents/{consent_id}", status_code=204)
async def withdraw_consent_request(consent_id: uuid.UUID, profile: Profile = Depends(current_profile),
                                   session: AsyncSession = Depends(get_session)):
    consent = await session.get(RecipientConsent, consent_id)
    if consent is None or consent.owner_id != profile.id:
        raise ApiError(404, "not_found", "Not found.")
    await session.delete(consent)
    await session.commit()
    return Response(status_code=204)
