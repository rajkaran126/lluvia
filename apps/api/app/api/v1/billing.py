"""Billing (spec §29): status and usage dashboard, Razorpay checkout on the web, store purchase verification for
the apps, cancellation, history and receipts. Webhooks live in webhooks.py."""

from __future__ import annotations

import secrets
import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile, local_today
from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.db import get_session
from app.models import BillingCheckout, MediaAsset, Memory, Payment, Profile, utcnow
from app.schemas.billing import (
    AppleVerifyIn, BillingStatusOut, CheckoutIn, CheckoutOptions, CheckoutOut, DevCompleteIn, DevEventIn, PaymentOut,
    PlayVerifyIn, RazorpayCheckout, RazorpayVerifyIn, ReceiptOut, SubscriptionInfo, UsageLine,
)
from app.services import billing as svc
from app.services.accounts import get_live_subscription
from app.services.circle import contact_usage
from app.services.journal import storage_limit_bytes, storage_used_bytes
from app.services.usage import meter_usage, plan_for

router = APIRouter(tags=["billing"])

MONTHLY = [("ai_greetings", "AI greetings"), ("ai_assist", "AI assistance (Muse, Journal AI, ideas)"),
           ("surprise_pages", "New surprise pages"), ("deliveries", "Automated sends"),
           ("voice_tts", "Text-to-speech voice greetings")]


def _managed_in(provider: str) -> str:
    return {"razorpay": "web", "dev": "web", "google_play": "google_play", "app_store": "app_store"}.get(provider, "none")


async def _status(session: AsyncSession, profile: Profile) -> BillingStatusOut:
    s = get_settings()
    owner = profile.id
    plan = await plan_for(session, owner)
    sub = await get_live_subscription(session, owner)
    today = local_today(profile)
    usage: list[UsageLine] = []
    for key, label in MONTHLY:
        used, limit = await meter_usage(session, owner, key, today)
        usage.append(UsageLine(key=key, label=label, used=used, limit=limit, period="month"))
    c_used, c_limit = await contact_usage(session, owner)
    usage.append(UsageLine(key="contacts", label="People in your Circle", used=c_used, limit=c_limit, period="total"))
    m_used = await session.scalar(select(func.count()).select_from(Memory).where(Memory.owner_id == owner)) or 0
    usage.append(UsageLine(key="memories", label="Memories", used=int(m_used), limit=int(plan.limits.get("memories", 100)),
                           period="total"))
    media = await session.scalar(select(func.count()).select_from(MediaAsset).where(
        MediaAsset.owner_id == owner, MediaAsset.kind.in_(("celebration_image", "audio", "video")), MediaAsset.deleted_at.is_(None))) or 0
    usage.append(UsageLine(key="celebration_media", label="Photos and recordings for celebrations", used=int(media),
                           limit=int(plan.limits.get("celebration_media", 30)), period="total"))
    cards = await session.scalar(select(func.count()).select_from(MediaAsset).where(
        MediaAsset.owner_id == owner, MediaAsset.kind == "card_image", MediaAsset.deleted_at.is_(None))) or 0
    usage.append(UsageLine(key="card_images", label="Card images", used=int(cards),
                           limit=int(plan.limits.get("card_images", 50)), period="total"))
    usage.append(UsageLine(key="journal_storage", label="Diary photos and voice notes", unit="bytes", period="total",
                           used=await storage_used_bytes(session, owner), limit=await storage_limit_bytes(session, owner)))
    over = [u.label for u in usage if u.period == "total" and u.used > u.limit]
    info = None
    if sub is not None and sub.provider != "none":
        info = SubscriptionInfo(id=sub.id, plan=sub.plan_code, status=sub.status, provider=sub.provider,
                                provider_label=svc.provider_label(sub.provider), interval=sub.billing_interval,
                                current_period_end=sub.current_period_end, cancel_at_period_end=sub.cancel_at_period_end,
                                grace_until=sub.grace_until, simulated=sub.simulated, managed_in=_managed_in(sub.provider))
    plus = await svc._plan(session, "plus")  # noqa: SLF001
    return BillingStatusOut(
        plan=plan.code, plan_name=plan.name, subscription=info,
        prices={"month": plus.monthly_price_paise, "year": plus.annual_price_paise or 0},
        checkout=CheckoutOptions(razorpay=svc.razorpay_ready(s), dev_simulation=svc.dev_checkout_ready(s),
                                 google_play=svc.google_play_ready(s), app_store=svc.app_store_ready(s)),
        usage=usage, over_limit=over, granted=plan.granted, grace_days=s.billing_grace_days,
        store_products={"google_play_month": s.google_play_product_monthly, "google_play_year": s.google_play_product_yearly,
                        "app_store_month": s.apple_product_monthly, "app_store_year": s.apple_product_yearly},
        account_token=svc.account_token(owner))


@router.get("/billing/status", response_model=BillingStatusOut)
async def billing_status(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    return await _status(session, profile)


async def _refuse_if_plus(session: AsyncSession, owner_id: uuid.UUID) -> None:
    live = await get_live_subscription(session, owner_id)
    if live is not None and live.plan_code == "plus" and live.provider in svc.PAID_PROVIDERS:
        raise ApiError(409, "already_subscribed",
                       f"You already have LLUVIA Plus through {svc.provider_label(live.provider)}.")


@router.post("/billing/checkout", response_model=CheckoutOut, status_code=201)
async def checkout(body: CheckoutIn, profile: Profile = Depends(current_profile),
                   session: AsyncSession = Depends(get_session)):
    """Start a web checkout. Nothing is granted here — only after the payment is verified."""
    s = get_settings()
    owner = profile.id
    await _refuse_if_plus(session, owner)
    plus = await svc._plan(session, "plus")  # noqa: SLF001
    amount = svc.price_for(plus, body.interval)
    if svc.razorpay_ready(s):
        try:
            rz = await svc.razorpay_create_subscription(owner, body.interval, s)
        except svc.ProviderError:
            raise ApiError(502, "payment_provider_error", "Razorpay couldn't start the checkout. Please try again.")
        co = BillingCheckout(user_id=owner, provider="razorpay", provider_ref=rz["id"], plan_code="plus",
                             billing_interval=body.interval)
        session.add(co)
        await session.commit()
        return CheckoutOut(checkout_id=co.id, provider="razorpay", simulated=False, amount_paise=amount,
                           interval=body.interval,
                           razorpay=RazorpayCheckout(key_id=s.razorpay_key_id, subscription_id=rz["id"], name="LLUVIA",
                                                     description=f"LLUVIA Plus — {'yearly' if body.interval == 'year' else 'monthly'}"))
    if svc.dev_checkout_ready(s):
        co = BillingCheckout(user_id=owner, provider="dev", provider_ref=f"dev_sub_{secrets.token_hex(8)}",
                             plan_code="plus", billing_interval=body.interval, simulated=True)
        session.add(co)
        await session.commit()
        return CheckoutOut(checkout_id=co.id, provider="dev", simulated=True, amount_paise=amount, interval=body.interval)
    raise ApiError(503, "payments_unavailable", "Payments aren't set up on this server yet.")


async def _own_checkout(session: AsyncSession, owner_id: uuid.UUID, checkout_id: uuid.UUID) -> BillingCheckout:
    co = await session.get(BillingCheckout, checkout_id)
    if co is None or co.user_id != owner_id:
        raise ApiError(404, "not_found", "That checkout doesn't exist.")
    return co


@router.post("/billing/razorpay/verify", response_model=BillingStatusOut)
async def razorpay_verify(body: RazorpayVerifyIn, profile: Profile = Depends(current_profile),
                          session: AsyncSession = Depends(get_session)):
    """The browser's success callback. Plus is granted only when the signature matches *and* Razorpay itself
    reports the subscription active."""
    s = get_settings()
    owner = profile.id
    co = await _own_checkout(session, owner, body.checkout_id)
    if co.provider != "razorpay" or co.provider_ref != body.razorpay_subscription_id:
        raise ApiError(422, "checkout_mismatch", "That payment doesn't belong to this checkout.")
    if not svc.razorpay_checkout_signature_ok(body.razorpay_payment_id, body.razorpay_subscription_id,
                                              body.razorpay_signature, s):
        raise ApiError(422, "invalid_signature", "The payment couldn't be verified.")
    try:
        entity = await svc.razorpay_fetch_subscription(co.provider_ref, s)
    except svc.ProviderError:
        raise ApiError(502, "payment_provider_error",
                       "We couldn't confirm the payment with Razorpay yet. If you were charged, Plus will switch on "
                       "as soon as Razorpay confirms it.")
    sub = await svc.apply_razorpay_subscription(session, owner, entity, co.billing_interval)
    if sub is None or sub.status != "active":
        raise ApiError(409, "payment_pending",
                       "Razorpay hasn't confirmed the payment yet. Plus switches on as soon as it does.")
    plus = await svc._plan(session, "plus")  # noqa: SLF001
    await svc.record_payment(session, user_id=owner, sub=sub, provider="razorpay", payment_id=body.razorpay_payment_id,
                             amount_paise=svc.price_for(plus, co.billing_interval), status="captured",
                             description=f"LLUVIA Plus ({co.billing_interval}ly)", period_start=sub.current_period_start,
                             period_end=sub.current_period_end)
    await svc.complete_checkout(session, co)
    await session.commit()
    return await _status(session, profile)


@router.post("/billing/dev/complete", response_model=BillingStatusOut)
async def dev_complete(body: DevCompleteIn, profile: Profile = Depends(current_profile),
                       session: AsyncSession = Depends(get_session)):
    """Development only: finish a simulated checkout. No money moves and everything is flagged simulated."""
    if not svc.dev_checkout_ready():
        raise ApiError(404, "not_found", "Not found.")
    owner = profile.id
    co = await _own_checkout(session, owner, body.checkout_id)
    if co.provider != "dev" or co.status != "created":
        raise ApiError(409, "checkout_closed", "That checkout is already finished.")
    plus = await svc._plan(session, "plus")  # noqa: SLF001
    amount = svc.price_for(plus, co.billing_interval)
    if body.outcome == "failure":
        co.status = "failed"
        await svc.record_payment(session, user_id=owner, sub=None, provider="dev", payment_id=f"dev_pay_{secrets.token_hex(6)}",
                                 amount_paise=amount, status="failed", description="LLUVIA Plus (simulated)",
                                 failure_reason="Simulated card decline", simulated=True)
        await session.commit()
        return await _status(session, profile)
    now = utcnow()
    end = now + (timedelta(days=365) if co.billing_interval == "year" else timedelta(days=30))
    await _refuse_if_plus(session, owner)
    sub = await svc.activate(session, owner, provider="dev", ref=co.provider_ref, interval=co.billing_interval,
                             period_start=now, period_end=end, simulated=True)
    await svc.record_payment(session, user_id=owner, sub=sub, provider="dev", payment_id=f"dev_pay_{secrets.token_hex(6)}",
                             amount_paise=amount, status="captured", description="LLUVIA Plus (simulated)",
                             method="simulation", period_start=now, period_end=end, simulated=True)
    await svc.complete_checkout(session, co)
    await session.commit()
    return await _status(session, profile)


@router.post("/billing/dev/event", response_model=BillingStatusOut)
async def dev_event(body: DevEventIn, profile: Profile = Depends(current_profile),
                    session: AsyncSession = Depends(get_session)):
    """Development only: drive a simulated subscription through renewal, failed renewal or expiry."""
    if not svc.dev_checkout_ready():
        raise ApiError(404, "not_found", "Not found.")
    owner = profile.id
    sub = await get_live_subscription(session, owner)
    if sub is None or sub.provider != "dev":
        raise ApiError(409, "no_simulated_subscription", "There's no simulated subscription to change.")
    plus = await svc._plan(session, "plus")  # noqa: SLF001
    if body.event == "renewal":
        start = max(sub.current_period_end or utcnow(), utcnow())
        end = start + (timedelta(days=365) if sub.billing_interval == "year" else timedelta(days=30))
        sub = await svc.activate(session, owner, provider="dev", ref=sub.provider_subscription_id,
                                 interval=sub.billing_interval, period_start=start, period_end=end, simulated=True)
        await svc.record_payment(session, user_id=owner, sub=sub, provider="dev", payment_id=f"dev_pay_{secrets.token_hex(6)}",
                                 amount_paise=svc.price_for(plus, sub.billing_interval), status="captured",
                                 description="LLUVIA Plus renewal (simulated)", method="simulation", period_start=start,
                                 period_end=end, simulated=True)
    elif body.event == "renewal_failed":
        await svc.record_payment(session, user_id=owner, sub=sub, provider="dev", payment_id=f"dev_pay_{secrets.token_hex(6)}",
                                 amount_paise=svc.price_for(plus, sub.billing_interval), status="failed",
                                 description="LLUVIA Plus renewal (simulated)", failure_reason="Simulated card decline",
                                 simulated=True)
        await svc.enter_grace(session, sub, "simulated renewal failure")
    else:
        await svc.end(session, sub, "expired", "simulated expiry")
    await session.commit()
    return await _status(session, profile)


@router.post("/billing/cancel", response_model=BillingStatusOut)
async def cancel(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    """Cancel at the end of the paid period (Plus stays until then). Store subscriptions are cancelled in the store."""
    owner = profile.id
    sub = await get_live_subscription(session, owner)
    if sub is None or sub.provider not in svc.PAID_PROVIDERS:
        raise ApiError(409, "no_subscription", "You don't have a paid subscription to cancel.")
    if sub.provider in ("google_play", "app_store"):
        raise ApiError(409, "managed_in_store",
                       f"This subscription was bought through {svc.provider_label(sub.provider)}. Cancel it there; "
                       "LLUVIA will update when the store tells us.", {"provider": sub.provider})
    if sub.provider == "razorpay":
        try:
            await svc.razorpay_cancel(sub.provider_subscription_id)
        except svc.ProviderError:
            raise ApiError(502, "payment_provider_error", "Razorpay couldn't cancel it just now. Please try again.")
    sub.cancel_at_period_end = True
    sub.version += 1
    sub.updated_at = utcnow()
    await session.commit()
    return await _status(session, profile)


@router.post("/billing/sync", response_model=BillingStatusOut)
async def sync(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    """Refresh from the provider (e.g. after a payment the webhook hasn't reported yet)."""
    owner = profile.id
    sub = await get_live_subscription(session, owner)
    try:
        if sub is not None and sub.provider == "razorpay":
            await svc.apply_razorpay_subscription(session, owner, await svc.razorpay_fetch_subscription(sub.provider_subscription_id))
        elif sub is not None and sub.provider == "google_play" and svc.google_play_ready():
            await svc.apply_play(session, owner, sub.provider_subscription_id, await svc.play_fetch(sub.provider_subscription_id))
        else:  # a Razorpay checkout that hasn't been reported yet
            pending = await session.scalar(select(BillingCheckout).where(
                BillingCheckout.user_id == owner, BillingCheckout.provider == "razorpay",
                BillingCheckout.status == "created").order_by(BillingCheckout.created_at.desc()).limit(1))
            if pending is not None and svc.razorpay_ready():
                entity = await svc.razorpay_fetch_subscription(pending.provider_ref)
                if await svc.apply_razorpay_subscription(session, owner, entity, pending.billing_interval):
                    await svc.complete_checkout(session, pending)
    except svc.ProviderError:
        raise ApiError(502, "payment_provider_error", "Couldn't reach the payment provider. Please try again.")
    await session.commit()
    return await _status(session, profile)


@router.post("/billing/google-play/verify", response_model=BillingStatusOut)
async def play_verify(body: PlayVerifyIn, profile: Profile = Depends(current_profile),
                      session: AsyncSession = Depends(get_session)):
    """A purchase (or restore) from the Android app. Checked with Google before anything is granted."""
    if not svc.google_play_ready():
        raise ApiError(503, "store_unavailable", "Google Play purchases aren't set up on this server yet.")
    owner = profile.id
    try:
        data = await svc.play_fetch(body.purchase_token)
    except svc.ProviderError:
        raise ApiError(502, "store_error", "Google Play couldn't confirm the purchase. Please try again.")
    sub = await svc.apply_play(session, owner, body.purchase_token, data)
    if sub is not None and sub.status == "active" and data.get("acknowledgementState") != "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED":
        try:
            await svc.play_acknowledge(body.product_id, body.purchase_token)
        except svc.ProviderError:
            pass  # retried on the next verify/sync; Google refunds unacknowledged purchases after 3 days
    order = data.get("latestOrderId")
    if sub is not None and sub.status == "active" and order:
        plus = await svc._plan(session, "plus")  # noqa: SLF001
        await svc.record_payment(session, user_id=owner, sub=sub, provider="google_play", payment_id=order,
                                 amount_paise=svc.price_for(plus, sub.billing_interval), status="captured",
                                 description="LLUVIA Plus (Google Play)", period_start=sub.current_period_start,
                                 period_end=sub.current_period_end)
    await session.commit()
    return await _status(session, profile)


@router.post("/billing/app-store/verify", response_model=BillingStatusOut)
async def apple_verify(body: AppleVerifyIn, profile: Profile = Depends(current_profile),
                       session: AsyncSession = Depends(get_session)):
    """A purchase (or restore) from the iOS app: the signed transaction is verified against Apple's root."""
    if not svc.app_store_ready():
        raise ApiError(503, "store_unavailable", "App Store purchases aren't set up on this server yet.")
    owner = profile.id
    tx = svc.verify_apple_jws(body.signed_transaction)
    sub = await svc.apply_apple_transaction(session, owner, tx)
    if sub is not None and sub.status == "active" and tx.get("transactionId"):
        plus = await svc._plan(session, "plus")  # noqa: SLF001
        await svc.record_payment(session, user_id=owner, sub=sub, provider="app_store", payment_id=str(tx["transactionId"]),
                                 amount_paise=int(tx.get("price", 0)) // 10 if tx.get("price") else
                                 svc.price_for(plus, sub.billing_interval),
                                 currency=str(tx.get("currency", "INR"))[:3], status="captured",
                                 description="LLUVIA Plus (App Store)", period_start=sub.current_period_start,
                                 period_end=sub.current_period_end)
    await session.commit()
    return await _status(session, profile)


def _payment_out(p: Payment) -> PaymentOut:
    return PaymentOut(id=p.id, provider=p.provider, provider_label=svc.provider_label(p.provider),
                      amount_paise=p.amount_paise, currency=p.currency, status=p.status, description=p.description,
                      method=p.method, failure_reason=p.failure_reason, receipt_number=p.receipt_number,
                      period_start=p.period_start, period_end=p.period_end, simulated=p.simulated, paid_at=p.paid_at)


@router.get("/billing/payments", response_model=list[PaymentOut])
async def payments(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    rows = (await session.scalars(select(Payment).where(Payment.user_id == profile.id)
                                  .order_by(Payment.paid_at.desc()).limit(200))).all()
    return [_payment_out(p) for p in rows]


@router.get("/billing/payments/{payment_id}/receipt", response_model=ReceiptOut)
async def receipt(payment_id: uuid.UUID, profile: Profile = Depends(current_profile),
                  session: AsyncSession = Depends(get_session)):
    p = await session.get(Payment, payment_id)
    if p is None or p.user_id != profile.id:
        raise ApiError(404, "not_found", "That payment doesn't exist.")
    if p.status != "captured":
        raise ApiError(409, "no_receipt", "There's no receipt for a payment that didn't go through.")
    note = ("Simulated payment made in a development environment. No money was charged." if p.simulated else
            "Payment receipt. This is not a GST tax invoice." if p.provider == "razorpay" else
            f"Paid through {svc.provider_label(p.provider)}; the store also emails its own receipt.")
    return ReceiptOut(**_payment_out(p).model_dump(), account_name=profile.display_name or "LLUVIA member",
                      account_email=None, seller="LLUVIA", note=note)


@router.delete("/billing/dev/reset", status_code=204, include_in_schema=False)
async def dev_reset(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    """Development only: end a simulated subscription immediately (to try the Free experience again)."""
    if not svc.dev_checkout_ready():
        raise ApiError(404, "not_found", "Not found.")
    sub = await get_live_subscription(session, profile.id)
    if sub is not None and sub.provider == "dev":
        await svc.end(session, sub, "expired", "simulation reset")
        await session.commit()
    return Response(status_code=204)
