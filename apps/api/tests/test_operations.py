"""Phase 9: HTTP protections, abuse reports and takedowns, privacy-preserving admin, monitoring, worker heartbeat."""

import json
import uuid

from sqlalchemy import select

from app.core.config import get_settings
from app.core.db import session_scope
from app.core.middleware import SlidingWindow
from app.dev_seed import DEMO_USER_ID
from app.models import AbuseReport, AuditLog, Notification, StaffRole, SurprisePage, WorkerHeartbeat
from tests.conftest import auth
from tests.test_intelligence import new_entry

DEMO = auth(DEMO_USER_ID)
STAFF_ID = uuid.UUID("22222222-2222-4222-8222-222222222222")
STAFF = auth(STAFF_ID)
API = "/api/v1"
DEMO_PAGE = "demo-rohit-birthday-surprise"


async def make_staff(client, role="support"):
    await client.get(f"{API}/me", headers=STAFF)  # creates the profile
    async with session_scope() as s:
        row = await s.get(StaffRole, STAFF_ID)
        if row is None:
            s.add(StaffRole(user_id=STAFF_ID, role=role))
        else:
            row.role = role
        await s.commit()


# ---------------------------------------------------------------------------
# HTTP protections
# ---------------------------------------------------------------------------
async def test_security_headers_and_request_ids(client):
    r = await client.get(f"{API}/me", headers=DEMO)
    h = r.headers
    assert len(h["x-request-id"]) == 32
    assert h["x-content-type-options"] == "nosniff" and h["x-frame-options"] == "DENY"
    assert h["referrer-policy"] == "no-referrer" and h["cache-control"] == "no-store"
    r = await client.get(f"{API}/me", headers={**DEMO, "X-Request-ID": "support-ticket-1234"})
    assert r.headers["x-request-id"] == "support-ticket-1234"                        # traceable
    r = await client.get(f"{API}/me", headers={**DEMO, "X-Request-ID": "<script>alert(1)</script>"})
    assert r.headers["x-request-id"] != "<script>alert(1)</script>"                  # not reflected
    assert (await client.get("/healthz")).headers["x-request-id"]


def test_production_refuses_unsafe_configuration():
    import pytest
    from pydantic import ValidationError

    from app.core.config import Settings
    from tests.conftest import PROD_SETTINGS
    off = dict(auth_dev_bypass=False, dev_auto_seed=False, _env_file=None)
    with pytest.raises(ValidationError) as e:
        Settings(app_env="production", database_url="sqlite+aiosqlite:///x.db", media_signing_secret="",
                 link_signing_secret="", **off)
    msg = str(e.value)
    assert "SQLite" in msg and "MEDIA_SIGNING_SECRET" in msg and "LINK_SIGNING_SECRET" in msg
    with pytest.raises(ValidationError):
        Settings(app_env="staging", **{**PROD_SETTINGS, "cors_origins": "http://app.example"}, **off)
    assert Settings(app_env="production", **PROD_SETTINGS, **off).app_env == "production"


def test_client_address_cannot_be_forged_through_forwarded_headers(monkeypatch):
    from starlette.requests import Request

    from app.core.middleware import client_ip

    def req(xff: str | None):
        headers = [(b"x-forwarded-for", xff.encode())] if xff is not None else []
        return Request({"type": "http", "headers": headers, "client": ("10.0.0.9", 1234)})

    assert client_ip(req("6.6.6.6, 203.0.113.7")) == "10.0.0.9"          # dev: header ignored
    monkeypatch.setattr(get_settings(), "forwarded_hops", 1)
    assert client_ip(req("6.6.6.6, 203.0.113.7")) == "203.0.113.7"       # the entry our proxy appended
    assert client_ip(req("203.0.113.7")) == "203.0.113.7"
    assert client_ip(req(None)) == "10.0.0.9"
    monkeypatch.setattr(get_settings(), "forwarded_hops", 2)              # e.g. a load balancer in front
    assert client_ip(req("6.6.6.6, 203.0.113.7, 35.191.0.1")) == "203.0.113.7"


def test_sliding_window_limits_and_recovers():
    w = SlidingWindow()
    assert all(w.allow("u:a", 3, now=100 + i)[0] for i in range(3))
    ok, retry = w.allow("u:a", 3, now=103)
    assert not ok and 1 <= retry <= 60
    assert w.allow("u:b", 3, now=103)[0]                                             # per caller
    assert w.allow("u:a", 3, now=161)[0]                                             # window slides


async def test_rate_limit_returns_429_with_retry_after(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "rate_limit_per_minute", 2)
    from app.core import middleware
    monkeypatch.setattr(middleware, "limiter", SlidingWindow())
    assert (await client.get(f"{API}/me", headers=DEMO)).status_code == 200
    assert (await client.get(f"{API}/me", headers=DEMO)).status_code == 200
    r = await client.get(f"{API}/me", headers=DEMO)
    assert r.status_code == 429 and int(r.headers["retry-after"]) >= 1
    assert r.json()["error"]["code"] == "rate_limited"
    assert (await client.get(f"{API}/health")).status_code == 200                    # health is exempt


# ---------------------------------------------------------------------------
# Abuse reports and takedowns
# ---------------------------------------------------------------------------
async def test_report_takedown_and_restore(client):
    r = await client.post(f"{API}/public/reports", json={"target_type": "surprise_page", "ref": DEMO_PAGE,
                                                          "reason": "harassment", "details": "Mean words"})
    assert r.status_code == 201 and "isn't told who reported" in r.json()["message"]
    assert (await client.post(f"{API}/public/reports", json={"target_type": "surprise_page", "ref": "no-such-page-here",
                                                              "reason": "spam"})).status_code == 404
    assert (await client.post(f"{API}/public/reports", json={"target_type": "surprise_page", "ref": DEMO_PAGE,
                                                              "reason": "because"})).status_code == 422

    # Not staff: the admin area looks like it doesn't exist.
    assert (await client.get(f"{API}/admin/reports", headers=DEMO)).status_code == 404
    await make_staff(client)
    reports = (await client.get(f"{API}/admin/reports", headers=STAFF)).json()
    assert len(reports) == 1 and reports[0]["reason"] == "harassment" and reports[0]["public_url"].endswith(DEMO_PAGE)
    rid = reports[0]["id"]

    r = await client.post(f"{API}/admin/reports/{rid}/resolve", headers=STAFF, json={"action": "takedown", "note": "Confirmed"})
    assert r.json()["status"] == "actioned"
    assert (await client.get(f"{API}/public/s/{DEMO_PAGE}")).status_code == 404       # gone for everyone
    async with session_scope() as s:
        page = await s.scalar(select(SurprisePage).where(SurprisePage.public_slug == DEMO_PAGE))
        page_id = page.id
        n = await s.scalar(select(Notification).where(Notification.owner_id == DEMO_USER_ID,
                                                      Notification.title == "Something you shared was taken down"))
        assert n is not None and "harass" not in n.body.lower()                      # no reporter details
        audit = await s.scalar(select(AuditLog).where(AuditLog.action == "admin.report_takedown"))
        assert audit.actor_id == STAFF_ID
    r = await client.post(f"{API}/moments/{page_id}/publish", headers=DEMO)
    assert r.status_code == 403 and r.json()["error"]["code"] == "taken_down"        # owner can't undo it

    # Report is closed; restoring lifts the block (the owner then republishes).
    assert (await client.get(f"{API}/admin/reports", headers=STAFF)).json() == []
    await client.post(f"{API}/admin/reports/{rid}/resolve", headers=STAFF, json={"action": "restore"})
    async with session_scope() as s:
        assert (await s.get(SurprisePage, page_id)).taken_down_at is None


async def test_report_honeypot_and_rate_limit(client):
    r = await client.post(f"{API}/public/reports", json={"target_type": "surprise_page", "ref": DEMO_PAGE,
                                                          "reason": "spam", "website": "http://spam"})
    assert r.status_code == 201
    for _ in range(5):
        await client.post(f"{API}/public/reports", json={"target_type": "surprise_page", "ref": DEMO_PAGE, "reason": "spam"})
    r = await client.post(f"{API}/public/reports", json={"target_type": "surprise_page", "ref": DEMO_PAGE, "reason": "spam"})
    assert r.status_code == 429
    async with session_scope() as s:
        assert len((await s.scalars(select(AbuseReport))).all()) == 5                # honeypot stored nothing


# ---------------------------------------------------------------------------
# Admin: aggregates and metadata, never content
# ---------------------------------------------------------------------------
async def test_admin_sees_metadata_not_content_and_views_are_audited(client):
    secret = "my private diary line about the hospital"
    await new_entry(client, secret, title="Private")
    await client.post(f"{API}/memories", headers=DEMO, json={"title": "Secret memory title", "body": "secret memory body"})
    await make_staff(client)

    texts = []
    for path in ("overview", "providers", "jobs", "users", f"users/{DEMO_USER_ID}", "subscriptions", "reports?status=all",
                 "feature-flags", "templates", "audit"):
        r = await client.get(f"{API}/admin/{path}", headers=STAFF)
        assert r.status_code == 200, (path, r.text)
        texts.append(r.text)
    everything = "\n".join(texts)
    for leaked in (secret, "Secret memory title", "secret memory body", "hospital"):
        assert leaked not in everything
    detail = json.loads(texts[4])
    assert detail["counts"]["diary_entries"] >= 1 and detail["plan"] == "free"
    overview = json.loads(texts[0])
    assert overview["users"]["total"] >= 2 and "storage_bytes" in overview
    providers = json.loads(texts[1])
    assert providers["payments"]["razorpay"] is False and "key" not in json.dumps(providers).lower().replace("key\"", "")

    async with session_scope() as s:
        views = (await s.scalars(select(AuditLog).where(AuditLog.action == "admin.viewed_account"))).all()
        assert len(views) == 1 and views[0].target_id == str(DEMO_USER_ID) and views[0].actor_id == STAFF_ID


async def test_admin_roles_flags_and_grants(client):
    await make_staff(client, "support")
    assert (await client.put(f"{API}/admin/feature-flags/maintenance_banner", headers=STAFF,
                             json={"enabled": True})).status_code == 403
    r = await client.put(f"{API}/admin/users/{DEMO_USER_ID}/grants", headers=STAFF, json={"key": "contacts", "int_value": 400})
    assert r.status_code == 403
    await make_staff(client, "admin")
    flags = {f["key"]: f["enabled"] for f in (await client.get(f"{API}/admin/feature-flags", headers=STAFF)).json()}
    assert flags.get("public_reports") is True
    await client.put(f"{API}/admin/feature-flags/public_reports", headers=STAFF, json={"enabled": False})
    r = await client.post(f"{API}/public/reports", json={"target_type": "surprise_page", "ref": DEMO_PAGE, "reason": "spam"})
    assert r.status_code == 503
    r = await client.put(f"{API}/admin/users/{DEMO_USER_ID}/grants", headers=STAFF,
                         json={"key": "contacts", "int_value": 400, "note": "Goodwill after outage"})
    assert r.status_code == 200
    ents = (await client.get(f"{API}/me/entitlements", headers=DEMO)).json()
    assert ents["contacts"]["limit"] == 400
    assert (await client.delete(f"{API}/admin/users/{DEMO_USER_ID}/grants/contacts", headers=STAFF)).status_code == 204
    actions = [a["action"] for a in (await client.get(f"{API}/admin/audit?action=admin", headers=STAFF)).json()]
    assert {"admin.set_feature_flag", "admin.granted_entitlement", "admin.revoked_entitlement"} <= set(actions)


# ---------------------------------------------------------------------------
# Monitoring
# ---------------------------------------------------------------------------
async def test_readiness_metrics_and_worker_heartbeat(client, monkeypatch):
    r = await client.get(f"{API}/internal/ready")
    assert r.status_code == 200 and r.json()["checks"] == {"database": "ok", "worker": "never_reported"}
    from app import worker
    assert await worker.run_once("prune_operations") is True
    async with session_scope() as s:
        beat = await s.scalar(select(WorkerHeartbeat))
        assert beat.last_job == "prune_operations"
    assert (await client.get(f"{API}/internal/ready")).json()["checks"]["worker"] == "ok"
    # In production a missing worker makes the service "not ready".
    monkeypatch.setattr(get_settings(), "app_env", "production")
    monkeypatch.setattr(get_settings(), "worker_stale_seconds", -1)
    assert (await client.get(f"{API}/internal/ready")).status_code == 503
    monkeypatch.setattr(get_settings(), "app_env", "development")

    assert (await client.get(f"{API}/internal/metrics")).status_code == 404          # off without a token
    monkeypatch.setattr(get_settings(), "metrics_token", "m0nitor-token-for-tests-only")
    assert (await client.get(f"{API}/internal/metrics", headers={"Authorization": "Bearer wrong"})).status_code == 401
    r = await client.get(f"{API}/internal/metrics", headers={"Authorization": "Bearer m0nitor-token-for-tests-only"})
    assert r.status_code == 200 and "lluvia_accounts" in r.text and "lluvia_worker_heartbeat_age_seconds" in r.text
    assert str(DEMO_USER_ID) not in r.text


async def test_staff_cli_grants_and_audits(client):
    from argparse import Namespace

    from app import staff
    await client.get(f"{API}/me", headers=STAFF)
    assert await staff.run(Namespace(cmd="grant", user_id=str(STAFF_ID), role="admin", by="founder")) == 0
    assert (await client.get(f"{API}/admin/me", headers=STAFF)).json() == {"role": "admin"}
    assert await staff.run(Namespace(cmd="revoke", user_id=str(STAFF_ID), by="founder")) == 0
    assert (await client.get(f"{API}/admin/me", headers=STAFF)).status_code == 404
    async with session_scope() as s:
        acts = [a.action for a in (await s.scalars(select(AuditLog).where(AuditLog.action.like("staff.%")))).all()]
        assert acts == ["staff.grant", "staff.revoke"]
