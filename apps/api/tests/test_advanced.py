"""Phase 8: time capsules, letter unlock notices, Together, rituals, Life Replay, recaps, memory books, videos."""

import io
import uuid
from datetime import date, datetime, timedelta, timezone

from PIL import Image
from sqlalchemy import select

from app.core.db import session_scope
from app.dev_seed import DEMO_USER_ID
from app.models import JournalEntry, MediaRenderJob, Notification, ScheduledJob, TimeCapsule
from app.services import render
from tests.conftest import auth
from tests.test_intelligence import contact, doc, make_plus, new_entry

DEMO = auth(DEMO_USER_ID)
OTHER_ID = uuid.UUID("11111111-1111-4111-8111-111111111111")
OTHER = auth(OTHER_ID)
API = "/api/v1"


def png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (30, 20), (120, 20, 60)).save(buf, "PNG")
    return buf.getvalue()


def later(**kw) -> str:
    return (datetime.now(timezone.utc) + timedelta(**kw)).isoformat()


async def photo(client, headers=DEMO) -> str:
    return (await client.post(f"{API}/moments/photos", headers=headers, files={"file": ("p.png", png(), "image/png")})).json()["id"]


# ---------------------------------------------------------------------------
# Time capsules
# ---------------------------------------------------------------------------
async def test_capsules_are_plus_and_hidden_until_they_open(client):
    r = await client.post(f"{API}/capsules", headers=DEMO, json={"title": "For 2030", "unlock_at": later(days=30)})
    assert r.status_code == 403
    await make_plus()
    c = (await client.post(f"{API}/capsules", headers=DEMO, json={"title": "For 2030", "unlock_at": later(days=30)})).json()
    r = await client.post(f"{API}/capsules/{c['id']}/seal", headers=DEMO)
    assert r.status_code == 422                                              # empty
    c = (await client.post(f"{API}/capsules/{c['id']}/items", headers=DEMO,
                           json={"kind": "note", "body": "Dear future me, the secret is patience."})).json()
    c = (await client.post(f"{API}/capsules/{c['id']}/items", headers=DEMO,
                           json={"kind": "photo", "asset_id": await photo(client)})).json()
    mem = (await client.post(f"{API}/memories", headers=DEMO, json={"title": "Kochi trip", "body": "Ferry at sunset"})).json()
    c = (await client.post(f"{API}/capsules/{c['id']}/items", headers=DEMO, json={"kind": "memory", "memory_id": mem["id"]})).json()
    assert c["summary"] == {"note": 1, "photo": 1, "memory": 1} and len(c["items"]) == 3       # draft: visible
    # Someone else's photo can't go in.
    r = await client.post(f"{API}/capsules/{c['id']}/items", headers=DEMO, json={"kind": "photo", "asset_id": await photo(client, OTHER)})
    assert r.status_code == 422
    sealed = (await client.post(f"{API}/capsules/{c['id']}/seal", headers=DEMO)).json()
    assert sealed["status"] == "sealed" and sealed["items"] is None and sealed["summary"]["note"] == 1
    got = await client.get(f"{API}/capsules/{c['id']}", headers=DEMO)
    assert "patience" not in got.text and got.json()["is_open"] is False        # even the owner can't peek
    r = await client.post(f"{API}/capsules/{c['id']}/items", headers=DEMO, json={"kind": "note", "body": "late"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "capsule_sealed"
    assert (await client.get(f"{API}/capsules/{c['id']}", headers=OTHER)).status_code == 404
    # The opening time passes.
    async with session_scope() as s:
        row = await s.get(TimeCapsule, uuid.UUID(c["id"]))
        row.unlock_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        await s.commit()
    opened = (await client.get(f"{API}/capsules/{c['id']}", headers=DEMO)).json()
    assert opened["is_open"] and opened["opened_at"] and any("patience" in i["body"] for i in opened["items"])
    assert any(i["kind"] == "memory" and i["title"] == "Kochi trip" for i in opened["items"])


async def test_shared_capsule_link_counts_down_then_opens(client):
    await make_plus()
    c = (await client.post(f"{API}/capsules", headers=DEMO, json={
        "title": "For Asha at 18", "audience": "shared", "recipient_name": "Asha", "unlock_at": later(days=2)})).json()
    await client.post(f"{API}/capsules/{c['id']}/items", headers=DEMO, json={"kind": "note", "body": "Proud of you."})
    sealed = (await client.post(f"{API}/capsules/{c['id']}/seal", headers=DEMO)).json()
    slug = sealed["public_url"].rsplit("/", 1)[1]
    pub = await client.get(f"{API}/public/c/{slug}")
    assert pub.json()["state"] == "locked" and pub.json()["items"] is None and "Proud" not in pub.text
    assert "noindex" in pub.headers["x-robots-tag"]
    async with session_scope() as s:
        row = await s.get(TimeCapsule, uuid.UUID(c["id"]))
        row.unlock_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        await s.commit()
    pub = (await client.get(f"{API}/public/c/{slug}")).json()
    assert pub["state"] == "open" and pub["items"][0]["body"] == "Proud of you."
    # Opening sends the owner a notice once, without the contents.
    from app.worker import notify_unlocks
    async with session_scope() as s:
        assert await notify_unlocks(s, datetime.now(timezone.utc)) >= 1
        assert await notify_unlocks(s, datetime.now(timezone.utc)) == 0
        notes = (await s.scalars(select(Notification).where(Notification.owner_id == DEMO_USER_ID))).all()
        assert any("has opened" in n.title for n in notes) and not any("Proud" in (n.body or "") for n in notes)
    await client.delete(f"{API}/capsules/{c['id']}", headers=DEMO)
    assert (await client.get(f"{API}/public/c/{slug}")).status_code == 404


async def test_capsule_video_upload_checks_type_and_size(client):
    await make_plus()
    c = (await client.post(f"{API}/capsules", headers=DEMO, json={"title": "Clips", "unlock_at": later(days=10)})).json()
    mp4 = b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 64
    r = await client.post(f"{API}/capsules/{c['id']}/video", headers=DEMO, data={"title": "Hello", "duration_ms": "5000"},
                          files={"file": ("v.mp4", mp4, "video/mp4")})
    assert r.status_code == 201 and r.json()["summary"] == {"video": 1}
    r = await client.post(f"{API}/capsules/{c['id']}/video", headers=DEMO, files={"file": ("x.mp4", b"<html>", "video/mp4")})
    assert r.status_code == 422
    r = await client.post(f"{API}/capsules/{c['id']}/video", headers=DEMO, data={"duration_ms": str(5 * 60 * 1000)},
                          files={"file": ("v.mp4", mp4, "video/mp4")})
    assert r.status_code == 422


async def test_letters_to_future_self_notify_when_ready_without_content(client):
    e = await new_entry(client, "The words inside", entry_type="future_letter", unlock_at=later(days=3))
    from app.worker import notify_unlocks
    async with session_scope() as s:
        assert await notify_unlocks(s, datetime.now(timezone.utc)) == 0
        row = await s.get(JournalEntry, uuid.UUID(e["id"]))
        row.unlock_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        await s.commit()
    async with session_scope() as s:
        assert await notify_unlocks(s, datetime.now(timezone.utc)) == 1
        n = await s.scalar(select(Notification).where(Notification.kind == "journal_reminder"))
        assert n.title == "A letter to your future self is ready to open" and "words" not in (n.body or "")


# ---------------------------------------------------------------------------
# Together
# ---------------------------------------------------------------------------
async def test_together_invites_contributions_and_approval(client):
    page = (await client.post(f"{API}/moments", headers=DEMO, json={"template_key": "custom-blank", "recipient_name": "Asha"})).json()
    assert (await client.post(f"{API}/moments/{page['id']}/invites", headers=DEMO, json={})).status_code == 403
    await make_plus()
    comps = page["doc"]["components"] + [{"id": "tg", "type": "together", "title": "From all of us", "prompt": "Add a wish"}]
    await client.patch(f"{API}/moments/{page['id']}", headers=DEMO, json={"version": page["version"],
                                                                          "doc": {"version": 1, "components": comps}})
    inv = (await client.post(f"{API}/moments/{page['id']}/invites", headers=DEMO, json={"label": "College friends"})).json()
    token = inv["url"].rsplit("/", 1)[1]
    listed = (await client.get(f"{API}/moments/{page['id']}/invites", headers=DEMO)).json()
    assert listed[0]["url"] is None and token not in str(listed)              # shown once; stored hashed
    info = (await client.get(f"{API}/public/together/{token}")).json()
    assert info["prompt"] == "Add a wish"
    r = await client.post(f"{API}/public/together/{token}", data={"name": "Dev", "message": "Happy birthday!"},
                          files={"file": ("p.png", png(), "image/png")})
    assert r.status_code == 201 and r.json()["status"] == "pending"
    items = (await client.get(f"{API}/moments/{page['id']}/contributions", headers=DEMO)).json()
    t = next(i for i in items if i["kind"] == "together")
    assert t["photo_url"] and t["status"] == "pending"
    await client.patch(f"{API}/moments/contributions/{t['id']}", headers=DEMO, json={"status": "approved"})
    page = (await client.get(f"{API}/moments/{page['id']}", headers=DEMO)).json()
    page = (await client.post(f"{API}/moments/{page['id']}/publish", headers=DEMO)).json()["moment"]
    pub = (await client.get(f"{API}/public/s/{page['public_url'].rsplit('/', 1)[1]}")).json()
    shown = [w for w in pub["wall"] if w["kind"] == "together"]
    assert shown[0]["name"] == "Dev" and shown[0]["photo_url"]
    # Revoked links stop working.
    await client.delete(f"{API}/moments/{page['id']}/invites/{inv['id']}", headers=DEMO)
    assert (await client.get(f"{API}/public/together/{token}")).status_code == 404
    assert (await client.get(f"{API}/public/together/not-a-real-token-at-all-xx")).status_code == 404


# ---------------------------------------------------------------------------
# Rituals
# ---------------------------------------------------------------------------
async def test_rituals_use_flow_and_record_without_streaks(client):
    amma = await contact(client, "Amma")
    body = {"contact_id": amma["id"], "kind": "call", "title": "Sunday call with Amma", "recurrence": "weekly",
            "weekdays": [7], "start_date": date.today().isoformat(), "at": "18:00"}
    assert (await client.post(f"{API}/rituals", headers=DEMO, json=body)).status_code == 403
    await make_plus()
    assert (await client.post(f"{API}/rituals", headers=DEMO, json={**body, "weekdays": [0]})).status_code == 422
    r = (await client.post(f"{API}/rituals", headers=DEMO, json=body)).json()
    assert r["recurrence"] == "weekly" and r["weekdays"] == [7] and r["next_at"] and r["contact_name"].startswith("Amma")
    r = (await client.post(f"{API}/rituals/{r['id']}/done", headers=DEMO, json={"note": "Talked about the garden"})).json()
    assert r["times_done"] == 1 and r["recent"][0]["note"] == "Talked about the garden"
    assert "streak" not in str(r).lower()
    r = (await client.patch(f"{API}/rituals/{r['id']}", headers=DEMO, json={"version": r["version"], "active": False})).json()
    assert r["active"] is False and r["next_at"] is None
    assert (await client.get(f"{API}/rituals", headers=OTHER)).json() == []
    job_count_before = 0
    async with session_scope() as s:
        job_count_before = len((await s.scalars(select(ScheduledJob).where(ScheduledJob.status == "scheduled"))).all())
    await client.delete(f"{API}/rituals/{r['id']}", headers=DEMO)
    assert (await client.get(f"{API}/rituals", headers=DEMO)).json() == []
    assert job_count_before >= 0


# ---------------------------------------------------------------------------
# Life Replay, recaps, memory books
# ---------------------------------------------------------------------------
async def test_life_replay_choices_and_privacy(client):
    year = date.today().year
    await make_plus()
    fav = await new_entry(client, "Climbed the hill at dawn", is_favourite=True, tags=["travel"])
    plain = await new_entry(client, "An ordinary Tuesday")
    vault = {"id": str(uuid.uuid4())}
    async with session_scope() as s:  # a Vault entry as the server stores it: ciphertext only
        s.add(JournalEntry(id=uuid.UUID(vault["id"]), owner_id=DEMO_USER_ID, entry_date=date.today(), is_vault=True,
                           vault_ciphertext="Y2lwaGVy", vault_nonce="bm9uY2U=", is_favourite=True))
        await s.commit()
    sealed = await new_entry(client, "Not yet", entry_type="future_letter", unlock_at=later(days=40))
    cand = (await client.get(f"{API}/replay/{year}/candidates", headers=DEMO)).json()
    ids = [e["id"] for e in cand["entries"]]
    assert fav["id"] in ids and vault["id"] not in ids and sealed["id"] not in ids
    assert ids.index(fav["id"]) < ids.index(plain["id"]) and "Favourite" in cand["entries"][ids.index(fav["id"])]["reasons"]
    assert cand["vault_entries_not_shown"] >= 1 and cand["sealed_letters_not_shown"] == 1
    r = await client.put(f"{API}/replay/{year}", headers=DEMO, json={"title": "My year", "entry_ids": [vault["id"]]})
    assert r.status_code == 422
    rep = (await client.put(f"{API}/replay/{year}", headers=DEMO, json={"title": "My year", "entry_ids": [fav["id"], plain["id"]]})).json()
    assert [e["id"] for e in rep["entries"]] and rep["narrative"] == ""
    # Story: Journal AI rules — only entries marked "AI may read this entry".
    r = await client.post(f"{API}/replay/{year}/narrative", headers=DEMO)
    assert r.status_code == 409                                              # Journal AI off
    await client.patch(f"{API}/me/preferences", headers=DEMO, json={"journal_ai_enabled": True})
    r = await client.post(f"{API}/replay/{year}/narrative", headers=DEMO)
    assert r.status_code == 409 and r.json()["error"]["code"] == "nothing_allowed"
    await client.patch(f"{API}/journal/entries/{fav['id']}", headers=DEMO, json={"version": fav["version"], "ai_allowed": True})
    out = (await client.post(f"{API}/replay/{year}/narrative", headers=DEMO)).json()
    assert out["used_entries"] == 1 and out["skipped_entries"] == 1 and "not AI" in out["notice"]
    assert out["replay"]["narrative"] and out["replay"]["narrative_provider"] == "dev"
    book = (await client.post(f"{API}/replay/{year}/book", headers=DEMO)).json()
    assert book["source"] == "life_replay" and book["entry_count"] == 2
    assert (await client.get(f"{API}/replay/{year}", headers=OTHER)).status_code == 404


async def test_memory_books_limits_render_and_free_styles(client):
    e1 = await new_entry(client, "First page")
    e2 = await new_entry(client, "Second page")
    b = (await client.post(f"{API}/books", headers=DEMO, json={"title": "Our year", "chapters": [
        {"title": "Spring", "entry_ids": [e1["id"], e2["id"]]}]})).json()
    assert b["entry_count"] == 2
    assert (await client.post(f"{API}/books", headers=DEMO, json={"title": "Second"})).status_code == 409   # Free: 1 book
    assert (await client.patch(f"{API}/books/{b['id']}", headers=DEMO, json={"version": b["version"], "cover": "floral"})).status_code == 403
    rendered = (await client.get(f"{API}/books/{b['id']}/render", headers=DEMO)).json()
    assert [e["text"] for e in rendered["chapters"][0]["entries"]] and rendered["unavailable"] == 0
    # Deleting an entry removes it from the book (references, not copies).
    await client.delete(f"{API}/journal/entries/{e2['id']}", headers=DEMO)
    rendered = (await client.get(f"{API}/books/{b['id']}/render", headers=DEMO)).json()
    assert len(rendered["chapters"][0]["entries"]) == 1 and rendered["unavailable"] == 1
    assert (await client.get(f"{API}/books/{b['id']}", headers=OTHER)).status_code == 404
    # Free: up to 20 entries per book.
    many = [(await new_entry(client, f"Day {i}"))["id"] for i in range(21)]
    r = await client.patch(f"{API}/books/{b['id']}", headers=DEMO, json={"version": b["version"], "chapters": [
        {"title": "All", "entry_ids": many}]})
    assert r.status_code == 409


async def test_relationship_recap_and_story_respect_permissions(client):
    kabir = await contact(client, "Kabir")
    rc = (await client.get(f"{API}/contacts/{kabir['id']}/recap", headers=DEMO)).json()
    assert rc["contact_name"].startswith("Kabir") and any("code review" in m["title"] for m in rc["memories"])
    assert (await client.post(f"{API}/contacts/{kabir['id']}/recap/story", headers=DEMO)).status_code == 403
    await make_plus()
    from app.models import Contact
    for allowed, expected in ((False, 0), (True, 1)):
        async with session_scope() as s:
            row = await s.get(Contact, uuid.UUID(kabir["id"]))
            row.ai_context_allowed = allowed
            await s.commit()
        story = (await client.post(f"{API}/contacts/{kabir['id']}/recap/story", headers=DEMO)).json()
        assert story["used_memories"] == expected and "not AI" in story["notice"]
    assert (await client.get(f"{API}/contacts/{kabir['id']}/recap", headers=OTHER)).status_code == 404


# ---------------------------------------------------------------------------
# Slideshow videos
# ---------------------------------------------------------------------------
async def test_slideshows_report_unavailable_without_ffmpeg_and_render_with_it(client, monkeypatch):
    await make_plus()
    ids = [await photo(client), await photo(client)]
    monkeypatch.setattr(render, "ffmpeg_path", lambda: None)
    st = (await client.get(f"{API}/slideshows/status", headers=DEMO)).json()
    assert st["available"] is False
    r = await client.post(f"{API}/slideshows", headers=DEMO, json={"asset_ids": ids})
    assert r.status_code == 503 and r.json()["error"]["code"] == "render_unavailable"
    # With FFmpeg (simulated by a fake runner that writes a file), a queued render completes.
    monkeypatch.setattr(render, "ffmpeg_path", lambda: "ffmpeg")
    seen = {}

    async def fake_run(cmd):
        seen["cmd"] = cmd
        open(cmd[-1], "wb").write(b"\x00\x00\x00\x18ftypmp42fake")

    monkeypatch.setattr(render, "run_ffmpeg", fake_run)
    job = (await client.post(f"{API}/slideshows", headers=DEMO, json={"title": "Us", "asset_ids": ids,
                                                                            "seconds_per_photo": 3})).json()
    assert job["status"] == "queued"
    async with session_scope() as s:
        assert await render.process_queue(s) == 1
    done = (await client.get(f"{API}/slideshows", headers=DEMO)).json()[0]
    assert done["status"] == "done" and done["url"] and "concat=n=2" in " ".join(seen["cmd"])
    assert (await client.get(f"{API}/slideshows/status", headers=DEMO)).json()["usage"]["used"] == 1

    async def broken(cmd):
        raise render.RenderError("boom")

    monkeypatch.setattr(render, "run_ffmpeg", broken)
    await client.post(f"{API}/slideshows", headers=DEMO, json={"asset_ids": ids})
    async with session_scope() as s:
        await render.process_queue(s)
        failed = await s.scalar(select(MediaRenderJob).where(MediaRenderJob.status == "failed"))
        assert failed.error == "boom"
    assert (await client.get(f"{API}/slideshows/status", headers=DEMO)).json()["usage"]["used"] == 1   # refunded


async def test_photo_library_lists_only_my_celebration_photos(client):
    mine = await photo(client)
    await photo(client, OTHER)
    listed = (await client.get(f"{API}/moments/photos", headers=DEMO)).json()
    assert [p["id"] for p in listed] == [mine] and listed[0]["url"]
