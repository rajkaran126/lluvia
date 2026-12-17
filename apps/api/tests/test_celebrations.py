"""Phase 6: Moments (surprise websites), voice greetings and digital gifts."""

import io
import json
import uuid
import zipfile
from datetime import date, datetime, timedelta, timezone

from PIL import Image
from sqlalchemy import select

from app.core.db import session_scope
from app.dev_seed import DEMO_USER_ID
from app.models import AIAction, MediaAsset, ScheduledJob, SurprisePage
from app.services import ai
from app.services import voice as tts
from tests.conftest import auth
from tests.test_intelligence import Capture, contact, make_plus

DEMO = auth(DEMO_USER_ID)
OTHER_ID = uuid.UUID("11111111-1111-4111-8111-111111111111")
OTHER = auth(OTHER_ID)
API = "/api/v1"
MP3 = b"ID3" + b"\x00" * 64


def png(color=(200, 30, 60)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (40, 30), color).save(buf, "PNG")
    return buf.getvalue()


def soon(**kw) -> str:
    return (datetime.now(timezone.utc) + timedelta(**kw)).isoformat()


async def new_page(client, template="birthday-classic", headers=DEMO, **fields) -> dict:
    r = await client.post(f"{API}/moments", headers=headers, json={"template_key": template, **fields})
    assert r.status_code == 201, r.text
    return r.json()


async def patch(client, page, headers=DEMO, **fields) -> dict:
    r = await client.patch(f"{API}/moments/{page['id']}", headers=headers, json={"version": page["version"], **fields})
    assert r.status_code == 200, r.text
    return r.json()


async def publish(client, page, headers=DEMO) -> dict:
    r = await client.post(f"{API}/moments/{page['id']}/publish", headers=headers)
    assert r.status_code == 200, r.text
    return r.json()["moment"]


def slug(page) -> str:
    return page["public_url"].rsplit("/", 1)[1]


# ---------------------------------------------------------------------------
# Templates and the document
# ---------------------------------------------------------------------------
async def test_templates_and_create_from_template(client):
    temps = (await client.get(f"{API}/moments/templates", headers=DEMO)).json()
    cats = {t["category"] for t in temps}
    assert {"birthday", "anniversary", "friendship", "family", "proposal", "graduation", "wedding", "festival",
            "appreciation", "custom"} <= cats
    premium = [t for t in temps if t["premium"]]
    assert premium and all(not t["available"] for t in premium) and all(t["available"] for t in temps if not t["premium"])
    r = await client.post(f"{API}/moments", headers=DEMO, json={"template_key": premium[0]["key"]})
    assert r.status_code == 403 and r.json()["error"]["code"] == "plan_required"

    rohit = await contact(client)
    page = await new_page(client, contact_id=rohit["id"])
    assert page["status"] == "draft" and page["public_url"] is None and page["contact_name"].startswith("Rohit")
    welcome = page["doc"]["components"][0]
    assert welcome["type"] == "welcome" and welcome["title"] == "Happy birthday, Rohit!"
    assert len({c["id"] for c in page["doc"]["components"]}) == len(page["doc"]["components"])

    await make_plus()
    assert all(t["available"] for t in (await client.get(f"{API}/moments/templates", headers=DEMO)).json())
    await new_page(client, premium[0]["key"], recipient_name="Asha")


async def test_document_is_structured_and_validated(client):
    page = await new_page(client)
    comps = page["doc"]["components"]
    bad = [{"id": "x", "type": "html", "html": "<script>alert(1)</script>"}]
    r = await client.patch(f"{API}/moments/{page['id']}", headers=DEMO,
                           json={"version": page["version"], "doc": {"version": 1, "components": bad}})
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_page"
    extra = [{**comps[0], "onclick": "steal()"}]
    r = await client.patch(f"{API}/moments/{page['id']}", headers=DEMO,
                           json={"version": page["version"], "doc": {"version": 1, "components": extra}})
    assert r.status_code == 422
    dup = [comps[0], {**comps[1], "id": comps[0]["id"]}]
    r = await client.patch(f"{API}/moments/{page['id']}", headers=DEMO,
                           json={"version": page["version"], "doc": {"version": 1, "components": dup}})
    assert r.status_code == 422
    quiz = {"id": "q1", "type": "quiz", "questions": [{"question": "?", "options": ["a", "b"], "answer": 3}]}
    r = await client.patch(f"{API}/moments/{page['id']}", headers=DEMO,
                           json={"version": page["version"], "doc": {"version": 1, "components": [quiz]}})
    assert r.status_code == 422
    # Text that looks like markup is stored as plain text, never interpreted.
    comps[0]["title"] = "<b>Hi</b>"
    page = await patch(client, page, doc={"version": 1, "components": comps})
    assert page["doc"]["components"][0]["title"] == "<b>Hi</b>"
    # Stale version is a conflict.
    r = await client.patch(f"{API}/moments/{page['id']}", headers=DEMO, json={"version": 1, "title": "Old"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "version_conflict"


async def test_pages_are_private_to_their_owner(client):
    page = await new_page(client)
    assert (await client.get(f"{API}/moments/{page['id']}", headers=OTHER)).status_code == 404
    assert (await client.patch(f"{API}/moments/{page['id']}", headers=OTHER, json={"version": 1})).status_code == 404
    assert (await client.post(f"{API}/moments/{page['id']}/publish", headers=OTHER)).status_code == 404
    assert (await client.delete(f"{API}/moments/{page['id']}", headers=OTHER)).status_code == 404
    assert (await client.get(f"{API}/moments", headers=OTHER)).json() == []
    # Someone else's photo can't be placed on my page.
    up = (await client.post(f"{API}/moments/photos", headers=OTHER,
                            files={"file": ("p.png", png(), "image/png")})).json()
    comps = page["doc"]["components"] + [{"id": "g", "type": "gallery", "photos": [{"asset_id": up["id"]}]}]
    r = await client.patch(f"{API}/moments/{page['id']}", headers=DEMO,
                           json={"version": page["version"], "doc": {"version": 1, "components": comps}})
    assert r.status_code == 422


# ---------------------------------------------------------------------------
# Publishing, allowance and public viewing
# ---------------------------------------------------------------------------
async def test_publish_allowance_and_public_view(client):
    rohit = await contact(client)
    page = await new_page(client, contact_id=rohit["id"])
    comps = page["doc"]["components"]
    comps.append({"id": "secret", "type": "letter", "text": "Draft only", "hidden": True})
    page = await patch(client, page, doc={"version": 1, "components": comps})

    status = (await client.get(f"{API}/moments/status", headers=DEMO)).json()
    assert status["usage"] == {"used": 0, "limit": 1}
    page = await publish(client, page)
    assert page["status"] == "published" and page["public_url"].startswith("http://localhost:3000/s/")
    assert (await client.get(f"{API}/moments/status", headers=DEMO)).json()["usage"]["used"] == 1

    r = await client.get(f"{API}/public/s/{slug(page)}")
    assert r.status_code == 200 and "noindex" in r.headers["x-robots-tag"]
    body = r.json()
    assert body["state"] == "open" and body["title"] == "A surprise for you"
    types = [c["type"] for c in body["doc"]["components"]]
    assert "letter" not in types and "Draft only" not in r.text            # hidden sections stay private
    assert rohit["id"] not in r.text and "+9198" not in r.text            # no contact data
    assert page["contact_id"] is not None and "contact_id" not in body

    # Editing the draft doesn't change the live page until it's published again, which doesn't use another credit.
    comps = page["doc"]["components"]
    comps[0]["title"] = "Changed!"
    page = await patch(client, page, doc={"version": 1, "components": comps})
    assert page["has_unpublished_changes"]
    assert "Changed!" not in (await client.get(f"{API}/public/s/{slug(page)}")).text
    page = await publish(client, page)
    assert "Changed!" in (await client.get(f"{API}/public/s/{slug(page)}")).text
    assert (await client.get(f"{API}/moments/status", headers=DEMO)).json()["usage"]["used"] == 1

    # Free plan: one new page a month.
    second = await new_page(client, "custom-blank", recipient_name="Asha")
    r = await client.post(f"{API}/moments/{second['id']}/publish", headers=DEMO)
    assert r.status_code == 409 and r.json()["error"]["code"] == "surprise_pages_limit_reached"

    # Unpublish → gone publicly; republish → same link, no extra credit.
    r = await client.post(f"{API}/moments/{page['id']}/unpublish", headers=DEMO)
    assert r.json()["status"] == "unpublished"
    assert (await client.get(f"{API}/public/s/{slug(page)}")).status_code == 404
    page = await publish(client, (await client.get(f"{API}/moments/{page['id']}", headers=DEMO)).json())
    assert (await client.get(f"{API}/public/s/{slug(page)}")).status_code == 200


async def test_publish_is_refused_until_the_page_is_complete(client):
    page = await new_page(client, "invitation")
    r = await client.post(f"{API}/moments/{page['id']}/publish", headers=DEMO)
    assert r.status_code == 422 and r.json()["error"]["code"] == "not_ready"
    assert "date and time" in r.json()["error"]["message"]
    assert (await client.get(f"{API}/moments/status", headers=DEMO)).json()["usage"]["used"] == 0


async def test_revoke_link_password_unlock_and_expiry(client):
    page = await publish(client, await new_page(client))
    old = slug(page)
    page = (await client.post(f"{API}/moments/{page['id']}/revoke-link", headers=DEMO)).json()
    assert (await client.get(f"{API}/public/s/{old}")).status_code == 404
    assert (await client.get(f"{API}/public/s/{slug(page)}")).json()["state"] == "open"

    # Password: no content without it; wrong guesses are limited.
    page = (await client.post(f"{API}/moments/{page['id']}/password", headers=DEMO, json={"password": "cake2027"})).json()
    s = slug(page)
    locked = (await client.get(f"{API}/public/s/{s}")).json()
    assert locked["state"] == "password" and locked["doc"] is None and locked["media"] == {}
    assert (await client.post(f"{API}/public/s/{s}/unlock", json={"password": "nope"})).status_code == 401
    token = (await client.post(f"{API}/public/s/{s}/unlock", json={"password": "cake2027"})).json()["access_token"]
    assert (await client.get(f"{API}/public/s/{s}", headers={"X-Moment-Access": token})).json()["state"] == "open"
    assert (await client.get(f"{API}/public/s/{s}", headers={"X-Moment-Access": token + "x"})).json()["state"] == "password"
    for _ in range(6):
        await client.post(f"{API}/public/s/{s}/unlock", json={"password": "nope"})
    r = await client.post(f"{API}/public/s/{s}/unlock", json={"password": "cake2027"})
    assert r.status_code == 429
    # Changing the password signs everyone out.
    await client.post(f"{API}/moments/{page['id']}/password", headers=DEMO, json={"password": "newpass"})
    assert (await client.get(f"{API}/public/s/{s}", headers={"X-Moment-Access": token})).json()["state"] == "password"
    page = (await client.post(f"{API}/moments/{page['id']}/password", headers=DEMO, json={"password": None})).json()
    assert not page["has_password"]

    # Scheduled unlocking and expiry.
    page = await patch(client, page, unlock_at=soon(days=2))
    body = (await client.get(f"{API}/public/s/{s}")).json()
    assert body["state"] == "locked" and body["doc"] is None and body["unlock_at"]
    page = await patch(client, page, unlock_at=None, expires_at=soon(seconds=1))
    async with session_scope() as db:
        row = await db.get(SurprisePage, uuid.UUID(page["id"]))
        row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        await db.commit()
    assert (await client.get(f"{API}/public/s/{s}")).status_code == 410
    r = await client.patch(f"{API}/moments/{page['id']}", headers=DEMO,
                           json={"version": page["version"], "unlock_at": soon(days=3), "expires_at": soon(days=2)})
    assert r.status_code == 422


async def test_messages_rsvps_and_moderation(client):
    await make_plus()
    page = await new_page(client)
    comps = page["doc"]["components"] + [
        {"id": "r1", "type": "rsvp", "title": "Coming?", "ask_guests": True, "max_guests": 2}]
    page = await publish(client, await patch(client, page, doc={"version": 1, "components": comps}))
    s = slug(page)
    wall_id = next(c["id"] for c in page["doc"]["components"] if c["type"] == "message_wall")

    r = await client.post(f"{API}/public/s/{s}/contributions",
                          json={"component_id": wall_id, "name": "Asha", "message": "Happy birthday!\x07"})
    assert r.status_code == 201 and r.json()["status"] == "pending"
    assert (await client.get(f"{API}/public/s/{s}")).json()["wall"] == []          # held until approved
    r = await client.post(f"{API}/public/s/{s}/contributions",
                          json={"component_id": "r1", "name": "Dev", "rsvp_response": "yes", "guests": 5})
    assert r.status_code == 422
    r = await client.post(f"{API}/public/s/{s}/contributions",
                          json={"component_id": "r1", "name": "Dev", "rsvp_response": "yes", "guests": 2})
    assert r.json()["status"] == "received"
    # A section that doesn't take input, or a filled honeypot.
    assert (await client.post(f"{API}/public/s/{s}/contributions",
                              json={"component_id": page["doc"]["components"][0]["id"], "name": "X",
                                    "message": "x"})).status_code == 404
    r = await client.post(f"{API}/public/s/{s}/contributions",
                          json={"component_id": wall_id, "name": "Bot", "message": "spam", "website": "http://x"})
    assert r.status_code == 201

    items = (await client.get(f"{API}/moments/{page['id']}/contributions", headers=DEMO)).json()
    assert {i["name"] for i in items} == {"Asha", "Dev"}                            # the bot's was discarded
    wall = next(i for i in items if i["kind"] == "wall")
    assert wall["message"] == "Happy birthday!"                                    # control characters removed
    rsvp = next(i for i in items if i["kind"] == "rsvp")
    assert (await client.patch(f"{API}/moments/contributions/{wall['id']}", headers=OTHER,
                               json={"status": "approved"})).status_code == 404
    assert (await client.patch(f"{API}/moments/contributions/{rsvp['id']}", headers=DEMO,
                               json={"status": "approved"})).status_code == 422     # RSVPs are never shown
    await client.patch(f"{API}/moments/contributions/{wall['id']}", headers=DEMO, json={"status": "approved"})
    shown = (await client.get(f"{API}/public/s/{s}")).json()["wall"]
    assert [w["name"] for w in shown] == ["Asha"] and "Dev" not in json.dumps(shown)
    summary = (await client.get(f"{API}/moments", headers=DEMO)).json()
    assert next(p for p in summary if p["id"] == page["id"])["rsvps"] == 1

    # Rate limit: a handful of messages per hour from one place.
    codes = [(await client.post(f"{API}/public/s/{s}/contributions",
                                json={"component_id": wall_id, "name": "A", "message": f"m{i}"})).status_code
             for i in range(6)]
    assert 429 in codes


async def test_anonymous_counts_are_opt_in_and_respect_gpc(client):
    page = await publish(client, await new_page(client))
    s = slug(page)
    await client.post(f"{API}/public/s/{s}/events", json={"kind": "view"})
    assert (await client.get(f"{API}/moments/{page['id']}/stats", headers=DEMO)).json()["totals"] == {}
    page = await patch(client, page, analytics_enabled=True)
    assert (await client.get(f"{API}/public/s/{s}")).json()["analytics_notice"] is True
    await client.post(f"{API}/public/s/{s}/events", json={"kind": "view"})
    await client.post(f"{API}/public/s/{s}/events", json={"kind": "candles"})
    await client.post(f"{API}/public/s/{s}/events", json={"kind": "view"}, headers={"Sec-GPC": "1"})
    await client.post(f"{API}/public/s/{s}/events", json={"kind": "view"}, headers={"DNT": "1"})
    stats = (await client.get(f"{API}/moments/{page['id']}/stats", headers=DEMO)).json()
    assert stats["totals"] == {"view": 1, "candles": 1}


async def test_preview_link_and_media(client):
    page = await new_page(client)
    up = (await client.post(f"{API}/moments/photos", headers=DEMO,
                            files={"file": ("p.png", png(), "image/png")})).json()
    unused = (await client.post(f"{API}/moments/photos", headers=DEMO,
                                files={"file": ("q.png", png((0, 0, 0)), "image/png")})).json()
    comps = page["doc"]["components"] + [{"id": "g", "type": "gallery", "photos": [{"asset_id": up["id"], "caption": "Us"}]}]
    page = await patch(client, page, doc={"version": 1, "components": comps})
    assert up["id"] in page["media"]
    link = (await client.post(f"{API}/moments/{page['id']}/preview-link", headers=DEMO)).json()
    token = link["url"].split("t=", 1)[1]
    pv = (await client.get(f"{API}/public/moments/preview", params={"t": token})).json()
    assert pv["preview"] is True and up["id"] in pv["media"] and unused["id"] not in pv["media"]
    assert (await client.get(f"{API}/public/moments/preview", params={"t": token[:-2] + "zz"})).status_code == 404
    page = await publish(client, page)
    pub = (await client.get(f"{API}/public/s/{slug(page)}")).json()
    assert list(pub["media"]) == [up["id"]]
    assert (await client.get(pub["media"][up["id"]]["url"].replace("http://test", ""))).status_code == 200


async def test_orphan_celebration_photos_are_purged_but_used_ones_kept(client):
    from app.worker import purge_orphan_card_images, purge_orphan_celebration_images
    page = await new_page(client)
    used = (await client.post(f"{API}/moments/photos", headers=DEMO, files={"file": ("p.png", png(), "image/png")})).json()
    orphan = (await client.post(f"{API}/moments/photos", headers=DEMO, files={"file": ("q.png", png(), "image/png")})).json()
    comps = page["doc"]["components"] + [{"id": "g", "type": "gallery", "photos": [{"asset_id": used["id"]}]}]
    await patch(client, page, doc={"version": 1, "components": comps})
    later = datetime.now(timezone.utc) + timedelta(days=2)
    async with session_scope() as db:
        assert await purge_orphan_card_images(db, later) == 0       # card cleanup leaves celebration media alone
    async with session_scope() as db:
        assert await purge_orphan_celebration_images(db, later) == 1
    async with session_scope() as db:
        assert await db.get(MediaAsset, uuid.UUID(used["id"])) is not None
        assert await db.get(MediaAsset, uuid.UUID(orphan["id"])) is None


async def test_seeded_demo_page_is_public_and_labelled(client):
    r = await client.get(f"{API}/public/s/demo-rohit-birthday-surprise")
    assert r.status_code == 200 and r.json()["title"] == "A birthday surprise (Demo)"


# ---------------------------------------------------------------------------
# Voice greetings
# ---------------------------------------------------------------------------
async def test_voice_is_plus_and_tts_reports_unavailable_without_a_key(client):
    st = (await client.get(f"{API}/voice/status", headers=DEMO)).json()
    assert st["on_plan"] is False and st["tts_available"] is False
    r = await client.post(f"{API}/voice/upload", headers=DEMO, data={"title": "Hi"},
                          files={"file": ("a.mp3", MP3, "audio/mpeg")})
    assert r.status_code == 403
    await make_plus()
    r = await client.post(f"{API}/voice/tts", headers=DEMO,
                          json={"title": "Hi", "text": "Happy birthday", "language": "en"})
    assert r.status_code == 503 and r.json()["error"]["code"] == "tts_unavailable"
    assert (await client.get(f"{API}/voice/status", headers=DEMO)).json()["usage"]["used"] == 0


async def test_tts_charges_and_refunds(client, monkeypatch):
    await make_plus()
    from app.core.config import get_settings
    monkeypatch.setattr(get_settings(), "google_tts_api_key", "test-key")
    calls = []

    async def fake(text, language, voice, rate, settings=None):
        calls.append((text, language, voice, rate))
        return MP3

    monkeypatch.setattr(tts, "synthesize", fake)
    r = await client.post(f"{API}/voice/tts", headers=DEMO, json={
        "title": "For Amma", "text": "Happy birthday Amma", "language": "ta", "voice": "male", "speaking_rate": 0.9})
    assert r.status_code == 201, r.text
    clip = r.json()
    assert clip["source"] == "tts" and clip["provider"] == "google" and clip["url"] and calls[0][1] == "ta"
    assert (await client.get(f"{API}/voice/status", headers=DEMO)).json()["usage"] == {"used": 1, "limit": 30}

    async def broken(*a, **k):
        raise tts.TTSError("down")

    monkeypatch.setattr(tts, "synthesize", broken)
    r = await client.post(f"{API}/voice/tts", headers=DEMO, json={"title": "x", "text": "y", "language": "en"})
    assert r.status_code == 502
    assert (await client.get(f"{API}/voice/status", headers=DEMO)).json()["usage"]["used"] == 1   # refunded
    r = await client.post(f"{API}/voice/tts", headers=DEMO, json={"title": "x", "text": "y", "language": "xx"})
    assert r.status_code == 422


async def test_recordings_uploads_and_music_rights(client):
    await make_plus()
    r = await client.post(f"{API}/voice/upload", headers=DEMO, data={"title": "Hello", "source": "recording",
                                                                     "duration_ms": "4200"},
                          files={"file": ("a.webm", b"\x1a\x45\xdf\xa3" + b"\x00" * 40, "audio/webm")})
    assert r.status_code == 201 and r.json()["duration_ms"] == 4200
    clip = r.json()
    r = await client.post(f"{API}/voice/upload", headers=DEMO, data={"title": "Song", "kind": "music"},
                          files={"file": ("s.mp3", MP3, "audio/mpeg")})
    assert r.status_code == 422 and r.json()["error"]["code"] == "rights_required"
    r = await client.post(f"{API}/voice/upload", headers=DEMO,
                          data={"title": "Song", "kind": "music", "rights_confirmed": "true"},
                          files={"file": ("s.mp3", MP3, "audio/mpeg")})
    assert r.status_code == 201
    r = await client.post(f"{API}/voice/upload", headers=DEMO, data={"title": "Fake"},
                          files={"file": ("x.mp3", b"<html>not audio</html>", "audio/mpeg")})
    assert r.status_code == 422
    assert (await client.get(f"{API}/voice/{clip['id']}", headers=OTHER)).status_code == 404

    # In a surprise page, the public page gets a link to exactly that clip.
    page = await new_page(client)
    comps = page["doc"]["components"] + [{"id": "a", "type": "audio", "title": "Listen", "clip_id": clip["id"]}]
    page = await publish(client, await patch(client, page, doc={"version": 1, "components": comps}))
    pub = (await client.get(f"{API}/public/s/{slug(page)}")).json()
    assert pub["media"][clip["id"]]["url"]
    # Deleting the recording removes it from the live page too.
    assert (await client.delete(f"{API}/voice/{clip['id']}", headers=DEMO)).status_code == 204
    assert clip["id"] not in (await client.get(f"{API}/public/s/{slug(page)}")).json()["media"]


# ---------------------------------------------------------------------------
# Gifts
# ---------------------------------------------------------------------------
async def test_virtual_gift_share_reveal_and_history(client):
    body = {"kind": "flowers", "style": "roses", "recipient_name": "Amma", "sender_name": "Me",
            "message": "For you"}
    assert (await client.post(f"{API}/gifts/digital", headers=DEMO, json=body)).status_code == 403
    await make_plus()
    assert (await client.post(f"{API}/gifts/digital", headers=DEMO,
                              json={**body, "style": "cash"})).status_code == 422
    amma = await contact(client, "Amma")
    gift = (await client.post(f"{API}/gifts/digital", headers=DEMO, json={**body, "contact_id": amma["id"],
                                                                         "reveal_at": soon(days=1)})).json()
    assert gift["public_url"] is None
    gift = (await client.post(f"{API}/gifts/digital/{gift['id']}/share", headers=DEMO)).json()
    s = gift["public_url"].rsplit("/", 1)[1]
    locked = (await client.get(f"{API}/public/g/{s}")).json()
    assert locked["state"] == "locked" and locked["message"] is None
    await client.post(f"{API}/public/g/{s}/opened")
    assert (await client.get(f"{API}/gifts/digital/{gift['id']}", headers=DEMO)).json()["opened_at"] is None

    gift = (await client.patch(f"{API}/gifts/digital/{gift['id']}", headers=DEMO,
                               json={"version": gift["version"], "reveal_at": None})).json()
    opened = (await client.get(f"{API}/public/g/{s}")).json()
    assert opened["state"] == "open" and opened["message"] == "For you" and amma["id"] not in json.dumps(opened)
    await client.post(f"{API}/public/g/{s}/opened", headers={"Sec-GPC": "1"})
    assert (await client.get(f"{API}/gifts/digital/{gift['id']}", headers=DEMO)).json()["opened_at"] is None
    await client.post(f"{API}/public/g/{s}/opened")
    assert (await client.get(f"{API}/gifts/digital/{gift['id']}", headers=DEMO)).json()["opened_at"] is not None

    history = (await client.get(f"{API}/gifts/ideas", params={"status": "given", "contact_id": amma["id"]},
                                headers=DEMO)).json()
    assert any(h["digital_gift_id"] == gift["id"] for h in history)
    # Stop sharing → link dead.
    await client.post(f"{API}/gifts/digital/{gift['id']}/unshare", headers=DEMO)
    assert (await client.get(f"{API}/public/g/{s}")).status_code == 404
    assert (await client.get(f"{API}/gifts/digital/{gift['id']}", headers=OTHER)).status_code == 404

    # Gift scheduling: a reminder to share it yourself.
    r = await client.post(f"{API}/gifts/digital/{gift['id']}/reminder", headers=DEMO,
                          json={"day": (date.today() + timedelta(days=3)).isoformat(), "at": "09:00"})
    assert r.status_code == 201
    async with session_scope() as db:
        job = await db.get(ScheduledJob, uuid.UUID(r.json()["job_id"]))
        assert job.kind == "custom_reminder" and "Amma" in job.title


async def test_ideas_wishlist_history_and_catalogue(client):
    kabir = await contact(client, "Kabir")
    i = (await client.post(f"{API}/gifts/ideas", headers=DEMO, json={
        "title": "Fountain pen", "contact_id": kabir["id"], "price_band": "2000_5000",
        "url": "https://example.com/pen"})).json()
    assert i["status"] == "idea"
    assert (await client.post(f"{API}/gifts/ideas", headers=DEMO,
                              json={"title": "x", "url": "javascript:alert(1)"})).status_code == 422
    i = (await client.patch(f"{API}/gifts/ideas/{i['id']}", headers=DEMO,
                            json={"version": i["version"], "status": "given"})).json()
    assert i["status"] == "given" and i["given_on"]
    assert (await client.patch(f"{API}/gifts/ideas/{i['id']}", headers=OTHER,
                               json={"version": i["version"], "title": "x"})).status_code == 404

    # Catalogue suggestions work on Free, without AI, and use the person's saved interests.
    async with session_scope() as db:
        from app.models import ContactPreferences
        p = await db.get(ContactPreferences, uuid.UUID(kabir["id"]))
        if p is None:
            p = ContactPreferences(contact_id=uuid.UUID(kabir["id"]))
            db.add(p)
        p.interests = ["photography"]
        await db.commit()
    out = (await client.get(f"{API}/gifts/suggestions", headers=DEMO,
                            params={"contact_id": kabir["id"], "occasion": "birthday"})).json()
    assert out["used_interests"] == ["photography"] and "photo" in out["items"][0]["title"].lower()
    cheap = (await client.get(f"{API}/gifts/suggestions", headers=DEMO, params={"budget": "under_500"})).json()
    assert cheap["items"] and all(x["price_band"] == "under_500" for x in cheap["items"])


async def test_recommendations_are_plus_and_respect_permissions(client, monkeypatch):
    kabir = await contact(client, "Kabir")
    body = {"contact_id": kabir["id"], "occasion": "birthday", "use_contact_details": True}
    assert (await client.post(f"{API}/gifts/recommendations", headers=DEMO, json=body)).status_code == 403
    await make_plus()
    dev = (await client.post(f"{API}/gifts/recommendations", headers=DEMO, json=body)).json()
    assert dev["simulated"] is True and "not AI" in dev["notice"] and dev["items"]

    cap = Capture({"ideas": [{"title": "A camera strap", "why": "They love photos", "price_band": "500_2000"},
                             {"title": "Over budget", "why": "", "price_band": "over_5000"}]})
    monkeypatch.setattr(ai, "configured_providers", lambda settings=None: [cap])
    async with session_scope() as db:
        from app.models import Contact, ContactPreferences
        c = await db.get(Contact, uuid.UUID(kabir["id"]))
        c.ai_context_allowed = False
        p = await db.get(ContactPreferences, c.id) or ContactPreferences(contact_id=c.id)
        p.interests, p.gift_preferences, p.ai_allowed_fields = ["photography"], ["fountain pens"], []
        db.add(p)
        await db.commit()
    r = (await client.post(f"{API}/gifts/recommendations", headers=DEMO,
                           json={**body, "budget": "500_2000"})).json()
    prompt = cap.requests[0].prompt
    assert "photography" not in prompt and "fountain" not in prompt and "Kabir" not in prompt
    assert [x["title"] for x in r["items"]] == ["A camera strap"] and r["simulated"] is False
    async with session_scope() as db:
        c = await db.get(Contact, uuid.UUID(kabir["id"]))
        c.ai_context_allowed = True
        p = await db.get(ContactPreferences, c.id)
        p.ai_allowed_fields = ["gift_preferences"]
        await db.commit()
    r = (await client.post(f"{API}/gifts/recommendations", headers=DEMO, json=body)).json()
    prompt = cap.requests[1].prompt
    assert "fountain pens" in prompt and "photography" not in prompt
    assert "gift_preferences" in r["context_used"]["fields"]


# ---------------------------------------------------------------------------
# Muse, export
# ---------------------------------------------------------------------------
async def test_muse_gift_ideas_and_surprise_page_proposal(client):
    await make_plus()
    conv = (await client.post(f"{API}/muse/conversations", headers=DEMO, json={})).json()
    out = (await client.post(f"{API}/muse/conversations/{conv['id']}/messages", headers=DEMO,
                             json={"text": "Gift ideas for Kabir"})).json()
    tools = [m["tool_name"] for m in out["messages"] if m["role"] == "tool"]
    assert "suggest_gifts" in tools and "can't buy" in out["messages"][-1]["content"]

    out = (await client.post(f"{API}/muse/conversations/{conv['id']}/messages", headers=DEMO,
                             json={"text": "Make a birthday surprise for Rohit"})).json()
    assert len(out["actions"]) == 1 and out["actions"][0]["kind"] == "create_surprise_page"
    before = len((await client.get(f"{API}/moments", headers=DEMO)).json())
    r = await client.post(f"{API}/muse/actions/{out['actions'][0]['id']}/approve", headers=DEMO)
    assert r.status_code == 200 and r.json()["status"] == "executed", r.text
    pages = (await client.get(f"{API}/moments", headers=DEMO)).json()
    assert len(pages) == before + 1 and all(p["status"] in ("draft", "published") for p in pages)
    new = next(p for p in pages if p["id"] == r.json()["result"]["page_id"])
    assert new["status"] == "draft"                                    # Muse never publishes
    async with session_scope() as db:
        a = await db.get(AIAction, uuid.UUID(out["actions"][0]["id"]))
        assert a.status == "executed"


async def test_export_includes_celebrations_without_secrets(client):
    page = await new_page(client)
    await client.post(f"{API}/moments/{page['id']}/password", headers=DEMO, json={"password": "secret-pass"})
    page = await publish(client, (await client.get(f"{API}/moments/{page['id']}", headers=DEMO)).json())
    await client.post(f"{API}/moments/photos", headers=DEMO, files={"file": ("p.png", png(), "image/png")})
    r = await client.get(f"{API}/me/export", headers=DEMO)
    assert r.status_code == 200, r.text
    z = zipfile.ZipFile(io.BytesIO(r.content))
    data = json.loads(z.read("celebrations.json"))
    assert {p["title"] for p in data["surprise_pages"]} >= {page["title"]}
    text = z.read("celebrations.json").decode()
    assert "scrypt$" not in text and slug(page) not in text
    assert any(n.startswith("celebration-media/") for n in z.namelist())
    assert "celebrations.json" in z.read("README.txt").decode()
    async with session_scope() as db:
        assert (await db.scalars(select(MediaAsset).where(MediaAsset.kind == "celebration_image"))).first()


async def test_browsers_may_send_the_page_access_header(client):
    """Regression: the public page sends X-Moment-Access cross-origin, so CORS must allow it."""
    r = await client.options(f"{API}/public/s/demo-rohit-birthday-surprise", headers={
        "Origin": "http://localhost:3000", "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "x-moment-access"})
    assert r.status_code == 200 and "x-moment-access" in r.headers["access-control-allow-headers"].lower()
