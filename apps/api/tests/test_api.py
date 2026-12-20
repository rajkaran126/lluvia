import uuid

import pytest
from pydantic import ValidationError

from app.dev_seed import DEMO_USER_ID
from tests.conftest import auth


async def test_health(client):
    res = await client.get("/api/v1/health")
    assert res.status_code == 200
    assert res.json()["database"] == "ok"


async def test_requires_auth_with_consistent_error_shape(client):
    res = await client.get("/api/v1/me")
    assert res.status_code == 401
    assert res.json() == {"error": {"code": "unauthenticated", "message": "Sign in to continue."}}


async def test_invalid_jwt_rejected(client):
    res = await client.get("/api/v1/me", headers={"Authorization": "Bearer not.a.jwt"})
    assert res.status_code == 401


async def test_new_user_is_bootstrapped_on_free_plan(client):
    user = uuid.uuid4()
    me = await client.get("/api/v1/me", headers=auth(user))
    assert me.status_code == 200
    assert me.json()["id"] == str(user)
    assert me.json()["onboarding_completed"] is False

    ent = (await client.get("/api/v1/me/entitlements", headers=auth(user))).json()
    assert ent["plan"] == "free"
    assert ent["contacts"] == {"used": 0, "limit": 25}
    assert ent["features"]["vault"] is True  # privacy features are never paywalled
    assert ent["features"]["muse"] is False


async def test_journal_ai_is_opt_in_by_default(client):
    prefs = (await client.get("/api/v1/me/preferences", headers=auth(uuid.uuid4()))).json()
    assert prefs["journal_ai_enabled"] is False
    assert prefs["hide_journal_previews"] is True
    assert prefs["notifications"]["hide_sensitive_previews"] is True


async def test_update_profile(client):
    user = uuid.uuid4()
    res = await client.patch("/api/v1/me", headers=auth(user), json={
        "display_name": "  Priya  ", "preferred_language": "kn", "timezone": "Europe/London",
        "onboarding_completed": True,
    })
    assert res.status_code == 200
    body = res.json()
    assert body["display_name"] == "Priya"
    assert body["timezone"] == "Europe/London"


@pytest.mark.parametrize("patch", [
    {"timezone": "Mars/Olympus"},
    {"preferred_language": "xx"},
    {"display_name": "   "},
    {"unexpected_field": 1},
])
async def test_update_profile_validation(client, patch):
    res = await client.patch("/api/v1/me", headers=auth(uuid.uuid4()), json=patch)
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "validation_failed"


async def test_demo_dashboard(client):
    res = await client.get("/api/v1/dashboard/summary", headers=auth(DEMO_USER_ID))
    assert res.status_code == 200
    body = res.json()
    assert body["is_demo_data"] is True
    assert body["stats"]["circle_count"] == 4
    # Kabir is 75 days out — outside the 30-day window.
    assert body["stats"]["upcoming_count"] == 3
    assert body["hero_occasion"]["title"] == "Rohit's Birthday"
    assert body["hero_occasion"]["days_until"] == 3
    days = [o["days_until"] for o in body["upcoming_occasions"]]
    assert days == sorted(days)


async def test_users_cannot_see_each_others_data(client):
    stranger = uuid.uuid4()
    body = (await client.get("/api/v1/dashboard/summary", headers=auth(stranger))).json()
    assert body["stats"]["circle_count"] == 0
    assert body["upcoming_occasions"] == []
    assert body["is_demo_data"] is False


async def test_device_lifecycle_and_isolation(client):
    owner, other = uuid.uuid4(), uuid.uuid4()
    created = await client.post("/api/v1/devices", headers=auth(owner),
                                json={"platform": "android", "device_name": "Pixel 9", "app_version": "0.1.0"})
    assert created.status_code == 201
    device_id = created.json()["id"]

    assert len((await client.get("/api/v1/devices", headers=auth(owner))).json()) == 1

    # Another account cannot revoke it, and gets the same 404 as a missing id.
    assert (await client.delete(f"/api/v1/devices/{device_id}", headers=auth(other))).status_code == 404

    assert (await client.delete(f"/api/v1/devices/{device_id}", headers=auth(owner))).status_code == 204
    assert (await client.get("/api/v1/devices", headers=auth(owner))).json() == []


async def test_account_deletion_requires_explicit_confirmation(client):
    user = uuid.uuid4()
    await client.get("/api/v1/me", headers=auth(user))
    res = await client.request("DELETE", "/api/v1/me", headers=auth(user), json={"confirm": "yes"})
    assert res.status_code == 422


async def test_account_deletion_cascades_owned_data(client):
    user = uuid.uuid4()
    await client.patch("/api/v1/me", headers=auth(user), json={"display_name": "Leaving"})
    await client.post("/api/v1/devices", headers=auth(user), json={"platform": "web", "device_name": "Chrome"})

    res = await client.request("DELETE", "/api/v1/me", headers=auth(user), json={"confirm": "DELETE MY ACCOUNT"})
    assert res.status_code == 204

    # The same identity signing in again gets a brand-new, empty account.
    me = (await client.get("/api/v1/me", headers=auth(user))).json()
    assert me["display_name"] == ""
    assert (await client.get("/api/v1/devices", headers=auth(user))).json() == []


async def test_deleting_one_account_leaves_others_intact(client):
    victim = uuid.uuid4()
    await client.get("/api/v1/me", headers=auth(victim))
    await client.request("DELETE", "/api/v1/me", headers=auth(victim), json={"confirm": "DELETE MY ACCOUNT"})
    demo = (await client.get("/api/v1/dashboard/summary", headers=auth(DEMO_USER_ID))).json()
    assert demo["stats"]["circle_count"] == 4


def test_dev_bypass_refused_in_production():
    from app.core.config import Settings

    with pytest.raises(ValidationError):
        Settings(app_env="production", auth_dev_bypass=True)


def test_api_docs_hidden_in_production(monkeypatch):
    from fastapi.testclient import TestClient

    from app.core.config import get_settings
    from app.main import create_app

    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("AUTH_DEV_BYPASS", "false")
    monkeypatch.setenv("DEV_AUTO_SEED", "false")
    from tests.conftest import PROD_SETTINGS
    for k, v in PROD_SETTINGS.items():
        monkeypatch.setenv(k.upper(), v)
    get_settings.cache_clear()
    try:
        app = create_app()
        assert app.docs_url is None and app.openapi_url is None
        # Health stays public; the docs and schema do not exist.
        with TestClient(app) as c:
            assert c.get("/api/docs").status_code == 404
            assert c.get("/api/openapi.json").status_code == 404
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()
