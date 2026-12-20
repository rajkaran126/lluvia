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


# ---------------------------------------------------------------------------
# Billing (Phase 7). Each provider's signature/authentication is checked before anything changes, and events
# are de-duplicated by ID so a replay can't charge, extend or end a subscription twice.
# ---------------------------------------------------------------------------
@router.post("/webhooks/razorpay", include_in_schema=False)
async def razorpay_webhook(request: Request, session: AsyncSession = Depends(get_session),
                           signature: str | None = Header(default=None, alias="X-Razorpay-Signature"),
                           event_id: str | None = Header(default=None, alias="X-Razorpay-Event-Id")):
    from app.services import billing
    body = await request.body()
    if not billing.razorpay_webhook_ok(body, signature):
        raise ApiError(401, "invalid_signature", "Invalid signature.")
    payload = json.loads(body)
    event = payload.get("event", "")
    if event_id and not await _first_time(session, "razorpay", event_id, event):
        return {"ok": True, "duplicate": True}
    sub_entity = ((payload.get("payload") or {}).get("subscription") or {}).get("entity")
    pay_entity = ((payload.get("payload") or {}).get("payment") or {}).get("entity")
    if sub_entity:
        sub = await billing.find_by_ref(session, "razorpay", sub_entity["id"])
        owner = sub.user_id if sub else None
        if owner is None:  # first activation: find the checkout that created it
            from app.models import BillingCheckout
            co = await session.scalar(select(BillingCheckout).where(
                BillingCheckout.provider == "razorpay", BillingCheckout.provider_ref == sub_entity["id"]))
            owner = co.user_id if co else None
            if co is not None and sub_entity.get("status") == "active":
                co.status, co.completed_at = "completed", utcnow()
        if owner is not None:
            sub = await billing.apply_razorpay_subscription(session, owner, sub_entity)
            if pay_entity and sub is not None and event in ("subscription.charged", "subscription.activated"):
                await billing.record_payment(
                    session, user_id=owner, sub=sub, provider="razorpay", payment_id=pay_entity["id"],
                    amount_paise=int(pay_entity.get("amount", 0)), currency=pay_entity.get("currency", "INR"),
                    status="captured", method=pay_entity.get("method"),
                    description=f"LLUVIA Plus ({sub.billing_interval}ly)", period_start=sub.current_period_start,
                    period_end=sub.current_period_end)
    elif event == "payment.failed" and pay_entity:
        from app.models import BillingCheckout
        ref = (pay_entity.get("notes") or {}).get("subscription_id") or pay_entity.get("subscription_id")
        sub = await billing.find_by_ref(session, "razorpay", ref) if ref else None
        if sub is not None:
            await billing.record_payment(session, user_id=sub.user_id, sub=sub, provider="razorpay",
                                         payment_id=pay_entity["id"], amount_paise=int(pay_entity.get("amount", 0)),
                                         status="failed", description="LLUVIA Plus",
                                         failure_reason=pay_entity.get("error_description"))
    await session.commit()
    return {"ok": True}


@router.post("/webhooks/google-play", include_in_schema=False)
async def google_play_webhook(request: Request, token: str = Query(default="", max_length=200),
                              session: AsyncSession = Depends(get_session)):
    """Real-time developer notifications via a Pub/Sub push subscription whose URL carries GOOGLE_PLAY_RTDN_TOKEN.
    The notification only says *which* purchase changed; its state is always re-read from Google."""
    from app.services import billing
    s = get_settings()
    if not s.google_play_rtdn_token or not hmac.compare_digest(token, s.google_play_rtdn_token):
        raise ApiError(401, "unauthorized", "Unauthorized.")
    envelope = await request.json()
    message = envelope.get("message") or {}
    if not await _first_time(session, "google_play", str(message.get("messageId", "")), "rtdn"):
        return {"ok": True, "duplicate": True}
    import base64 as _b64
    data = json.loads(_b64.b64decode(message.get("data", "")) or b"{}")
    note = data.get("subscriptionNotification")
    if note and data.get("packageName") == s.google_play_package_name and billing.google_play_ready(s):
        purchase_token = note.get("purchaseToken", "")
        try:
            state = await billing.play_fetch(purchase_token, s)
        except billing.ProviderError:
            await session.rollback()
            raise ApiError(503, "retry", "Try again.")  # Pub/Sub retries the push
        await billing.apply_play(session, None, purchase_token, state)
    await session.commit()
    return {"ok": True}


@router.post("/webhooks/app-store", include_in_schema=False)
async def app_store_webhook(request: Request, session: AsyncSession = Depends(get_session)):
    """App Store Server Notifications V2: the signed payload (and the transaction inside it) are verified against
    Apple Root CA - G3 before anything changes."""
    from app.services import billing
    if not billing.app_store_ready():
        raise ApiError(503, "store_unavailable", "Not configured.")
    body = await request.json()
    payload = billing.verify_apple_jws(body.get("signedPayload", ""))
    if not await _first_time(session, "app_store", str(payload.get("notificationUUID", "")),
                             str(payload.get("notificationType", ""))[:60]):
        return {"ok": True, "duplicate": True}
    data = payload.get("data") or {}
    tx = billing.verify_apple_jws(data["signedTransactionInfo"]) if data.get("signedTransactionInfo") else None
    renewal = billing.verify_apple_jws(data["signedRenewalInfo"]) if data.get("signedRenewalInfo") else None
    if tx:
        kind, subtype = payload.get("notificationType"), payload.get("subtype")
        sub = await billing.find_by_ref(session, "app_store", str(tx.get("originalTransactionId")))
        if sub is not None and kind == "DID_FAIL_TO_RENEW":
            grace = renewal.get("gracePeriodExpiresDate") if renewal else None
            await billing.enter_grace(session, sub, f"app store {subtype or 'billing retry'}",
                                      billing._ts(int(grace) // 1000) if grace else None)  # noqa: SLF001
        elif sub is not None or kind in ("SUBSCRIBED", "DID_RENEW"):
            sub = await billing.apply_apple_transaction(session, sub.user_id if sub else None, tx, renewal)
            if sub is not None and kind in ("SUBSCRIBED", "DID_RENEW") and tx.get("transactionId"):
                plus = await billing._plan(session, "plus")  # noqa: SLF001
                await billing.record_payment(
                    session, user_id=sub.user_id, sub=sub, provider="app_store", payment_id=str(tx["transactionId"]),
                    amount_paise=int(tx["price"]) // 10 if tx.get("price") else billing.price_for(plus, sub.billing_interval),
                    currency=str(tx.get("currency", "INR"))[:3], status="captured", description="LLUVIA Plus (App Store)",
                    period_start=sub.current_period_start, period_end=sub.current_period_end)
            if sub is not None and kind == "REFUND" and tx.get("transactionId"):
                from app.models import Payment
                p = await session.scalar(select(Payment).where(Payment.provider == "app_store",
                                                               Payment.provider_payment_id == str(tx["transactionId"])))
                if p is not None:
                    p.status = "refunded"
    await session.commit()
    return {"ok": True}
