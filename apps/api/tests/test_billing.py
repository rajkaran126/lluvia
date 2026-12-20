"""Phase 7: subscriptions, payment verification, store purchases, lifecycle, entitlements and premium templates."""

import base64
import hashlib
import hmac
import json
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID
from sqlalchemy import select

from app.core.config import get_settings
from app.core.db import session_scope
from app.dev_seed import DEMO_USER_ID
from app.models import EntitlementGrant, Notification, Payment, Subscription
from app.services import billing
from tests.conftest import auth

DEMO = auth(DEMO_USER_ID)
OTHER_ID = uuid.UUID("11111111-1111-4111-8111-111111111111")
OTHER = auth(OTHER_ID)
API = "/api/v1"


async def status(client, headers=DEMO) -> dict:
    r = await client.get(f"{API}/billing/status", headers=headers)
    assert r.status_code == 200, r.text
    return r.json()


async def dev_upgrade(client, interval="month", headers=DEMO) -> dict:
    co = (await client.post(f"{API}/billing/checkout", headers=headers, json={"interval": interval})).json()
    assert co["provider"] == "dev" and co["simulated"] is True
    r = await client.post(f"{API}/billing/dev/complete", headers=headers, json={"checkout_id": co["checkout_id"]})
    assert r.status_code == 200, r.text
    return r.json()


async def live_sub(user_id=DEMO_USER_ID) -> Subscription | None:
    async with session_scope() as s:
        return await billing.get_live_subscription(s, user_id)


# ---------------------------------------------------------------------------
# Status, dev simulation, lifecycle
# ---------------------------------------------------------------------------
async def test_status_and_usage_dashboard(client):
    st = await status(client)
    assert st["plan"] == "free" and st["subscription"] is None
    assert st["prices"] == {"month": 4900, "year": 49900}
    assert st["checkout"] == {"razorpay": False, "dev_simulation": True, "google_play": False, "app_store": False}
    keys = {u["key"] for u in st["usage"]}
    assert {"ai_greetings", "ai_assist", "surprise_pages", "voice_tts", "contacts", "memories", "journal_storage"} <= keys
    assert st["over_limit"] == []


async def test_simulated_checkout_grants_plus_and_is_labelled(client):
    st = await dev_upgrade(client, "year")
    assert st["plan"] == "plus"
    sub = st["subscription"]
    assert sub["provider"] == "dev" and sub["simulated"] is True and sub["interval"] == "year"
    assert sub["managed_in"] == "web"
    pays = (await client.get(f"{API}/billing/payments", headers=DEMO)).json()
    assert pays[0]["status"] == "captured" and pays[0]["simulated"] is True and pays[0]["amount_paise"] == 49900
    rc = (await client.get(f"{API}/billing/payments/{pays[0]['id']}/receipt", headers=DEMO)).json()
    assert "No money was charged" in rc["note"] and rc["receipt_number"].startswith("LLV-")
    assert (await client.get(f"{API}/billing/payments/{pays[0]['id']}/receipt", headers=OTHER)).status_code == 404
    # Entitlements follow at once, on every device (account-based).
    assert (await client.get(f"{API}/me/entitlements", headers=DEMO)).json()["plan"] == "plus"
    # A second checkout is refused rather than double-charging.
    r = await client.post(f"{API}/billing/checkout", headers=DEMO, json={"interval": "month"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "already_subscribed"


async def test_failed_simulated_payment_grants_nothing(client):
    co = (await client.post(f"{API}/billing/checkout", headers=DEMO, json={"interval": "month"})).json()
    st = (await client.post(f"{API}/billing/dev/complete", headers=DEMO,
                            json={"checkout_id": co["checkout_id"], "outcome": "failure"})).json()
    assert st["plan"] == "free"
    pays = (await client.get(f"{API}/billing/payments", headers=DEMO)).json()
    assert pays[0]["status"] == "failed" and pays[0]["receipt_number"] is None
    assert (await client.get(f"{API}/billing/payments/{pays[0]['id']}/receipt", headers=DEMO)).status_code == 409
    # Someone else can't finish my checkout.
    co = (await client.post(f"{API}/billing/checkout", headers=DEMO, json={"interval": "month"})).json()
    r = await client.post(f"{API}/billing/dev/complete", headers=OTHER, json={"checkout_id": co["checkout_id"]})
    assert r.status_code == 404


async def test_renewal_failure_grace_then_free_without_losing_data(client):
    from app.worker import billing_lifecycle
    await dev_upgrade(client)
    # On Plus, add more than Free allows.
    for i in range(3):
        r = await client.post(f"{API}/memories", headers=DEMO, json={"title": f"Memory {i}"})
        assert r.status_code == 201
    st = (await client.post(f"{API}/billing/dev/event", headers=DEMO, json={"event": "renewal_failed"})).json()
    sub = st["subscription"]
    assert st["plan"] == "plus" and sub["status"] == "past_due" and sub["grace_until"]
    async with session_scope() as s:
        notes = (await s.scalars(select(Notification).where(Notification.owner_id == DEMO_USER_ID,
                                                            Notification.kind == "billing"))).all()
        assert any("didn't go through" in n.title for n in notes)
    # Grace ends → Free. Data stays.
    now = datetime.now(timezone.utc) + timedelta(days=8)
    async with session_scope() as s:
        assert await billing_lifecycle(s, now) >= 1
    st = await status(client)
    assert st["plan"] == "free" and st["subscription"] is None
    assert len((await client.get(f"{API}/memories", headers=DEMO)).json()["items"]) >= 3


async def test_cancel_at_period_end_and_lapsed_periods(client):
    from app.worker import billing_lifecycle
    await dev_upgrade(client)
    st = (await client.post(f"{API}/billing/cancel", headers=DEMO)).json()
    assert st["plan"] == "plus" and st["subscription"]["cancel_at_period_end"] is True
    async with session_scope() as s:
        assert await billing_lifecycle(s, datetime.now(timezone.utc) + timedelta(days=31)) == 1
    assert (await status(client))["plan"] == "free"
    # A paid period that lapses with no renewal report goes into grace, not straight to Free.
    await dev_upgrade(client)
    async with session_scope() as s:
        await billing_lifecycle(s, datetime.now(timezone.utc) + timedelta(days=31))
    sub = await live_sub()
    assert sub.status == "past_due" and sub.plan_code == "plus"


async def test_downgrade_blocks_adding_past_free_limits(client):
    await dev_upgrade(client)
    async with session_scope() as s:
        s.add(EntitlementGrant(user_id=DEMO_USER_ID, key="memories", int_value=3))
        await s.commit()
    st = await status(client)
    assert "memories" in st["granted"] and next(u for u in st["usage"] if u["key"] == "memories")["limit"] == 3
    for i in range(3):
        await client.post(f"{API}/memories", headers=DEMO, json={"title": f"M{i}"})
    r = await client.post(f"{API}/memories", headers=DEMO, json={"title": "one too many"})
    assert r.status_code == 409
    # An expired grant no longer applies.
    async with session_scope() as s:
        g = await s.scalar(select(EntitlementGrant).where(EntitlementGrant.user_id == DEMO_USER_ID))
        g.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        await s.commit()
    assert "memories" not in (await status(client))["granted"]


async def test_grants_can_turn_a_feature_on(client):
    async with session_scope() as s:
        s.add(EntitlementGrant(user_id=DEMO_USER_ID, key="voice_greetings", bool_value=True, source="support"))
        await s.commit()
    assert (await client.get(f"{API}/voice/status", headers=DEMO)).json()["on_plan"] is True


# ---------------------------------------------------------------------------
# Razorpay
# ---------------------------------------------------------------------------
@pytest.fixture
def razorpay(monkeypatch):
    s = get_settings()
    for k, v in {"razorpay_key_id": "rzp_test_x", "razorpay_key_secret": "secret-key", "razorpay_webhook_secret": "wh",
                 "razorpay_plan_monthly": "plan_m", "razorpay_plan_yearly": "plan_y"}.items():
        monkeypatch.setattr(s, k, v)
    calls = {"created": 0}
    state = {"status": "active"}

    async def create(user_id, interval, settings=None):
        calls["created"] += 1
        return {"id": f"sub_{calls['created']}", "status": "created"}

    async def fetch(sub_id, settings=None):
        now = int(datetime.now(timezone.utc).timestamp())
        return {"id": sub_id, "status": state["status"], "plan_id": "plan_m", "current_start": now,
                "current_end": now + 30 * 86400}

    async def cancel(sub_id, settings=None):
        calls["cancelled"] = sub_id
        return {}

    monkeypatch.setattr(billing, "razorpay_create_subscription", create)
    monkeypatch.setattr(billing, "razorpay_fetch_subscription", fetch)
    monkeypatch.setattr(billing, "razorpay_cancel", cancel)
    return calls, state


def sig(payment_id, sub_id, secret="secret-key"):
    return hmac.new(secret.encode(), f"{payment_id}|{sub_id}".encode(), hashlib.sha256).hexdigest()


async def test_razorpay_checkout_needs_server_verification(client, razorpay):
    calls, state = razorpay
    co = (await client.post(f"{API}/billing/checkout", headers=DEMO, json={"interval": "month"})).json()
    assert co["provider"] == "razorpay" and co["simulated"] is False
    assert co["razorpay"]["key_id"] == "rzp_test_x" and co["razorpay"]["subscription_id"] == "sub_1"
    assert "secret" not in json.dumps(co)
    body = {"checkout_id": co["checkout_id"], "razorpay_payment_id": "pay_1", "razorpay_subscription_id": "sub_1"}
    # A forged "success" from the browser is rejected.
    r = await client.post(f"{API}/billing/razorpay/verify", headers=DEMO, json={**body, "razorpay_signature": "0" * 64})
    assert r.status_code == 422 and (await status(client))["plan"] == "free"
    # Valid signature, but Razorpay doesn't report it active yet → still nothing granted.
    state["status"] = "authenticated"
    r = await client.post(f"{API}/billing/razorpay/verify", headers=DEMO,
                          json={**body, "razorpay_signature": sig("pay_1", "sub_1")})
    assert r.status_code == 409 and (await status(client))["plan"] == "free"
    state["status"] = "active"
    r = await client.post(f"{API}/billing/razorpay/verify", headers=DEMO,
                          json={**body, "razorpay_signature": sig("pay_1", "sub_1")})
    assert r.status_code == 200 and r.json()["plan"] == "plus"
    assert r.json()["subscription"]["provider"] == "razorpay" and r.json()["subscription"]["simulated"] is False
    st = (await client.post(f"{API}/billing/cancel", headers=DEMO)).json()
    assert calls["cancelled"] == "sub_1" and st["subscription"]["cancel_at_period_end"]


async def test_razorpay_webhook_signature_and_idempotency(client, razorpay):
    co = (await client.post(f"{API}/billing/checkout", headers=DEMO, json={"interval": "month"})).json()
    now = int(datetime.now(timezone.utc).timestamp())
    event = {"event": "subscription.charged", "payload": {
        "subscription": {"entity": {"id": "sub_1", "status": "active", "plan_id": "plan_m", "current_start": now,
                                    "current_end": now + 30 * 86400}},
        "payment": {"entity": {"id": "pay_w1", "amount": 4900, "currency": "INR", "method": "upi"}}}}
    raw = json.dumps(event).encode()
    good = hmac.new(b"wh", raw, hashlib.sha256).hexdigest()
    r = await client.post(f"{API}/webhooks/razorpay", content=raw, headers={"X-Razorpay-Signature": "bad"})
    assert r.status_code == 401 and (await status(client))["plan"] == "free"
    hdr = {"X-Razorpay-Signature": good, "X-Razorpay-Event-Id": "evt_1", "Content-Type": "application/json"}
    assert (await client.post(f"{API}/webhooks/razorpay", content=raw, headers=hdr)).status_code == 200
    assert (await client.post(f"{API}/webhooks/razorpay", content=raw, headers=hdr)).json()["duplicate"] is True
    assert (await status(client))["plan"] == "plus"
    async with session_scope() as s:
        pays = (await s.scalars(select(Payment).where(Payment.user_id == DEMO_USER_ID))).all()
        assert [(p.provider_payment_id, p.status, p.method) for p in pays] == [("pay_w1", "captured", "upi")]
    # A halted subscription keeps Plus through grace.
    event2 = {"event": "subscription.halted", "payload": {"subscription": {"entity": {
        "id": "sub_1", "status": "halted", "plan_id": "plan_m"}}}}
    raw2 = json.dumps(event2).encode()
    await client.post(f"{API}/webhooks/razorpay", content=raw2, headers={
        "X-Razorpay-Signature": hmac.new(b"wh", raw2, hashlib.sha256).hexdigest(), "X-Razorpay-Event-Id": "evt_2"})
    sub = (await status(client))["subscription"]
    assert sub["status"] == "past_due" and (await status(client))["plan"] == "plus"
    assert co["checkout_id"]


# ---------------------------------------------------------------------------
# Google Play
# ---------------------------------------------------------------------------
async def test_google_play_purchase_is_verified_and_bound_to_the_account(client, monkeypatch, tmp_path):
    s = get_settings()
    monkeypatch.setattr(s, "google_play_package_name", "app.lluvia")
    monkeypatch.setattr(s, "google_play_service_account_file", str(tmp_path / "sa.json"))
    acked = []
    expiry = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat().replace("+00:00", "Z")

    def resource(owner):
        return {"subscriptionState": "SUBSCRIPTION_STATE_ACTIVE", "latestOrderId": "GPA.1",
                "acknowledgementState": "ACKNOWLEDGEMENT_STATE_PENDING",
                "externalAccountIdentifiers": {"obfuscatedExternalAccountId": owner},
                "lineItems": [{"productId": "lluvia_plus_monthly", "expiryTime": expiry}]}

    holder = {"res": resource(billing.account_token(OTHER_ID))}

    async def fetch(token, settings=None):
        return holder["res"]

    async def ack(product, token, settings=None):
        acked.append(token)

    monkeypatch.setattr(billing, "play_fetch", fetch)
    monkeypatch.setattr(billing, "play_acknowledge", ack)
    body = {"product_id": "lluvia_plus_monthly", "purchase_token": "token-abcdefghij"}
    # Bought by a different LLUVIA account → refused.
    r = await client.post(f"{API}/billing/google-play/verify", headers=DEMO, json=body)
    assert r.status_code == 409 and (await status(client))["plan"] == "free"
    holder["res"] = resource(billing.account_token(DEMO_USER_ID))
    st = (await client.post(f"{API}/billing/google-play/verify", headers=DEMO, json=body)).json()
    assert st["plan"] == "plus" and st["subscription"]["managed_in"] == "google_play" and acked == ["token-abcdefghij"]
    # Can't cancel from LLUVIA; the store owns it.
    r = await client.post(f"{API}/billing/cancel", headers=DEMO)
    assert r.status_code == 409 and r.json()["error"]["code"] == "managed_in_store"
    # RTDN: the notification only names the token; state is re-read (here: expired).
    monkeypatch.setattr(s, "google_play_rtdn_token", "push-secret")
    holder["res"] = {**resource(billing.account_token(DEMO_USER_ID)), "subscriptionState": "SUBSCRIPTION_STATE_EXPIRED"}
    data = base64.b64encode(json.dumps({"packageName": "app.lluvia", "subscriptionNotification": {
        "purchaseToken": "token-abcdefghij", "notificationType": 13}}).encode()).decode()
    msg = {"message": {"messageId": "m1", "data": data}}
    assert (await client.post(f"{API}/webhooks/google-play?token=wrong", json=msg)).status_code == 401
    assert (await client.post(f"{API}/webhooks/google-play?token=push-secret", json=msg)).status_code == 200
    assert (await status(client))["plan"] == "free"


# ---------------------------------------------------------------------------
# App Store
# ---------------------------------------------------------------------------
def _cert(subject, issuer_key, issuer_name, key, *, ca, oid=None):
    now = datetime.now(timezone.utc)
    b = (x509.CertificateBuilder().subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, subject)]))
         .issuer_name(issuer_name).public_key(key.public_key()).serial_number(x509.random_serial_number())
         .not_valid_before(now - timedelta(days=1)).not_valid_after(now + timedelta(days=30))
         .add_extension(x509.BasicConstraints(ca=ca, path_length=None), critical=True))
    if oid:
        b = b.add_extension(x509.UnrecognizedExtension(x509.ObjectIdentifier(oid), b"\x05\x00"), critical=False)
    return b.sign(issuer_key, hashes.SHA256())


@pytest.fixture
def apple(monkeypatch, tmp_path):
    root_key, inter_key, leaf_key = (ec.generate_private_key(ec.SECP256R1()) for _ in range(3))
    root_name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Test Root")])
    root = _cert("Test Root", root_key, root_name, root_key, ca=True)
    inter = _cert("Test WWDR", root_key, root.subject, inter_key, ca=True, oid="1.2.840.113635.100.6.2.1")
    leaf = _cert("Test Leaf", inter_key, inter.subject, leaf_key, ca=False, oid="1.2.840.113635.100.6.11.1")
    (tmp_path / "root.pem").write_bytes(root.public_bytes(serialization.Encoding.PEM))
    s = get_settings()
    monkeypatch.setattr(s, "apple_bundle_id", "app.lluvia")
    monkeypatch.setattr(s, "apple_root_ca_file", str(tmp_path / "root.pem"))
    x5c = [base64.b64encode(c.public_bytes(serialization.Encoding.DER)).decode() for c in (leaf, inter, root)]

    def sign(payload, key=leaf_key):
        return jwt.encode(payload, key, algorithm="ES256", headers={"x5c": x5c})
    return sign


def tx(user_id, **over):
    now = datetime.now(timezone.utc)
    return {"bundleId": "app.lluvia", "productId": "lluvia_plus_yearly", "originalTransactionId": "2000001",
            "transactionId": "2000001", "appAccountToken": str(user_id), "price": 499000, "currency": "INR",
            "purchaseDate": int(now.timestamp() * 1000), "expiresDate": int((now + timedelta(days=365)).timestamp() * 1000),
            **over}


async def test_app_store_transaction_is_verified_against_apple_root(client, apple):
    # Signed by a key that isn't the certified leaf → rejected.
    forged = apple(tx(DEMO_USER_ID), key=ec.generate_private_key(ec.SECP256R1()))
    r = await client.post(f"{API}/billing/app-store/verify", headers=DEMO, json={"signed_transaction": forged})
    assert r.status_code == 422 and (await status(client))["plan"] == "free"
    # Valid but for another account → refused.
    r = await client.post(f"{API}/billing/app-store/verify", headers=DEMO,
                          json={"signed_transaction": apple(tx(OTHER_ID))})
    assert r.status_code == 409
    st = (await client.post(f"{API}/billing/app-store/verify", headers=DEMO,
                            json={"signed_transaction": apple(tx(DEMO_USER_ID))})).json()
    assert st["plan"] == "plus" and st["subscription"]["interval"] == "year" and st["subscription"]["managed_in"] == "app_store"
    pays = (await client.get(f"{API}/billing/payments", headers=DEMO)).json()
    assert pays[0]["amount_paise"] == 49900
    # Server notification: refund → Plus ends, payment marked refunded.
    refund = apple({"notificationType": "REFUND", "notificationUUID": "n-1", "data": {
        "signedTransactionInfo": apple(tx(DEMO_USER_ID, revocationDate=int(datetime.now(timezone.utc).timestamp() * 1000)))}})
    assert (await client.post(f"{API}/webhooks/app-store", json={"signedPayload": refund})).status_code == 200
    assert (await status(client))["plan"] == "free"
    async with session_scope() as s:
        p = await s.scalar(select(Payment).where(Payment.provider == "app_store"))
        assert p.status == "refunded"


async def test_one_plus_per_account_across_stores(client, apple):
    await dev_upgrade(client)
    r = await client.post(f"{API}/billing/app-store/verify", headers=DEMO,
                          json={"signed_transaction": apple(tx(DEMO_USER_ID))})
    assert r.status_code == 409 and r.json()["error"]["code"] == "already_subscribed"


# ---------------------------------------------------------------------------
# Premium templates
# ---------------------------------------------------------------------------
async def test_premium_templates_are_plus(client):
    temps = (await client.get(f"{API}/templates", headers=DEMO)).json()
    premium = [t for t in temps if t["premium"]]
    assert premium and all(t["locked"] and t["body"] is None and t["card_doc"] is None for t in premium)
    g = next(t for t in premium if t["kind"] == "greeting")
    r = await client.post(f"{API}/greetings", headers=DEMO, json={"occasion": "birthday", "template_id": g["id"]})
    assert r.status_code == 403
    card = next(t for t in premium if t["kind"] == "card")
    free_card = next(t for t in temps if t["kind"] == "card" and not t["premium"])
    r = await client.post(f"{API}/cards", headers=DEMO, json={"title": "x", "doc": free_card["card_doc"],
                                                              "template_ref": card["id"]})
    assert r.status_code == 403
    await dev_upgrade(client)
    temps = (await client.get(f"{API}/templates", headers=DEMO)).json()
    unlocked = next(t for t in temps if t["id"] == card["id"])
    assert not unlocked["locked"] and unlocked["card_doc"]
    r = await client.post(f"{API}/cards", headers=DEMO, json={"title": "x", "doc": unlocked["card_doc"],
                                                              "template_ref": card["id"]})
    assert r.status_code == 201
    r = await client.post(f"{API}/greetings", headers=DEMO, json={"occasion": "birthday", "template_id": g["id"]})
    assert r.status_code == 201, r.text


async def test_dev_endpoints_are_refused_outside_development(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "app_env", "production")
    r = await client.post(f"{API}/billing/dev/complete", headers=DEMO,
                          json={"checkout_id": str(uuid.uuid4())})
    assert r.status_code in (401, 404)
    r = await client.post(f"{API}/billing/checkout", headers=DEMO, json={"interval": "month"})
    assert r.status_code in (401, 503)
