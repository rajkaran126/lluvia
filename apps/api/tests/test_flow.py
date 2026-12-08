"""LLUVIA Flow: time handling, occasion/diary reminders, scheduled delivery, retries, idempotency, consent,
opt-outs and webhooks."""

import base64
import hashlib
import hmac
import json
import os
import time as _time
import uuid
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path

import pytest
from sqlalchemy import select

from app.core.config import get_settings
from app.core.db import session_scope
from app.dev_seed import DEMO_USER_ID
from app.models import Delivery, DeliveryAttempt, Notification, ScheduledJob, Subscription
from app.services import channels, flow
from app.services.channels import SendError, SendResult
from app.worker import reconcile_occasion_reminders
from tests.conftest import auth

DEMO = auth(DEMO_USER_ID)
OTHER_ID = uuid.UUID("11111111-1111-4111-8111-111111111111")
OTHER = auth(OTHER_ID)


def job_like(**kw) -> ScheduledJob:
    base = dict(kind="custom_reminder", timezone="Asia/Kolkata", local_time=time(9, 0), start_date=date(2027, 1, 1),
                recurrence="none", weekdays=[], feb29_policy="feb28", offsets_days=[], end_date=None)
    return ScheduledJob(**{**base, **kw})


# ---------------------------------------------------------------------------
# Time handling
# ---------------------------------------------------------------------------
def test_dst_gap_runs_at_first_valid_instant():
    job = job_like(timezone="America/New_York", local_time=time(2, 30), start_date=date(2027, 3, 14))
    at, _ = flow.compute_next_run(job, datetime(2027, 3, 1, tzinfo=UTC))
    assert at == datetime(2027, 3, 14, 7, 30, tzinfo=UTC)  # 03:30 EDT: 02:30 doesn't exist that day


def test_dst_overlap_runs_once_at_first_occurrence():
    job = job_like(timezone="America/New_York", local_time=time(1, 30), start_date=date(2027, 11, 7))
    at, _ = flow.compute_next_run(job, datetime(2027, 11, 1, tzinfo=UTC))
    assert at == datetime(2027, 11, 7, 5, 30, tzinfo=UTC)  # 01:30 EDT, not 01:30 EST


def test_daily_keeps_wall_clock_across_dst():
    job = job_like(timezone="Europe/London", local_time=time(8, 0), start_date=date(2027, 3, 27), recurrence="daily")
    first, _ = flow.compute_next_run(job, datetime(2027, 3, 27, 0, tzinfo=UTC))
    second, _ = flow.compute_next_run(job, first)
    assert first == datetime(2027, 3, 27, 8, 0, tzinfo=UTC)   # GMT
    assert second == datetime(2027, 3, 28, 7, 0, tzinfo=UTC)  # BST: still 08:00 locally


def test_monthly_31st_and_feb29_yearly():
    monthly = job_like(start_date=date(2027, 1, 31), recurrence="monthly", timezone="UTC")
    at, occ = flow.compute_next_run(monthly, datetime(2027, 2, 1, tzinfo=UTC))
    assert occ == date(2027, 2, 28)
    leap = job_like(start_date=date(2024, 2, 29), recurrence="yearly", timezone="UTC", feb29_policy="mar1")
    _, occ = flow.compute_next_run(leap, datetime(2027, 1, 1, tzinfo=UTC))
    assert occ == date(2027, 3, 1)
    _, occ = flow.compute_next_run(leap, datetime(2028, 1, 1, tzinfo=UTC))
    assert occ == date(2028, 2, 29)


def test_weekly_on_chosen_days_and_end_date():
    job = job_like(start_date=date(2027, 1, 4), recurrence="weekly", weekdays=[3, 5], timezone="UTC",
                   end_date=date(2027, 1, 8))
    at, occ = flow.compute_next_run(job, datetime(2027, 1, 4, 10, tzinfo=UTC))
    assert occ == date(2027, 1, 6)
    _, occ = flow.compute_next_run(job, datetime(2027, 1, 6, 10, tzinfo=UTC))
    assert occ == date(2027, 1, 8)
    assert flow.compute_next_run(job, datetime(2027, 1, 8, 10, tzinfo=UTC)) == (None, None)


def test_occasion_reminder_offsets():
    job = job_like(kind="occasion_reminder", start_date=date(1990, 6, 10), recurrence="yearly", offsets_days=[7, 1, 0],
                   timezone="UTC")
    runs = []
    after = datetime(2027, 6, 1, tzinfo=UTC)
    for _ in range(4):
        at, occ = flow.compute_next_run(job, after)
        runs.append((at.date(), occ))
        after = at
    assert runs == [(date(2027, 6, 3), date(2027, 6, 10)), (date(2027, 6, 9), date(2027, 6, 10)),
                    (date(2027, 6, 10), date(2027, 6, 10)), (date(2028, 6, 3), date(2028, 6, 10))]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
async def make_plus():
    async with session_scope() as s:
        sub = await s.scalar(select(Subscription).where(Subscription.user_id == DEMO_USER_ID))
        sub.plan_code = "plus"
        await s.commit()


async def dispatch(now: datetime) -> dict:
    async with session_scope() as s:
        return await flow.run_dispatch(s, now, worker="test-worker")


async def job_row(job_id) -> ScheduledJob:
    async with session_scope() as s:
        return await s.get(ScheduledJob, uuid.UUID(str(job_id)))


async def deliveries(job_id) -> list[Delivery]:
    async with session_scope() as s:
        return (await s.scalars(select(Delivery).where(Delivery.job_id == uuid.UUID(str(job_id)))
                                .order_by(Delivery.occurrence_at))).all()


async def greeting(client, body="Happy birthday, Rohit! Have a lovely day.") -> dict:
    r = await client.post("/api/v1/greetings", headers=DEMO, json={"body": body, "occasion": "birthday"})
    return r.json()


def tomorrow() -> str:
    return (date.today() + timedelta(days=2)).isoformat()


# ---------------------------------------------------------------------------
# Reminders
# ---------------------------------------------------------------------------
async def test_occasion_reminders_are_derived_and_delivered(client):
    async with session_scope() as s:
        assert await reconcile_occasion_reminders(s, datetime.now(UTC)) == 4  # the four demo occasions
    jobs = (await client.get("/api/v1/flow/jobs", params={"kind": "occasion_reminder"}, headers=DEMO)).json()
    rohit_job = next(j for j in jobs if j["title"].startswith("Rohit"))
    assert rohit_job["offsets_days"] == [0, 1, 7] and not rohit_job["editable"]
    assert rohit_job["local_time"] == "09:00:00" and rohit_job["timezone"] == "Asia/Kolkata"
    # Running again changes nothing.
    async with session_scope() as s:
        assert await reconcile_occasion_reminders(s, datetime.now(UTC)) == 0

    run_at = datetime.fromisoformat(rohit_job["next_run_at"])
    await dispatch(run_at + timedelta(minutes=1))
    notes = (await client.get("/api/v1/notifications", headers=DEMO)).json()
    note = next(n for n in notes["items"] if n["job_id"] == rohit_job["id"])
    assert note["title"].startswith("Rohit's Birthday is") and note["link"].startswith("/app/wishes/new?type=birthday")
    assert notes["unread"] >= 1
    after = await job_row(rohit_job["id"])
    assert after.status == "scheduled" and after.next_run_at > run_at and after.locked_by is None
    # Editing it in Flow isn't allowed: it follows the occasion.
    assert (await client.post(f"/api/v1/flow/jobs/{rohit_job['id']}/cancel", headers=DEMO)).status_code == 409


async def test_occasion_edit_and_delete_keep_reminder_in_step(client):
    r = await client.post("/api/v1/occasions", headers=DEMO, json={
        "kind": "custom", "title": "Plant the garden", "date": {"year": 2031, "month": 4, "day": 2},
        "recurrence": "none", "reminder_offsets_days": [1]})
    occ = r.json()
    jobs = (await client.get("/api/v1/flow/jobs", params={"kind": "occasion_reminder"}, headers=DEMO)).json()
    job = next(j for j in jobs if j["occasion_id"] == occ["id"])
    assert job["next_occurrence_date"] == "2031-04-02" and job["next_run_at"].startswith("2031-04-01")
    await client.patch(f"/api/v1/occasions/{occ['id']}", headers=DEMO,
                       json={"version": occ["version"], "reminder_offsets_days": []})
    assert (await job_row(job["id"])).status == "cancelled"
    await client.delete(f"/api/v1/occasions/{occ['id']}", headers=DEMO)
    assert await job_row(job["id"]) is None


async def test_missed_reminder_expires_instead_of_arriving_late(client):
    r = await client.post("/api/v1/flow/jobs", headers=DEMO, json={
        "kind": "custom_reminder", "title": "Call Amma", "start_date": tomorrow(), "local_time": "18:00"})
    assert r.status_code == 201, r.text
    job = r.json()
    run_at = datetime.fromisoformat(job["next_run_at"])
    await dispatch(run_at + timedelta(hours=13))
    [d] = await deliveries(job["id"])
    assert d.status == "expired" and d.error_code == "missed"
    assert (await job_row(job["id"])).status == "expired"


async def test_diary_reminders_respect_the_switch_and_carry_no_diary_text(client):
    r = await client.post("/api/v1/flow/jobs", headers=DEMO, json={
        "kind": "journal_reminder", "start_date": date.today().isoformat(), "local_time": "21:00",
        "recurrence": "daily"})
    job = r.json()
    run_at = datetime.fromisoformat(job["next_run_at"])
    await dispatch(run_at)
    [d] = await deliveries(job["id"])
    assert d.status == "cancelled" and d.error_code == "turned_off"  # diary reminders are off by default
    prefs = (await client.get("/api/v1/me/preferences", headers=DEMO)).json()
    prefs["notifications"]["journal_reminders"] = True
    await client.patch("/api/v1/me/preferences", headers=DEMO, json={"notifications": prefs["notifications"]})
    nxt = await job_row(job["id"])
    await dispatch(nxt.next_run_at.replace(tzinfo=UTC) if nxt.next_run_at.tzinfo is None else nxt.next_run_at)
    note = (await client.get("/api/v1/notifications", headers=DEMO)).json()["items"][0]
    assert note["kind"] == "journal_reminder" and note["title"] == "A moment to write, if you'd like"
    assert "Small things" not in json.dumps(note) and "streak" not in json.dumps(note).lower()
    # Once is never possible for a diary reminder.
    bad = await client.post("/api/v1/flow/jobs", headers=DEMO, json={
        "kind": "journal_reminder", "start_date": tomorrow(), "recurrence": "none"})
    assert bad.status_code == 422


async def test_timezone_change_moves_reminders_to_yourself(client):
    job = (await client.post("/api/v1/flow/jobs", headers=DEMO, json={
        "kind": "custom_reminder", "title": "Stretch", "start_date": tomorrow(), "local_time": "09:00"})).json()
    before = datetime.fromisoformat(job["next_run_at"])
    await client.patch("/api/v1/me", headers=DEMO, json={"timezone": "Europe/London"})
    after = await job_row(job["id"])
    assert after.timezone == "Europe/London"
    assert (after.next_run_at.replace(tzinfo=UTC) - before) in (timedelta(hours=5, minutes=30), timedelta(hours=4, minutes=30))


async def test_recurring_custom_reminders_need_plus(client):
    body = {"kind": "custom_reminder", "title": "Water plants", "start_date": tomorrow(), "recurrence": "weekly"}
    r = await client.post("/api/v1/flow/jobs", headers=DEMO, json=body)
    assert r.status_code == 403 and r.json()["error"]["code"] == "plan_required"
    await make_plus()
    assert (await client.post("/api/v1/flow/jobs", headers=DEMO, json=body)).status_code == 201


# ---------------------------------------------------------------------------
# Scheduled greetings
# ---------------------------------------------------------------------------
async def test_scheduled_email_is_simulated_in_development_never_delivered(client, tmp_path):
    g = await greeting(client)
    body = {"kind": "greeting_delivery", "greeting_id": g["id"], "channel": "email",
            "recipient_address": "Rohit.Demo@LLUVIA.test", "start_date": tomorrow(), "local_time": "08:00"}
    r = await client.post("/api/v1/flow/jobs", headers=DEMO, json=body)
    assert r.status_code == 403 and "Plus" in r.json()["error"]["message"]
    await make_plus()
    channels_info = (await client.get("/api/v1/flow/channels", headers=DEMO)).json()
    assert channels_info["email"] == {"available": True, "simulated": True, "reason": None}
    r = await client.post("/api/v1/flow/jobs", headers={**DEMO, "Idempotency-Key": "sched-0001"}, json=body)
    assert r.status_code == 201, r.text
    job = r.json()
    assert job["recipient_address"] == "rohit.demo@lluvia.test" and job["status"] == "scheduled"
    replay = await client.post("/api/v1/flow/jobs", headers={**DEMO, "Idempotency-Key": "sched-0001"}, json=body)
    assert replay.json()["id"] == job["id"]
    assert len((await client.get("/api/v1/flow/jobs", params={"kind": "greeting_delivery"}, headers=DEMO)).json()) == 1
    # A scheduled greeting can't be deleted out from under its schedule.
    assert (await client.delete(f"/api/v1/greetings/{g['id']}", headers=DEMO)).status_code == 409

    run_at = datetime.fromisoformat(job["next_run_at"])
    await dispatch(run_at)
    await dispatch(run_at)  # a second pass for the same time does nothing
    [d] = await deliveries(job["id"])
    assert d.status == "submitted" and d.simulated and d.provider == "dev-outbox" and d.delivered_at is None
    outbox = Path(os.environ["DEV_OUTBOX_DIR"])
    sent = json.loads((outbox / f"{d.provider_message_id}.json").read_text(encoding="utf-8"))
    assert sent["simulated"] and sent["to"] == "rohit.demo@lluvia.test"
    assert "Ananya" in sent["subject"] and "List-Unsubscribe" in sent["headers"]
    html = (outbox / f"{d.provider_message_id}.html").read_text(encoding="utf-8")
    assert "on their behalf" in html and "Happy birthday, Rohit!" in html
    assert (await job_row(job["id"])).status == "submitted"
    ent = (await client.get("/api/v1/me/entitlements", headers=DEMO)).json()
    assert ent["deliveries_this_month"] == {"used": 1, "limit": 60}
    history = (await client.get(f"/api/v1/flow/jobs/{job['id']}", headers=DEMO)).json()
    assert history["deliveries"][0]["simulated"] is True


async def test_transient_failures_retry_with_backoff_then_succeed(client, monkeypatch):
    await make_plus()
    g = await greeting(client)
    job = (await client.post("/api/v1/flow/jobs", headers=DEMO, json={
        "kind": "greeting_delivery", "greeting_id": g["id"], "channel": "email",
        "recipient_address": "kabir.demo@lluvia.test", "start_date": tomorrow()})).json()
    calls = []

    class Flaky:
        name, simulated = "resend", False

        async def send(self, msg):
            calls.append(msg.idempotency_key)
            if len(calls) < 3:
                raise SendError("email_http_503", "busy", True)
            return SendResult(provider="resend", message_id="re_123")

    monkeypatch.setattr(channels, "email_adapter", lambda settings=None: Flaky())
    run_at = datetime.fromisoformat(job["next_run_at"])
    await dispatch(run_at)
    [d] = await deliveries(job["id"])
    assert d.status == "queued" and d.attempts == 1
    assert d.next_attempt_at.replace(tzinfo=UTC) == run_at + timedelta(seconds=60)
    assert (await job_row(job["id"])).status == "queued"
    await dispatch(run_at + timedelta(seconds=61))
    await dispatch(run_at + timedelta(seconds=61 + 300))
    [d] = await deliveries(job["id"])
    assert d.status == "submitted" and d.attempts == 3 and d.provider_message_id == "re_123"
    assert len(set(calls)) == 1  # the same idempotency key every time: the provider won't send twice
    async with session_scope() as s:
        outcomes = (await s.scalars(select(DeliveryAttempt.outcome).where(DeliveryAttempt.delivery_id == d.id)
                                    .order_by(DeliveryAttempt.attempt_no))).all()
    assert outcomes == ["retry", "retry", "submitted"]
    assert (await job_row(job["id"])).status == "submitted"
    ent = (await client.get("/api/v1/me/entitlements", headers=DEMO)).json()
    assert ent["deliveries_this_month"]["used"] == 1  # charged once across retries


async def test_permanent_failure_notifies_and_refunds(client, monkeypatch):
    await make_plus()
    g = await greeting(client)
    job = (await client.post("/api/v1/flow/jobs", headers=DEMO, json={
        "kind": "greeting_delivery", "greeting_id": g["id"], "channel": "email",
        "recipient_address": "kabir.demo@lluvia.test", "start_date": tomorrow()})).json()

    class Rejects:
        name, simulated = "resend", False

        async def send(self, msg):
            raise SendError("email_rejected_422", "The email service rejected this message.", False)

    monkeypatch.setattr(channels, "email_adapter", lambda settings=None: Rejects())
    await dispatch(datetime.fromisoformat(job["next_run_at"]))
    [d] = await deliveries(job["id"])
    assert d.status == "failed" and d.attempts == 1
    note = (await client.get("/api/v1/notifications", headers=DEMO)).json()["items"][0]
    assert note["kind"] == "delivery_update" and note["title"].startswith("Couldn't send your greeting")
    assert (await client.get("/api/v1/me/entitlements", headers=DEMO)).json()["deliveries_this_month"]["used"] == 0
    assert (await job_row(job["id"])).status == "failed"


async def test_cancel_stops_delivery(client):
    await make_plus()
    g = await greeting(client)
    job = (await client.post("/api/v1/flow/jobs", headers=DEMO, json={
        "kind": "greeting_delivery", "greeting_id": g["id"], "channel": "email",
        "recipient_address": "kabir.demo@lluvia.test", "start_date": tomorrow()})).json()
    r = await client.post(f"/api/v1/flow/jobs/{job['id']}/cancel", headers=DEMO)
    assert r.json()["status"] == "cancelled" and r.json()["next_run_at"] is None
    await dispatch(datetime.fromisoformat(job["next_run_at"]) + timedelta(minutes=1))
    assert await deliveries(job["id"]) == []
    assert (await client.delete(f"/api/v1/flow/jobs/{job['id']}", headers=DEMO)).status_code == 204
    assert (await client.get(f"/api/v1/flow/jobs/{job['id']}", headers=OTHER)).status_code == 404


async def test_recurring_greetings_need_approval_each_time(client):
    await make_plus()
    g = await greeting(client)
    job = (await client.post("/api/v1/flow/jobs", headers=DEMO, json={
        "kind": "greeting_delivery", "greeting_id": g["id"], "channel": "email", "recurrence": "yearly",
        "recipient_address": "kabir.demo@lluvia.test", "start_date": tomorrow()})).json()
    assert job["requires_approval"] and job["status"] == "approval_required"
    run_at = datetime.fromisoformat(job["next_run_at"])
    # Three days before: an approval request.
    await dispatch(run_at - timedelta(days=2))
    notes = (await client.get("/api/v1/notifications", headers=DEMO)).json()["items"]
    assert notes[0]["kind"] == "approval_request"
    # Not approved by its time: not sent.
    await dispatch(run_at)
    [d] = await deliveries(job["id"])
    assert d.status == "expired" and d.error_code == "not_approved"
    nxt = await job_row(job["id"])
    assert nxt.status == "approval_required" and nxt.next_run_at.year == run_at.year + 1
    # Approved: next year's goes out, and the following one asks again.
    assert (await client.post(f"/api/v1/flow/jobs/{job['id']}/approve", headers=DEMO)).json()["status"] == "scheduled"
    next_at = nxt.next_run_at if nxt.next_run_at.tzinfo else nxt.next_run_at.replace(tzinfo=UTC)
    await dispatch(next_at)
    ds = await deliveries(job["id"])
    assert ds[-1].status == "submitted"
    assert (await job_row(job["id"])).status == "approval_required"


async def test_delivery_rechecks_plan_at_send_time(client):
    await make_plus()
    g = await greeting(client)
    job = (await client.post("/api/v1/flow/jobs", headers=DEMO, json={
        "kind": "greeting_delivery", "greeting_id": g["id"], "channel": "email",
        "recipient_address": "kabir.demo@lluvia.test", "start_date": tomorrow()})).json()
    async with session_scope() as s:
        sub = await s.scalar(select(Subscription).where(Subscription.user_id == DEMO_USER_ID))
        sub.status = "expired"
        await s.commit()
    await dispatch(datetime.fromisoformat(job["next_run_at"]))
    [d] = await deliveries(job["id"])
    assert d.status == "failed" and d.error_code == "plan_inactive"


# ---------------------------------------------------------------------------
# Opt-out, consent, webhooks
# ---------------------------------------------------------------------------
async def test_unsubscribe_link_blocks_future_email(client):
    await make_plus()
    token = channels.sign_unsubscribe("email", "Kabir.Demo@lluvia.test")
    info = (await client.get("/api/v1/public/unsubscribe", params={"t": token})).json()
    assert info == {"channel": "email", "address_hint": "k•••@lluvia.test", "unsubscribed": False}
    assert (await client.get("/api/v1/public/unsubscribe", params={"t": token + "x"})).status_code == 404
    r = await client.post("/api/v1/public/unsubscribe", params={"t": token})  # RFC 8058 one-click
    assert r.json()["unsubscribed"] is True
    g = await greeting(client)
    r = await client.post("/api/v1/flow/jobs", headers=DEMO, json={
        "kind": "greeting_delivery", "greeting_id": g["id"], "channel": "email",
        "recipient_address": "kabir.demo@lluvia.test", "start_date": tomorrow()})
    assert r.status_code == 409 and r.json()["error"]["code"] == "recipient_opted_out"


async def test_whatsapp_needs_recipient_consent_from_their_own_number(client, monkeypatch):
    await make_plus()
    contact = (await client.get("/api/v1/contacts", params={"q": "Rohit"}, headers=DEMO)).json()["items"][0]
    g = await greeting(client)
    sched = {"kind": "greeting_delivery", "greeting_id": g["id"], "channel": "whatsapp",
             "recipient_address": "+91 98000 00001", "start_date": tomorrow(), "contact_id": contact["id"]}
    r = await client.post("/api/v1/flow/jobs", headers=DEMO, json=sched)
    assert r.status_code == 409 and r.json()["error"]["code"] == "consent_required"

    link = (await client.post("/api/v1/flow/consents", headers=DEMO,
                              json={"contact_id": contact["id"], "phone": "+919800000001"})).json()
    assert "LLUVIA's business number, not my own" in link["share_text"]
    token = link["link"].rsplit("/", 1)[1]

    # With a real WhatsApp sender configured, clicking the link isn't enough: the code must come from the number.
    monkeypatch.setenv("WHATSAPP_ACCESS_TOKEN", "t")
    monkeypatch.setenv("WHATSAPP_PHONE_NUMBER_ID", "1")
    monkeypatch.setenv("WHATSAPP_TEMPLATE_NAME", "greeting")
    monkeypatch.setenv("WHATSAPP_BUSINESS_NUMBER", "919000000000")
    monkeypatch.setenv("WHATSAPP_APP_SECRET", "app-secret")
    get_settings.cache_clear()
    page = (await client.get(f"/api/v1/public/consents/{token}")).json()
    assert page["sender_name"] == "Ananya" and page["phone_hint"] == "•••• 01"
    assert page["confirm_method"] == "whatsapp_message" and page["whatsapp_link"].startswith("https://wa.me/919000000000")
    r = await client.post(f"/api/v1/public/consents/{token}", json={"decision": "grant"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "confirm_on_whatsapp"

    async def inbound(phone: str, text: str, msg_id: str):
        payload = json.dumps({"entry": [{"changes": [{"value": {"messages": [
            {"id": msg_id, "from": phone, "text": {"body": text}}]}}]}]}).encode()
        sig = "sha256=" + hmac.new(b"app-secret", payload, hashlib.sha256).hexdigest()
        return await client.post("/api/v1/webhooks/whatsapp", content=payload,
                                 headers={"X-Hub-Signature-256": sig, "Content-Type": "application/json"})

    assert (await client.post("/api/v1/webhooks/whatsapp", content=b"{}",
                              headers={"X-Hub-Signature-256": "sha256=bad"})).status_code == 401
    await inbound("919811111111", f"JOIN {page['code']}", "m1")  # the right code from the wrong number
    consents = (await client.get("/api/v1/flow/consents", headers=DEMO)).json()
    assert consents[0]["status"] == "pending"
    await inbound("919800000001", f"join {page['code'].lower()}", "m2")
    await inbound("919800000001", f"join {page['code'].lower()}", "m2")  # a redelivered webhook is ignored
    consents = (await client.get("/api/v1/flow/consents", headers=DEMO)).json()
    assert consents[0]["status"] == "granted"

    monkeypatch.delenv("WHATSAPP_ACCESS_TOKEN")
    get_settings.cache_clear()  # back to the development simulation for sending
    r = await client.post("/api/v1/flow/jobs", headers=DEMO, json=sched)
    assert r.status_code == 201, r.text
    job = r.json()
    await dispatch(datetime.fromisoformat(job["next_run_at"]))
    [d] = await deliveries(job["id"])
    assert d.status == "submitted" and d.simulated and d.provider == "dev-whatsapp"

    # STOP from the recipient revokes consent, opts the number out and cancels what's scheduled.
    monkeypatch.setenv("WHATSAPP_ACCESS_TOKEN", "t")
    get_settings.cache_clear()
    job2 = None
    async with session_scope() as s:
        j = await s.get(ScheduledJob, uuid.UUID(job["id"]))
        j.status, j.next_run_at = "scheduled", datetime.now(UTC) + timedelta(days=3)
        await s.commit()
        job2 = j.id
    await inbound("919800000001", "STOP", "m3")
    assert (await client.get("/api/v1/flow/consents", headers=DEMO)).json()[0]["status"] == "revoked"
    assert (await job_row(job2)).status == "cancelled"
    async with session_scope() as s:
        assert await channels.is_opted_out(s, "whatsapp", "+919800000001")


async def test_dev_consent_page_and_decline(client):
    contact = (await client.get("/api/v1/contacts", params={"q": "Amma"}, headers=DEMO)).json()["items"][0]
    link = (await client.post("/api/v1/flow/consents", headers=DEMO,
                              json={"contact_id": contact["id"], "phone": "+919800000003"})).json()
    token = link["link"].rsplit("/", 1)[1]
    page = (await client.get(f"/api/v1/public/consents/{token}")).json()
    assert page["confirm_method"] == "page" and page["code"] is None
    assert (await client.post(f"/api/v1/public/consents/{token}", json={"decision": "decline"})).json()["status"] == "declined"
    assert (await client.get("/api/v1/public/consents/not-a-real-token")).status_code == 404


async def test_resend_webhook_marks_delivered_and_bounces_opt_out(client, monkeypatch):
    await make_plus()
    secret = "whsec_" + base64.b64encode(b"0123456789abcdef0123456789abcdef").decode()
    monkeypatch.setenv("RESEND_WEBHOOK_SECRET", secret)
    get_settings.cache_clear()
    g = await greeting(client)
    job = (await client.post("/api/v1/flow/jobs", headers=DEMO, json={
        "kind": "greeting_delivery", "greeting_id": g["id"], "channel": "email",
        "recipient_address": "kabir.demo@lluvia.test", "start_date": tomorrow()})).json()

    class Ok:
        name, simulated = "resend", False

        async def send(self, msg):
            return SendResult(provider="resend", message_id="re_abc")

    monkeypatch.setattr(channels, "email_adapter", lambda settings=None: Ok())
    await dispatch(datetime.fromisoformat(job["next_run_at"]))

    def signed(event: dict, msg_id: str) -> tuple[bytes, dict]:
        body = json.dumps(event).encode()
        ts = str(int(_time.time()))
        key = base64.b64decode(secret.split("_", 1)[1])
        sig = base64.b64encode(hmac.new(key, f"{msg_id}.{ts}.".encode() + body, hashlib.sha256).digest()).decode()
        return body, {"svix-id": msg_id, "svix-timestamp": ts, "svix-signature": f"v1,{sig}"}

    body, headers = signed({"type": "email.delivered", "data": {"email_id": "re_abc"}}, "evt_1")
    assert (await client.post("/api/v1/webhooks/resend", content=body, headers={**headers, "svix-signature": "v1,AAAA"})).status_code == 401
    assert (await client.post("/api/v1/webhooks/resend", content=body, headers=headers)).status_code == 204
    [d] = await deliveries(job["id"])
    assert d.status == "delivered" and d.delivered_at is not None
    assert (await job_row(job["id"])).status == "delivered"

    body, headers = signed({"type": "email.bounced", "data": {"email_id": "re_abc", "to": ["kabir.demo@lluvia.test"]}},
                           "evt_2")
    await client.post("/api/v1/webhooks/resend", content=body, headers=headers)
    [d] = await deliveries(job["id"])
    assert d.status == "failed"
    async with session_scope() as s:
        assert await channels.is_opted_out(s, "email", "kabir.demo@lluvia.test")


async def test_scheduler_tick_endpoint_is_secret_protected(client, monkeypatch):
    assert (await client.post("/api/v1/internal/flow/tick")).status_code == 404
    monkeypatch.setenv("FLOW_TICK_SECRET", "tick-secret-123")
    get_settings.cache_clear()
    assert (await client.post("/api/v1/internal/flow/tick", headers={"Authorization": "Bearer nope"})).status_code == 401
    r = await client.post("/api/v1/internal/flow/tick", headers={"Authorization": "Bearer tick-secret-123"})
    assert r.status_code == 200 and "ran" in r.json()


async def test_notifications_read_and_push_tokens(client):
    await client.post("/api/v1/flow/jobs", headers=DEMO, json={
        "kind": "custom_reminder", "title": "Ping", "start_date": tomorrow(), "local_time": "07:00"})
    jobs = (await client.get("/api/v1/flow/jobs", params={"kind": "custom_reminder"}, headers=DEMO)).json()
    await dispatch(datetime.fromisoformat(jobs[0]["next_run_at"]))
    page = (await client.get("/api/v1/notifications", headers=DEMO)).json()
    assert page["unread"] == 1
    n = page["items"][0]
    assert (await client.post(f"/api/v1/notifications/{n['id']}/read", headers=OTHER)).status_code == 404
    assert (await client.post(f"/api/v1/notifications/{n['id']}/read", headers=DEMO)).json()["read_at"]
    assert (await client.get("/api/v1/notifications", headers=DEMO)).json()["unread"] == 0

    device = (await client.post("/api/v1/devices", headers=DEMO, json={"platform": "android", "device_name": "Pixel"})).json()
    bad = await client.put(f"/api/v1/devices/{device['id']}/push-token", headers=DEMO, json={"token": "not-a-token-123"})
    assert bad.status_code == 422
    ok = await client.put(f"/api/v1/devices/{device['id']}/push-token", headers=DEMO,
                          json={"token": "ExponentPushToken[abcdefghij]"})
    assert ok.status_code == 204
    assert (await client.put(f"/api/v1/devices/{device['id']}/push-token", headers=OTHER,
                             json={"token": "ExponentPushToken[abcdefghij]"})).status_code == 404


async def test_rls_style_isolation_for_flow(client):
    job = (await client.post("/api/v1/flow/jobs", headers=DEMO, json={
        "kind": "custom_reminder", "title": "Mine", "start_date": tomorrow()})).json()
    assert (await client.get("/api/v1/flow/jobs", headers=OTHER)).json() == []
    assert (await client.patch(f"/api/v1/flow/jobs/{job['id']}", headers=OTHER,
                               json={"version": job["version"], "title": "x"})).status_code == 404
    r = await client.patch(f"/api/v1/flow/jobs/{job['id']}", headers=DEMO,
                           json={"version": job["version"], "local_time": "10:15"})
    assert r.status_code == 200 and r.json()["local_time"] == "10:15:00"
    assert datetime.fromisoformat(r.json()["next_run_at"]) > datetime.fromisoformat(job["next_run_at"])


@pytest.mark.parametrize("past", [True])
async def test_past_times_are_refused(client, past):
    r = await client.post("/api/v1/flow/jobs", headers=DEMO, json={
        "kind": "custom_reminder", "title": "Late", "start_date": "2020-01-01"})
    assert r.status_code == 422 and "already passed" in r.json()["error"]["message"]
