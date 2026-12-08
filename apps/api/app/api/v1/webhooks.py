"""Provider webhooks (spec §25 "webhook deduplication", §26): delivery receipts, bounces, opt-outs and
WhatsApp consent confirmations. Signatures are verified before anything is read; each event is processed
once (webhook_events). Payloads aren't stored."""

import hashlib
import hmac
import json
import re
import time

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from fastapi.responses import PlainTextResponse
from datetime import UTC

from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import ChannelOptOut, RecipientConsent, ScheduledJob, WebhookEvent, utcnow
from app.services import channels
from app.services.flow import apply_provider_status, run_dispatch

router = APIRouter(tags=["webhooks"])


async def _first_time(session: AsyncSession, provider: str, event_id: str, event_type: str) -> bool:
    session.add(WebhookEvent(provider=provider, event_id=event_id[:200], event_type=event_type[:60]))
    try:
        await session.flush()
        return True
    except IntegrityError:
        await session.rollback()
        return False


@router.post("/webhooks/resend", include_in_schema=False)
async def resend_webhook(request: Request, session: AsyncSession = Depends(get_session),
                         settings: Settings = Depends(get_settings),
                         svix_id: str = Header(default=""), svix_timestamp: str = Header(default=""),
                         svix_signature: str = Header(default="")):
    if not settings.resend_webhook_secret:
        raise ApiError(404, "not_found", "Not found.")
    body = await request.body()
    if not channels.verify_svix(settings.resend_webhook_secret, svix_id, svix_timestamp, body, svix_signature,
                                time.time()):
        raise ApiError(401, "bad_signature", "Signature check failed.")
    event = json.loads(body)
    kind = event.get("type", "")
    if not await _first_time(session, "resend", svix_id, kind):
        return Response(status_code=204)
    data = event.get("data") or {}
    message_id = data.get("email_id") or ""
    now = utcnow()
    if kind == "email.delivered":
        await apply_provider_status(session, "resend", message_id, "delivered", None, now)
    elif kind in ("email.bounced", "email.complained"):
        await apply_provider_status(session, "resend", message_id, "failed",
                                    "The email bounced." if kind == "email.bounced" else "The recipient marked it as spam.",
                                    now)
        for to in data.get("to") or []:
            await channels.opt_out(session, "email", to,
                                   "provider_bounce" if kind == "email.bounced" else "provider_complaint")
    await session.commit()
    return Response(status_code=204)


@router.get("/webhooks/whatsapp", include_in_schema=False)
async def whatsapp_verify(hub_mode: str = Query(default="", alias="hub.mode"),
                          hub_token: str = Query(default="", alias="hub.verify_token"),
                          hub_challenge: str = Query(default="", alias="hub.challenge"),
                          settings: Settings = Depends(get_settings)):
    if (settings.whatsapp_verify_token and hub_mode == "subscribe"
            and hmac.compare_digest(hub_token, settings.whatsapp_verify_token)):
        return PlainTextResponse(hub_challenge)
    raise ApiError(403, "forbidden", "Verification failed.")


_STOP = re.compile(r"^\s*(stop|unsubscribe|stop all)\s*$", re.I)
_JOIN = re.compile(r"^\s*join\s+([0-9a-f]{8})\s*$", re.I)


@router.post("/webhooks/whatsapp", include_in_schema=False)
async def whatsapp_webhook(request: Request, session: AsyncSession = Depends(get_session),
                           settings: Settings = Depends(get_settings),
                           x_hub_signature_256: str = Header(default="")):
    if not settings.whatsapp_app_secret:
        raise ApiError(404, "not_found", "Not found.")
    body = await request.body()
    if not channels.verify_meta(settings.whatsapp_app_secret, body, x_hub_signature_256):
        raise ApiError(401, "bad_signature", "Signature check failed.")
    payload = json.loads(body)
    now = utcnow()
    for entry in payload.get("entry") or []:
        for change in entry.get("changes") or []:
            value = change.get("value") or {}
            for st in value.get("statuses") or []:
                msg_id, status = st.get("id", ""), st.get("status", "")
                if not await _first_time(session, "meta-whatsapp", f"{msg_id}:{status}", f"status.{status}"):
                    continue
                if status in ("delivered", "read"):
                    await apply_provider_status(session, "meta-whatsapp", msg_id, "delivered", None, now)
                elif status == "failed":
                    await apply_provider_status(session, "meta-whatsapp", msg_id, "failed",
                                                "WhatsApp couldn't deliver it.", now)
            for msg in value.get("messages") or []:
                if not await _first_time(session, "meta-whatsapp", msg.get("id", ""), "message"):
                    continue
                phone = "+" + re.sub(r"\D", "", msg.get("from", ""))
                text = ((msg.get("text") or {}).get("body") or "")
                if _STOP.match(text):
                    await channels.opt_out(session, "whatsapp", phone, "inbound_stop")
                    await session.execute(update(RecipientConsent).where(RecipientConsent.address == phone)
                                          .values(status="revoked", responded_at=now, updated_at=now))
                    await session.execute(update(ScheduledJob).where(
                        ScheduledJob.channel == "whatsapp", ScheduledJob.recipient_address == phone,
                        ScheduledJob.status.in_(("scheduled", "approval_required", "queued")))
                        .values(status="cancelled", next_run_at=None, cancelled_at=now))
                elif m := _JOIN.match(text):
                    # Consent is only granted when the code arrives from the very number it was requested for.
                    consents = (await session.scalars(select(RecipientConsent).where(
                        RecipientConsent.address == phone, RecipientConsent.status.in_(("pending", "declined", "revoked")),
                    ))).all()
                    for c in consents:
                        expires = c.expires_at if c.expires_at.tzinfo else c.expires_at.replace(tzinfo=UTC)
                        if c.token_hash[:8] == m.group(1).lower() and expires >= now:
                            c.status, c.responded_at, c.updated_at = "granted", now, now
                            # Sending JOIN from their own number opts them back in after an earlier STOP.
                            await session.execute(delete(ChannelOptOut).where(
                                ChannelOptOut.channel == "whatsapp",
                                ChannelOptOut.address_hash == channels.address_hash("whatsapp", phone)))
    await session.commit()
    return Response(status_code=204)


@router.post("/internal/flow/tick", include_in_schema=False)
async def flow_tick(session: AsyncSession = Depends(get_session), settings: Settings = Depends(get_settings),
                    authorization: str = Header(default="")):
    """Cloud Scheduler entry point: runs one dispatch pass. Disabled unless FLOW_TICK_SECRET is set."""
    if not settings.flow_tick_secret:
        raise ApiError(404, "not_found", "Not found.")
    expected = f"Bearer {settings.flow_tick_secret}"
    if not hmac.compare_digest(hashlib.sha256(authorization.encode()).digest(),
                               hashlib.sha256(expected.encode()).digest()):
        raise ApiError(401, "unauthenticated", "Not allowed.")
    return await run_dispatch(session)
