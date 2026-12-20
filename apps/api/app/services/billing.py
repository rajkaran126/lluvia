"""Billing (spec §29): one account-level subscription, whichever store sold it.

Paid status is set only here, and only from server-side evidence:
  * Razorpay — the checkout signature (HMAC-SHA256 with the key secret) *and* the subscription fetched from
    Razorpay's API, or a webhook whose signature is checked with the webhook secret.
  * Google Play — the purchase token looked up with the Play Developer API (service account), bound to this
    account by the obfuscated account ID set at purchase time.
  * App Store — a signed transaction (JWS) whose certificate chain ends at Apple Root CA - G3, bound to this
    account by `appAccountToken`.
  * Development — an explicitly simulated checkout; every row it creates is flagged `simulated`.

Failed renewals keep Plus for a grace period (BILLING_GRACE_DAYS), then the account falls back to Free.
Nothing the person created is deleted on downgrade.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import jwt
from cryptography import x509
from cryptography.hazmat.primitives.asymmetric import ec, padding
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.errors import ApiError
from app.models import AuditLog, BillingCheckout, Payment, Subscription, SubscriptionPlan, utcnow
from app.services.accounts import LIVE_STATUSES, get_live_subscription

RAZORPAY_API = "https://api.razorpay.com/v1"
PLAY_API = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications"
PAID_PROVIDERS = ("razorpay", "google_play", "app_store", "dev")


class ProviderError(Exception):
    pass


# ---------------------------------------------------------------------------
# What's available on this server
# ---------------------------------------------------------------------------
def razorpay_ready(s: Settings | None = None) -> bool:
    s = s or get_settings()
    return bool(s.razorpay_key_id and s.razorpay_key_secret and s.razorpay_plan_monthly and s.razorpay_plan_yearly)


def dev_checkout_ready(s: Settings | None = None) -> bool:
    s = s or get_settings()
    return s.is_dev and not razorpay_ready(s)


def google_play_ready(s: Settings | None = None) -> bool:
    s = s or get_settings()
    return bool(s.google_play_package_name and s.google_play_service_account_file)


def app_store_ready(s: Settings | None = None) -> bool:
    s = s or get_settings()
    return bool(s.apple_bundle_id and s.apple_root_ca_file)


def account_token(user_id: uuid.UUID) -> str:
    """Opaque per-account ID passed to Google Play (obfuscatedAccountId) so a purchase can't be claimed by
    another LLUVIA account. (Apple uses the account UUID itself as appAccountToken.)"""
    return hashlib.sha256(f"lluvia:{user_id}".encode()).hexdigest()[:64]


# ---------------------------------------------------------------------------
# Subscription state
# ---------------------------------------------------------------------------
async def _plan(session: AsyncSession, code: str = "plus") -> SubscriptionPlan:
    plan = await session.get(SubscriptionPlan, code)
    if plan is None:
        raise RuntimeError("subscription plans missing")
    return plan


def price_for(plan: SubscriptionPlan, interval: str) -> int:
    return int(plan.annual_price_paise if interval == "year" else plan.monthly_price_paise)


async def find_by_ref(session: AsyncSession, provider: str, ref: str) -> Subscription | None:
    return await session.scalar(select(Subscription).where(
        Subscription.provider == provider, Subscription.provider_subscription_id == ref))


async def activate(session: AsyncSession, user_id: uuid.UUID, *, provider: str, ref: str, interval: str,
                   period_start: datetime | None, period_end: datetime | None, simulated: bool = False,
                   product_id: str | None = None) -> Subscription:
    """Make (or refresh) the account's live Plus subscription for this provider reference."""
    existing = await find_by_ref(session, provider, ref)
    if existing is not None and existing.user_id != user_id:
        raise ApiError(409, "purchase_belongs_to_another_account",
                       "This purchase is linked to a different LLUVIA account.")
    live = await get_live_subscription(session, user_id)
    if live is not None and live.id != (existing.id if existing else None):
        if live.provider in PAID_PROVIDERS and live.plan_code == "plus":
            raise ApiError(409, "already_subscribed",
                           f"You already have LLUVIA Plus through {provider_label(live.provider)}. "
                           "Cancel one of them so you aren't charged twice.",
                           {"provider": live.provider})
        live.status = "expired"  # the Free row is replaced; Free needs no row
        live.version += 1
        live.updated_at = utcnow()
        await session.flush()
    sub = existing or Subscription(user_id=user_id, plan_code="plus", provider=provider, provider_subscription_id=ref)
    if existing is None:
        session.add(sub)
    sub.plan_code = "plus"
    sub.status = "active"
    sub.billing_interval = interval
    sub.current_period_start = period_start or sub.current_period_start or utcnow()
    sub.current_period_end = period_end
    sub.grace_until = None
    sub.simulated = simulated
    sub.store_product_id = product_id or sub.store_product_id
    sub.version = (sub.version or 0) + 1
    sub.updated_at = utcnow()
    await session.flush()
    session.add(AuditLog(actor_id=user_id, action="subscription.activated", target_type="subscription",
                         target_id=str(sub.id), metadata_={"provider": provider, "simulated": simulated}))
    return sub


async def enter_grace(session: AsyncSession, sub: Subscription, reason: str, until: datetime | None = None) -> None:
    """A renewal failed: keep Plus until `grace_until`, then the worker ends it."""
    if sub.status in ("expired", "cancelled"):
        return
    first = sub.status not in ("past_due", "grace")
    sub.status = "past_due"
    sub.grace_until = until or sub.grace_until or utcnow() + timedelta(days=get_settings().billing_grace_days)
    sub.version += 1
    sub.updated_at = utcnow()
    if first:
        from app.services.flow import notify
        await notify(session, sub.user_id, "billing", "Your LLUVIA Plus payment didn't go through",
                     f"{provider_label(sub.provider)} couldn't renew your subscription. Plus stays on until "
                     f"{sub.grace_until:%d %b %Y} while you update your payment method.", "/app/settings/billing")
    session.add(AuditLog(actor_id=None, action="subscription.past_due", target_type="subscription",
                         target_id=str(sub.id), metadata_={"reason": reason[:200]}))


async def end(session: AsyncSession, sub: Subscription, status: str = "expired", reason: str = "") -> None:
    """Plus ends. Personal data is untouched; over-limit items stay readable and exportable."""
    if sub.status in ("expired", "cancelled"):
        return
    sub.status = status
    sub.version += 1
    sub.updated_at = utcnow()
    from app.services.flow import notify
    await notify(session, sub.user_id, "billing", "Your LLUVIA Plus has ended",
                 "You're on LLUVIA Free now. Nothing you made has been removed — everything stays readable and "
                 "exportable. Adding more past Free's limits needs Plus.", "/app/settings/billing")
    session.add(AuditLog(actor_id=None, action=f"subscription.{status}", target_type="subscription",
                         target_id=str(sub.id), metadata_={"reason": reason[:200]}))


async def _receipt_number(session: AsyncSession) -> str:
    return f"LLV-{utcnow():%Y%m}-{secrets.token_hex(4).upper()}"


async def record_payment(session: AsyncSession, *, user_id: uuid.UUID, sub: Subscription | None, provider: str,
                         payment_id: str, amount_paise: int, status: str, description: str, method: str | None = None,
                         failure_reason: str | None = None, period_start: datetime | None = None,
                         period_end: datetime | None = None, simulated: bool = False,
                         currency: str = "INR") -> Payment:
    """Idempotent per (provider, payment id): a replayed webhook updates rather than duplicates."""
    p = await session.scalar(select(Payment).where(Payment.provider == provider,
                                                   Payment.provider_payment_id == payment_id))
    if p is None:
        p = Payment(user_id=user_id, provider=provider, provider_payment_id=payment_id, amount_paise=amount_paise,
                    currency=currency, simulated=simulated)
        session.add(p)
    p.subscription_id = sub.id if sub else p.subscription_id
    p.status = status
    p.description = description[:200]
    p.method = method
    p.failure_reason = failure_reason[:300] if failure_reason else None
    p.period_start, p.period_end = period_start or p.period_start, period_end or p.period_end
    if status == "captured" and not p.receipt_number:
        p.receipt_number = await _receipt_number(session)
        if sub:
            sub.last_payment_at = utcnow()
    await session.flush()
    return p


def provider_label(provider: str) -> str:
    return {"razorpay": "Razorpay (web)", "google_play": "Google Play", "app_store": "the App Store",
            "dev": "a simulated checkout", "none": "LLUVIA"}.get(provider, provider)


async def expire_due(session: AsyncSession, now: datetime) -> int:
    """Worker: end subscriptions whose grace period or cancelled period is over; start grace for paid periods
    that lapsed with no renewal reported."""
    changed = 0
    rows = (await session.scalars(select(Subscription).where(Subscription.status.in_(LIVE_STATUSES)))).all()
    for sub in rows:
        end_at = sub.current_period_end
        if sub.status in ("past_due", "grace") and sub.grace_until and sub.grace_until < now:
            await end(session, sub, "expired", "grace period ended")
            changed += 1
        elif sub.cancel_at_period_end and end_at and end_at < now:
            await end(session, sub, "expired", "cancelled at period end")
            changed += 1
        elif sub.provider in PAID_PROVIDERS and sub.status == "active" and end_at and end_at < now - timedelta(hours=6):
            await enter_grace(session, sub, "no renewal reported", end_at + timedelta(days=get_settings().billing_grace_days))
            changed += 1
    return changed


# ---------------------------------------------------------------------------
# Razorpay (web)
# ---------------------------------------------------------------------------
def _rz_auth(s: Settings) -> tuple[str, str]:
    return (s.razorpay_key_id, s.razorpay_key_secret)


async def _rz(method: str, path: str, s: Settings, **kw) -> dict:
    try:
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.request(method, f"{RAZORPAY_API}{path}", auth=_rz_auth(s), **kw)
    except httpx.HTTPError as e:
        raise ProviderError(f"network: {type(e).__name__}") from None
    if r.status_code >= 400:
        raise ProviderError(f"razorpay {r.status_code}")
    return r.json()


async def razorpay_create_subscription(user_id: uuid.UUID, interval: str, s: Settings | None = None) -> dict:
    s = s or get_settings()
    plan_id = s.razorpay_plan_yearly if interval == "year" else s.razorpay_plan_monthly
    return await _rz("POST", "/subscriptions", s, json={
        "plan_id": plan_id, "total_count": 10 if interval == "year" else 120, "customer_notify": 1,
        "notes": {"lluvia_account": account_token(user_id)}})


async def razorpay_fetch_subscription(sub_id: str, s: Settings | None = None) -> dict:
    return await _rz("GET", f"/subscriptions/{sub_id}", s or get_settings())


async def razorpay_cancel(sub_id: str, s: Settings | None = None) -> dict:
    return await _rz("POST", f"/subscriptions/{sub_id}/cancel", s or get_settings(), json={"cancel_at_cycle_end": 1})


def razorpay_checkout_signature_ok(payment_id: str, subscription_id: str, signature: str,
                                   s: Settings | None = None) -> bool:
    s = s or get_settings()
    expected = hmac.new(s.razorpay_key_secret.encode(), f"{payment_id}|{subscription_id}".encode(),
                        hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature or "")


def razorpay_webhook_ok(body: bytes, signature: str | None, s: Settings | None = None) -> bool:
    s = s or get_settings()
    if not s.razorpay_webhook_secret or not signature:
        return False
    expected = hmac.new(s.razorpay_webhook_secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)


def _ts(epoch) -> datetime | None:
    return datetime.fromtimestamp(int(epoch), tz=timezone.utc) if epoch else None


async def apply_razorpay_subscription(session: AsyncSession, user_id: uuid.UUID, entity: dict,
                                      interval: str | None = None) -> Subscription | None:
    """Bring our row in line with a Razorpay subscription entity (fetched from the API or from a signed webhook)."""
    ref = entity["id"]
    sub = await find_by_ref(session, "razorpay", ref)
    status = entity.get("status")
    if interval is None:
        s = get_settings()
        interval = "year" if entity.get("plan_id") == s.razorpay_plan_yearly else "month"
    if status == "active":
        return await activate(session, user_id, provider="razorpay", ref=ref, interval=interval,
                              period_start=_ts(entity.get("current_start")), period_end=_ts(entity.get("current_end")))
    if sub is None:
        return None
    if status in ("pending", "halted"):
        await enter_grace(session, sub, f"razorpay {status}")
    elif status in ("cancelled", "completed", "expired"):
        if status == "cancelled" and sub.current_period_end and sub.current_period_end > utcnow():
            sub.cancel_at_period_end = True  # ends when the paid period does
            sub.version += 1
        else:
            await end(session, sub, "cancelled" if status == "cancelled" else "expired", f"razorpay {status}")
    return sub


# ---------------------------------------------------------------------------
# Google Play
# ---------------------------------------------------------------------------
_play_token: tuple[str, float] | None = None


async def _play_access_token(s: Settings) -> str:
    global _play_token
    if _play_token and _play_token[1] > time.time() + 60:
        return _play_token[0]
    info = json.loads(Path(s.google_play_service_account_file).read_text(encoding="utf-8"))
    now = int(time.time())
    assertion = jwt.encode({"iss": info["client_email"], "scope": "https://www.googleapis.com/auth/androidpublisher",
                            "aud": info.get("token_uri", "https://oauth2.googleapis.com/token"), "iat": now,
                            "exp": now + 3600}, info["private_key"], algorithm="RS256")
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.post(info.get("token_uri", "https://oauth2.googleapis.com/token"),
                         data={"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": assertion})
    if r.status_code != 200:
        raise ProviderError(f"google oauth {r.status_code}")
    tok = r.json()
    _play_token = (tok["access_token"], time.time() + int(tok.get("expires_in", 3600)))
    return _play_token[0]


async def play_fetch(purchase_token: str, s: Settings | None = None) -> dict:
    s = s or get_settings()
    token = await _play_access_token(s)
    url = f"{PLAY_API}/{s.google_play_package_name}/purchases/subscriptionsv2/tokens/{purchase_token}"
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.get(url, headers={"Authorization": f"Bearer {token}"})
    if r.status_code != 200:
        raise ProviderError(f"play {r.status_code}")
    return r.json()


async def play_acknowledge(product_id: str, purchase_token: str, s: Settings | None = None) -> None:
    s = s or get_settings()
    token = await _play_access_token(s)
    url = (f"{PLAY_API}/{s.google_play_package_name}/purchases/subscriptions/{product_id}/tokens/"
           f"{purchase_token}:acknowledge")
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.post(url, headers={"Authorization": f"Bearer {token}"}, json={})
    if r.status_code not in (200, 204):
        raise ProviderError(f"play ack {r.status_code}")


def _rfc3339(v: str | None) -> datetime | None:
    if not v:
        return None
    return datetime.fromisoformat(v.replace("Z", "+00:00"))


async def apply_play(session: AsyncSession, user_id: uuid.UUID | None, purchase_token: str, data: dict) -> Subscription | None:
    """Apply a Play subscriptionsv2 resource. `user_id` is None for server notifications (looked up by token)."""
    s = get_settings()
    line = (data.get("lineItems") or [{}])[0]
    product = line.get("productId", "")
    interval = "year" if product == s.google_play_product_yearly else "month"
    expiry = _rfc3339(line.get("expiryTime"))
    state = data.get("subscriptionState", "")
    owner = (data.get("externalAccountIdentifiers") or {}).get("obfuscatedExternalAccountId")
    sub = await find_by_ref(session, "google_play", purchase_token)
    if user_id is None:
        if sub is None:
            return None
        user_id = sub.user_id
    if owner != account_token(user_id):
        raise ApiError(409, "purchase_belongs_to_another_account", "This purchase is linked to a different account.")
    if product not in (s.google_play_product_monthly, s.google_play_product_yearly):
        raise ApiError(422, "unknown_product", "That isn't a LLUVIA Plus subscription.")
    if state in ("SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_CANCELED") and expiry and expiry > utcnow():
        sub = await activate(session, user_id, provider="google_play", ref=purchase_token, interval=interval,
                             period_start=_rfc3339(data.get("startTime")), period_end=expiry, product_id=product)
        sub.cancel_at_period_end = state == "SUBSCRIPTION_STATE_CANCELED"
    elif sub is not None and state in ("SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_ON_HOLD"):
        await enter_grace(session, sub, state, expiry if state.endswith("GRACE_PERIOD") else None)
    elif sub is not None:
        await end(session, sub, "expired", state or "expired")
    return sub


# ---------------------------------------------------------------------------
# App Store
# ---------------------------------------------------------------------------
_APPLE_LEAF_OID = x509.ObjectIdentifier("1.2.840.113635.100.6.11.1")
_APPLE_INTERMEDIATE_OID = x509.ObjectIdentifier("1.2.840.113635.100.6.2.1")


def _verify_signed_by(child: x509.Certificate, parent: x509.Certificate) -> None:
    pub = parent.public_key()
    if isinstance(pub, ec.EllipticCurvePublicKey):
        pub.verify(child.signature, child.tbs_certificate_bytes, ec.ECDSA(child.signature_hash_algorithm))
    else:
        pub.verify(child.signature, child.tbs_certificate_bytes, padding.PKCS1v15(), child.signature_hash_algorithm)


def verify_apple_jws(token: str, s: Settings | None = None, *, root_pem: bytes | None = None) -> dict:
    """Verify an App Store JWS (signed transaction, renewal info or notification) and return its payload."""
    s = s or get_settings()
    try:
        header = jwt.get_unverified_header(token)
        chain = [x509.load_der_x509_certificate(base64.b64decode(c)) for c in header.get("x5c", [])]
        if len(chain) != 3 or header.get("alg") != "ES256":
            raise ValueError("unexpected chain")
        if root_pem is None:
            raw = Path(s.apple_root_ca_file).read_bytes()
            root_pem = raw
        try:
            trusted = x509.load_pem_x509_certificate(root_pem)
        except ValueError:
            trusted = x509.load_der_x509_certificate(root_pem)
        leaf, intermediate, root = chain
        if root.fingerprint(root.signature_hash_algorithm) != trusted.fingerprint(trusted.signature_hash_algorithm):
            raise ValueError("untrusted root")
        _verify_signed_by(intermediate, root)
        _verify_signed_by(leaf, intermediate)
        leaf.extensions.get_extension_for_oid(_APPLE_LEAF_OID)
        intermediate.extensions.get_extension_for_oid(_APPLE_INTERMEDIATE_OID)
        now = datetime.now(timezone.utc)
        for cert in chain:
            if not (cert.not_valid_before_utc <= now <= cert.not_valid_after_utc):
                raise ValueError("certificate not valid now")
        return jwt.decode(token, leaf.public_key(), algorithms=["ES256"], options={"verify_aud": False})
    except (ValueError, TypeError, KeyError, jwt.PyJWTError, x509.ExtensionNotFound) as e:
        raise ApiError(422, "invalid_purchase", "That App Store purchase couldn't be verified.") from e
    except Exception as e:  # noqa: BLE001 — signature failures from cryptography (InvalidSignature)
        raise ApiError(422, "invalid_purchase", "That App Store purchase couldn't be verified.") from e


async def apply_apple_transaction(session: AsyncSession, user_id: uuid.UUID | None, tx: dict,
                                  renewal: dict | None = None) -> Subscription | None:
    s = get_settings()
    if tx.get("bundleId") != s.apple_bundle_id:
        raise ApiError(422, "invalid_purchase", "That purchase is for a different app.")
    product = tx.get("productId", "")
    if product not in (s.apple_product_monthly, s.apple_product_yearly):
        raise ApiError(422, "unknown_product", "That isn't a LLUVIA Plus subscription.")
    ref = str(tx.get("originalTransactionId"))
    sub = await find_by_ref(session, "app_store", ref)
    if user_id is None:
        if sub is None:
            return None
        user_id = sub.user_id
    if str(tx.get("appAccountToken", "")).lower() != str(user_id).lower():
        raise ApiError(409, "purchase_belongs_to_another_account", "This purchase is linked to a different account.")
    expires = _ts(int(tx["expiresDate"]) // 1000) if tx.get("expiresDate") else None
    if tx.get("revocationDate"):
        if sub is not None:
            await end(session, sub, "expired", "revoked or refunded")
        return sub
    if expires and expires > utcnow():
        sub = await activate(session, user_id, provider="app_store", ref=ref,
                             interval="year" if product == s.apple_product_yearly else "month",
                             period_start=_ts(int(tx.get("purchaseDate", 0)) // 1000), period_end=expires,
                             product_id=product)
        if renewal is not None:
            sub.cancel_at_period_end = renewal.get("autoRenewStatus") == 0
        return sub
    if sub is not None:
        await end(session, sub, "expired", "expired")
    return sub


# ---------------------------------------------------------------------------
# Checkouts (web)
# ---------------------------------------------------------------------------
async def complete_checkout(session: AsyncSession, checkout: BillingCheckout) -> None:
    checkout.status = "completed"
    checkout.completed_at = utcnow()


async def mark_dev_checkouts_abandoned(session: AsyncSession, now: datetime) -> int:
    res = await session.execute(update(BillingCheckout).where(
        BillingCheckout.status == "created", BillingCheckout.created_at < now - timedelta(days=1))
        .values(status="abandoned"))
    return res.rowcount or 0
