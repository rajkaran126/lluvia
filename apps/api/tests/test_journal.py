"""LLUVIA Journal API: entries, document format, sync, letters, moods, media, Vault, exports, privacy."""

import base64
import io
import json
import os
import uuid
import zipfile
from datetime import UTC, date, datetime, timedelta

from PIL import Image
from sqlalchemy import select

from app.core.db import session_scope
from app.dev_seed import DEMO_USER_ID
from app.models import JournalAttachment, JournalEntry, SubscriptionPlan
from app.services import journal_doc
from app.worker import purge_deleted_journal_records
from tests.conftest import auth

DEMO = auth(DEMO_USER_ID)
OTHER_ID = uuid.UUID("11111111-1111-4111-8111-111111111111")
OTHER = auth(OTHER_ID)


def doc(*paras: str) -> dict:
    return {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": p}]} for p in paras]}


def b64(n: int) -> str:
    return base64.b64encode(os.urandom(n)).decode()


async def new_entry(client, headers=DEMO, **fields) -> dict:
    body = {"id": str(uuid.uuid4()), "entry_date": date.today().isoformat(), "body": doc("Hello diary"), **fields}
    r = await client.post("/api/v1/journal/entries", json=body, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


def jpeg_with_gps() -> bytes:
    img = Image.new("RGB", (3000, 2000), (200, 30, 60))
    exif = Image.Exif()
    exif[0x010F] = "SecretCam"            # Make
    exif[0x8825] = {1: "N", 2: (12.0, 58.0, 0.0)}  # GPS IFD
    buf = io.BytesIO()
    img.save(buf, "JPEG", exif=exif)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Document format
# ---------------------------------------------------------------------------
def test_document_whitelist_and_text():
    d = {"type": "doc", "content": [
        {"type": "heading", "attrs": {"level": 2}, "content": [{"type": "text", "text": "Title"}]},
        {"type": "paragraph", "content": [
            {"type": "text", "text": "Bold", "marks": [{"type": "bold"}, {"type": "bold"}]},
            {"type": "hardBreak"}, {"type": "text", "text": "plain words here"}]},
        {"type": "taskList", "content": [{"type": "taskItem", "attrs": {"checked": True},
                                          "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Done"}]}]}]},
        {"type": "attachment", "attrs": {"id": "6f9619ff-8b86-d011-b42d-00c04fc964ff"}},
        {"type": "horizontalRule"},
    ]}
    clean, refs = journal_doc.normalise(d)
    assert clean["content"][1]["content"][0]["marks"] == [{"type": "bold"}]
    assert refs == ["6f9619ff-8b86-d011-b42d-00c04fc964ff"]
    text = journal_doc.plain_text(clean)
    assert text == "Title\nBold\nplain words here\nDone"
    assert journal_doc.word_count(text) == 6
    md = journal_doc.to_markdown(clean, {"6f9619ff-8b86-d011-b42d-00c04fc964ff": "media/x.jpg"})
    assert "## Title" in md and "**Bold**" in md and "- [x] Done" in md and "![attachment](media/x.jpg)" in md


def test_document_rejects_html_and_unknown_nodes():
    import pytest

    from app.core.errors import ApiError
    for bad in ({"type": "doc", "content": [{"type": "html", "text": "<script>"}]},
                {"type": "doc", "content": [{"type": "paragraph", "content": [
                    {"type": "text", "text": "x", "marks": [{"type": "link", "attrs": {"href": "javascript:1"}}]}]}]},
                "<p>hi</p>"):
        with pytest.raises(ApiError):
            journal_doc.normalise(bad)


# ---------------------------------------------------------------------------
# Entries
# ---------------------------------------------------------------------------
async def test_create_is_idempotent_and_searchable(client):
    e = await new_entry(client, title="Monsoon", body=doc("Rain on the window", "second line"), tags=["Rain", "rain ", "#home"])
    assert e["tags"] == ["Rain", "home"] and e["word_count"] == 6
    assert e["journal_id"]  # filed into the default journal
    again = await client.post("/api/v1/journal/entries", headers=DEMO, json={
        "id": e["id"], "entry_date": date.today().isoformat(), "body": doc("different")})
    assert again.status_code == 200 and again.json()["title"] == "Monsoon"  # offline retry, no duplicate
    found = (await client.get("/api/v1/journal/entries", params={"q": "WINDOW"}, headers=DEMO)).json()
    assert [i["id"] for i in found["items"]] == [e["id"]]
    assert found["items"][0]["excerpt"].startswith("Rain on the window")
    assert (await client.get("/api/v1/journal/entries", params={"q": "%"}, headers=DEMO)).json()["total"] == 0
    by_tag = (await client.get("/api/v1/journal/entries", params={"tag": "HOME"}, headers=DEMO)).json()
    assert by_tag["total"] == 1
    tags = {t["tag"]: t["count"] for t in (await client.get("/api/v1/journal/tags", headers=DEMO)).json()}
    assert tags["Rain"] == 1


async def test_other_people_cannot_see_or_touch_entries(client):
    e = await new_entry(client, title="Mine")
    assert (await client.get(f"/api/v1/journal/entries/{e['id']}", headers=OTHER)).status_code == 404
    assert (await client.patch(f"/api/v1/journal/entries/{e['id']}", headers=OTHER,
                               json={"version": e["version"], "title": "x"})).status_code == 404
    assert (await client.get("/api/v1/journal/entries", headers=OTHER)).json()["total"] == 0
    # Reusing someone else's id never reveals or overwrites their entry.
    r = await client.post("/api/v1/journal/entries", headers=OTHER,
                          json={"id": e["id"], "entry_date": date.today().isoformat()})
    assert r.status_code == 409 and r.json()["error"]["code"] == "id_in_use"


async def test_version_conflict_returns_current(client):
    e = await new_entry(client, title="v1")
    r1 = await client.patch(f"/api/v1/journal/entries/{e['id']}", headers=DEMO,
                            json={"version": e["version"], "body": doc("from phone")})
    assert r1.status_code == 200 and r1.json()["version"] == e["version"] + 1
    r2 = await client.patch(f"/api/v1/journal/entries/{e['id']}", headers=DEMO,
                            json={"version": e["version"], "body": doc("from laptop")})
    assert r2.status_code == 409
    err = r2.json()["error"]
    assert err["code"] == "version_conflict"
    assert err["details"]["current"]["body"]["content"][0]["content"][0]["text"] == "from phone"


async def test_patch_clears_and_validates(client):
    cats = await client.post("/api/v1/journal/categories", headers=DEMO, json={"name": "Work"})
    cat = cats.json()
    e = await new_entry(client, title="t", category_id=cat["id"], is_pinned=True)
    r = await client.patch(f"/api/v1/journal/entries/{e['id']}", headers=DEMO,
                           json={"version": e["version"], "category_id": None, "title": None, "archived": True})
    out = r.json()
    assert out["category_id"] is None and out["title"] is None and out["archived_at"]
    listed = (await client.get("/api/v1/journal/entries", headers=DEMO)).json()
    assert e["id"] not in [i["id"] for i in listed["items"]]
    only = (await client.get("/api/v1/journal/entries", params={"archived": "only"}, headers=DEMO)).json()
    assert [i["id"] for i in only["items"]] == [e["id"]]
    bad = await client.patch(f"/api/v1/journal/entries/{e['id']}", headers=DEMO,
                             json={"version": out["version"], "entry_date": "1800-01-01"})
    assert bad.status_code == 422


async def test_backdated_and_multiple_entries_per_day(client):
    d = (date.today() - timedelta(days=400)).isoformat()
    a = await new_entry(client, entry_date=d, title="a")
    b = await new_entry(client, entry_date=d, title="b", entry_type="dream")
    cal = (await client.get("/api/v1/journal/calendar", params={"start": d, "end": d}, headers=DEMO)).json()
    assert cal["days"][0]["entry_count"] == 2
    dreams = (await client.get("/api/v1/journal/entries", params={"entry_type": "dream"}, headers=DEMO)).json()
    assert [i["id"] for i in dreams["items"]] == [b["id"]]
    assert a["id"] != b["id"]


async def test_delete_wipes_content_now_and_purges_later(client):
    e = await new_entry(client, title="secret", body=doc("very private"))
    assert (await client.delete(f"/api/v1/journal/entries/{e['id']}", headers=DEMO)).status_code == 204
    assert (await client.get(f"/api/v1/journal/entries/{e['id']}", headers=DEMO)).status_code == 404
    async with session_scope() as s:
        row = await s.get(JournalEntry, uuid.UUID(e["id"]))
        assert row.deleted_at and row.title is None and row.body is None and row.body_text is None
    # Re-sending the create from an offline queue doesn't resurrect it.
    r = await client.post("/api/v1/journal/entries", headers=DEMO,
                          json={"id": e["id"], "entry_date": date.today().isoformat(), "body": doc("x")})
    assert r.status_code == 409 and r.json()["error"]["code"] == "entry_deleted"
    async with session_scope() as s:
        assert await purge_deleted_journal_records(s, datetime.now(UTC)) == 0
        assert await purge_deleted_journal_records(s, datetime.now(UTC) + timedelta(days=31)) == 1


# ---------------------------------------------------------------------------
# Notebooks
# ---------------------------------------------------------------------------
async def test_journals_and_categories(client):
    journals = (await client.get("/api/v1/journal/journals", headers=DEMO)).json()
    default = next(j for j in journals if j["is_default"])
    travel = (await client.post("/api/v1/journal/journals", headers=DEMO, json={"name": "Travel"})).json()
    dup = await client.post("/api/v1/journal/journals", headers=DEMO, json={"name": "travel"})
    assert dup.status_code == 409
    e = await new_entry(client, journal_id=travel["id"])
    assert (await client.delete(f"/api/v1/journal/journals/{default['id']}", headers=DEMO)).status_code == 409
    assert (await client.delete(f"/api/v1/journal/journals/{travel['id']}", headers=DEMO)).status_code == 204
    moved = (await client.get(f"/api/v1/journal/entries/{e['id']}", headers=DEMO)).json()
    assert moved["journal_id"] == default["id"]  # nothing lost
    foreign = await client.post("/api/v1/journal/entries", headers=OTHER, json={
        "id": str(uuid.uuid4()), "entry_date": date.today().isoformat(), "journal_id": default["id"]})
    assert foreign.status_code == 404


# ---------------------------------------------------------------------------
# Letters
# ---------------------------------------------------------------------------
async def test_future_letter_is_sealed_until_unlock(client):
    unlock = (datetime.now(UTC) + timedelta(days=30)).isoformat()
    e = await new_entry(client, entry_type="future_letter", title="Dear me", body=doc("open in a month"),
                        unlock_at=unlock)
    assert e["sealed"] and e["title"] is None and e["body"] is None
    got = (await client.get(f"/api/v1/journal/entries/{e['id']}", headers=DEMO)).json()
    assert got["sealed"] and got["body"] is None and got["excerpt"] is None
    assert (await client.get("/api/v1/journal/entries", params={"q": "month"}, headers=DEMO)).json()["total"] == 0
    edit = await client.patch(f"/api/v1/journal/entries/{e['id']}", headers=DEMO,
                              json={"version": got["version"], "body": doc("peek")})
    assert edit.status_code == 409 and edit.json()["error"]["code"] == "letter_sealed"
    fav = await client.patch(f"/api/v1/journal/entries/{e['id']}", headers=DEMO,
                             json={"version": got["version"], "is_favourite": True})
    assert fav.status_code == 200
    async with session_scope() as s:  # time passes
        row = await s.get(JournalEntry, uuid.UUID(e["id"]))
        row.unlock_at = datetime.now(UTC) - timedelta(minutes=1)
        await s.commit()
    opened = (await client.get(f"/api/v1/journal/entries/{e['id']}", headers=DEMO)).json()
    assert not opened["sealed"] and opened["title"] == "Dear me"


async def test_letter_rules(client):
    past = await client.post("/api/v1/journal/entries", headers=DEMO, json={
        "id": str(uuid.uuid4()), "entry_date": date.today().isoformat(), "entry_type": "future_letter",
        "unlock_at": (datetime.now(UTC) - timedelta(days=1)).isoformat()})
    assert past.status_code == 422
    diary = await client.post("/api/v1/journal/entries", headers=DEMO, json={
        "id": str(uuid.uuid4()), "entry_date": date.today().isoformat(), "letter_recipient_label": "Amma"})
    assert diary.status_code == 422
    draft = await new_entry(client, entry_type="future_letter", title="Draft", body=doc("still writing"))
    assert not draft["sealed"] and draft["title"] == "Draft"  # no opening time yet: an editable draft
    sealed = await client.patch(f"/api/v1/journal/entries/{draft['id']}", headers=DEMO, json={
        "version": draft["version"], "unlock_at": (datetime.now(UTC) + timedelta(days=2)).isoformat()})
    assert sealed.json()["sealed"] and sealed.json()["body"] is None
    unsent = await new_entry(client, entry_type="unsent_letter", letter_recipient_label="Dad")
    assert unsent["letter_recipient_label"] == "Dad"


# ---------------------------------------------------------------------------
# Moods
# ---------------------------------------------------------------------------
async def test_moods(client):
    e = await new_entry(client)
    mid = str(uuid.uuid4())
    body = {"id": mid, "mood": "grateful", "intensity": 4, "note": "good day",
            "recorded_at": datetime.now(UTC).isoformat(), "entry_id": e["id"]}
    r = await client.post("/api/v1/journal/moods", headers=DEMO, json=body)
    assert r.status_code == 201
    assert (await client.post("/api/v1/journal/moods", headers=DEMO, json=body)).status_code == 200
    custom = await client.post("/api/v1/journal/moods", headers=DEMO, json={
        "id": str(uuid.uuid4()), "mood": "custom", "recorded_at": datetime.now(UTC).isoformat()})
    assert custom.status_code == 422
    future = await client.post("/api/v1/journal/moods", headers=DEMO, json={
        "id": str(uuid.uuid4()), "mood": "calm", "recorded_at": (datetime.now(UTC) + timedelta(days=1)).isoformat()})
    assert future.status_code == 422
    got = (await client.get(f"/api/v1/journal/entries/{e['id']}", headers=DEMO)).json()
    assert got["moods"] == ["grateful"]
    start, end = (date.today() - timedelta(days=7)).isoformat(), (date.today() + timedelta(days=1)).isoformat()
    ov = (await client.get("/api/v1/journal/moods/overview", params={"start": start, "end": end}, headers=DEMO)).json()
    assert ov["counts"]["grateful"] >= 1 and ov["average_intensity"]["grateful"] >= 3
    other = (await client.get("/api/v1/journal/moods", params={"start": start, "end": end}, headers=OTHER)).json()
    assert other == []
    assert (await client.delete(f"/api/v1/journal/moods/{mid}", headers=OTHER)).status_code == 404
    assert (await client.delete(f"/api/v1/journal/moods/{mid}", headers=DEMO)).status_code == 204


# ---------------------------------------------------------------------------
# On This Day
# ---------------------------------------------------------------------------
async def test_on_this_day_respects_exclusions(client):
    today = date.today()
    last_year = today.replace(year=today.year - 1) if not (today.month == 2 and today.day == 29) else today - timedelta(days=366)
    shown = await new_entry(client, entry_date=last_year.isoformat(), title="Last year")
    await new_entry(client, entry_date=last_year.isoformat(), title="Hidden", exclude_from_resurfacing=True)
    otd = (await client.get("/api/v1/journal/on-this-day", params={"date": today.isoformat()}, headers=DEMO)).json()
    titles = [i["entry"]["title"] for i in otd["items"]]
    assert "Last year" in titles and "Hidden" not in titles
    assert all(i["years_ago"] >= 1 for i in otd["items"])
    await client.patch("/api/v1/me/preferences", headers=DEMO,
                       json={"on_this_day_excluded_dates": [last_year.isoformat()]})
    otd = (await client.get("/api/v1/journal/on-this-day", params={"date": today.isoformat()}, headers=DEMO)).json()
    assert shown["id"] not in [i["entry"]["id"] for i in otd["items"]]
    await client.patch("/api/v1/me/preferences", headers=DEMO, json={"on_this_day_enabled": False})
    off = (await client.get("/api/v1/journal/on-this-day", headers=DEMO)).json()
    assert off == {"enabled": False, "date": off["date"], "items": []}


# ---------------------------------------------------------------------------
# Media
# ---------------------------------------------------------------------------
async def test_photo_upload_strips_metadata_and_signs_urls(client):
    e = await new_entry(client)
    raw = jpeg_with_gps()
    assert b"SecretCam" in raw
    att_id = str(uuid.uuid4())
    r = await client.post(f"/api/v1/journal/entries/{e['id']}/attachments", headers=DEMO,
                          data={"kind": "photo", "id": att_id}, files={"file": ("p.jpg", raw, "image/jpeg")})
    assert r.status_code == 201, r.text
    att = r.json()
    assert att["width"] == 2560 and att["height"] == 1707 and att["mime_type"] == "image/jpeg"
    retry = await client.post(f"/api/v1/journal/entries/{e['id']}/attachments", headers=DEMO,
                              data={"kind": "photo", "id": att_id}, files={"file": ("p.jpg", raw, "image/jpeg")})
    assert retry.status_code == 200  # idempotent
    stored = await client.get(att["url"].replace("http://test", ""))
    assert stored.status_code == 200 and b"SecretCam" not in stored.content
    assert Image.open(io.BytesIO(stored.content)).getexif().get(0x8825) is None
    thumb = await client.get(att["thumbnail_url"].replace("http://test", ""))
    assert max(Image.open(io.BytesIO(thumb.content)).size) == 480
    tampered = att["url"].replace("http://test", "").replace("sig=", "sig=x")
    assert (await client.get(tampered)).status_code == 403
    full = (await client.get(f"/api/v1/journal/entries/{e['id']}", headers=DEMO)).json()
    assert full["photo_count"] == 1 and full["attachments"][0]["id"] == att_id
    # Adding a file doesn't make text typed meanwhile (sent with the earlier version) look like a conflict.
    assert full["version"] == e["version"]
    edit = await client.patch(f"/api/v1/journal/entries/{e['id']}", headers=DEMO,
                              json={"version": e["version"], "body": doc("typed while uploading")})
    assert edit.status_code == 200, edit.text
    assert (await client.get(f"/api/v1/journal/attachments/{att_id}", headers=OTHER)).status_code == 404
    assert (await client.delete(f"/api/v1/journal/attachments/{att_id}", headers=DEMO)).status_code == 204
    assert (await client.get(att["url"].replace("http://test", ""))).status_code == 404


async def test_upload_validation_and_quota(client):
    e = await new_entry(client)
    url = f"/api/v1/journal/entries/{e['id']}/attachments"
    fake = await client.post(url, headers=DEMO, data={"kind": "photo"},
                             files={"file": ("x.jpg", b"<html>not an image</html>", "image/jpeg")})
    assert fake.status_code == 422
    video = await client.post(url, headers=DEMO, data={"kind": "video"}, files={"file": ("v.mp4", b"x", "video/mp4")})
    assert video.status_code == 422
    not_audio = await client.post(url, headers=DEMO, data={"kind": "audio"},
                                  files={"file": ("a.webm", b"hello world....", "audio/webm")})
    assert not_audio.status_code == 422
    audio = await client.post(url, headers=DEMO, data={"kind": "audio", "duration_ms": "4200"},
                              files={"file": ("a.webm", b"\x1a\x45\xdf\xa3" + os.urandom(2000), "audio/webm")})
    assert audio.status_code == 201 and audio.json()["duration_ms"] == 4200
    t = await client.patch(f"/api/v1/journal/attachments/{audio.json()['id']}", headers=DEMO,
                           json={"transcript": "  my own words  "})
    assert t.json()["transcript"] == "my own words"
    async with session_scope() as s:  # shrink the Free quota to force the limit
        plan = await s.get(SubscriptionPlan, "free")
        plan.limits = {**plan.limits, "journal_storage_mb": 0}
        await s.commit()
    full = await client.post(url, headers=DEMO, data={"kind": "audio"},
                             files={"file": ("a.webm", b"\x1a\x45\xdf\xa3" + os.urandom(100), "audio/webm")})
    assert full.status_code == 409 and full.json()["error"]["code"] == "storage_limit_reached"
    ent = (await client.get("/api/v1/me/entitlements", headers=DEMO)).json()
    assert ent["journal_storage_bytes"]["used"] > 0


async def test_deleting_entry_removes_files(client, tmp_path):
    e = await new_entry(client)
    r = await client.post(f"/api/v1/journal/entries/{e['id']}/attachments", headers=DEMO, data={"kind": "photo"},
                          files={"file": ("p.jpg", jpeg_with_gps(), "image/jpeg")})
    files = [p for p in (tmp_path / "media").rglob("*") if p.is_file()]
    assert len(files) == 2  # photo + thumbnail
    await client.delete(f"/api/v1/journal/entries/{e['id']}", headers=DEMO)
    assert [p for p in (tmp_path / "media").rglob("*") if p.is_file()] == []
    async with session_scope() as s:
        assert (await s.scalars(select(JournalAttachment).where(
            JournalAttachment.id == uuid.UUID(r.json()["id"])))).first() is None


# ---------------------------------------------------------------------------
# Private Vault
# ---------------------------------------------------------------------------
def vault_key_body(key_id: str) -> dict:
    return {"key_id": key_id,
            "passphrase_kdf": {"name": "scrypt", "salt": b64(16), "N": 131072, "r": 8, "p": 1},
            "wrapped_key_passphrase": b64(48), "wrapped_key_passphrase_nonce": b64(24),
            "recovery_kdf": {"name": "hkdf-sha256", "salt": b64(16)},
            "wrapped_key_recovery": b64(48), "wrapped_key_recovery_nonce": b64(24)}


async def test_vault_stores_only_ciphertext(client):
    assert (await client.get("/api/v1/journal/vault", headers=DEMO)).json()["configured"] is False
    no_key = await client.post("/api/v1/journal/entries", headers=DEMO, json={
        "id": str(uuid.uuid4()), "entry_date": date.today().isoformat(), "is_vault": True,
        "vault_ciphertext": b64(64), "vault_nonce": b64(24), "vault_key_id": str(uuid.uuid4())})
    assert no_key.status_code == 409
    key_id = str(uuid.uuid4())
    setup = await client.post("/api/v1/journal/vault", headers=DEMO, json=vault_key_body(key_id))
    assert setup.status_code == 201
    assert (await client.post("/api/v1/journal/vault", headers=DEMO, json=vault_key_body(key_id))).status_code == 409
    assert (await client.get("/api/v1/journal/vault", headers=OTHER)).json()["configured"] is False

    leak = await client.post("/api/v1/journal/entries", headers=DEMO, json={
        "id": str(uuid.uuid4()), "entry_date": date.today().isoformat(), "is_vault": True, "title": "oops",
        "vault_ciphertext": b64(64), "vault_nonce": b64(24), "vault_key_id": key_id})
    assert leak.status_code == 422
    ct = b64(200)
    v = await new_entry(client, body=None, is_vault=True, vault_ciphertext=ct, vault_nonce=b64(24), vault_key_id=key_id)
    assert v["is_vault"] and v["vault_ciphertext"] == ct and v["title"] is None and v["body"] is None
    edit = await client.patch(f"/api/v1/journal/entries/{v['id']}", headers=DEMO,
                              json={"version": v["version"], "title": "plaintext"})
    assert edit.status_code == 422
    ok = await client.patch(f"/api/v1/journal/entries/{v['id']}", headers=DEMO,
                            json={"version": v["version"], "vault_ciphertext": b64(220), "vault_nonce": b64(24)})
    assert ok.status_code == 200
    plain_att = await client.post(f"/api/v1/journal/entries/{v['id']}/attachments", headers=DEMO,
                                  data={"kind": "photo"}, files={"file": ("p.jpg", jpeg_with_gps(), "image/jpeg")})
    assert plain_att.status_code == 422  # Vault files must be encrypted on the device
    enc = await client.post(f"/api/v1/journal/entries/{v['id']}/attachments", headers=DEMO,
                            data={"kind": "photo", "encrypted": "true", "encryption_nonce": b64(24),
                                  "mime_type": "image/jpeg"},
                            files={"file": ("blob", os.urandom(5000), "application/octet-stream")})
    assert enc.status_code == 201 and enc.json()["is_encrypted"] and enc.json()["thumbnail_url"] is None
    searched = (await client.get("/api/v1/journal/entries", params={"vault": "only"}, headers=DEMO)).json()
    assert searched["total"] == 1

    vk = (await client.get("/api/v1/journal/vault", headers=DEMO)).json()
    assert vk["entry_count"] == 1
    re = await client.put("/api/v1/journal/vault", headers=DEMO, json={
        "version": vk["version"], "key_id": key_id,
        "passphrase_kdf": {"name": "scrypt", "salt": b64(16), "N": 131072, "r": 8, "p": 1},
        "wrapped_key_passphrase": b64(48), "wrapped_key_passphrase_nonce": b64(24)})
    assert re.status_code == 200 and re.json()["version"] == vk["version"] + 1
    stale = await client.put("/api/v1/journal/vault", headers=DEMO, json={
        "version": vk["version"], "key_id": key_id, "recovery_kdf": {"name": "hkdf-sha256", "salt": b64(16)},
        "wrapped_key_recovery": b64(48), "wrapped_key_recovery_nonce": b64(24)})
    assert stale.status_code == 409

    bad = await client.post("/api/v1/journal/vault/reset", headers=DEMO, json={"confirm": "yes"})
    assert bad.status_code == 422
    assert (await client.post("/api/v1/journal/vault/reset", headers=DEMO,
                              json={"confirm": "ERASE MY VAULT"})).status_code == 204
    assert (await client.get("/api/v1/journal/vault", headers=DEMO)).json() == {
        **(await client.get("/api/v1/journal/vault", headers=DEMO)).json(), "configured": False, "entry_count": 0}


# ---------------------------------------------------------------------------
# Exports and privacy defaults
# ---------------------------------------------------------------------------
async def test_journal_export_zip(client):
    e = await new_entry(client, title="Export me", body=doc("**not bold**", "line two"), tags=["x"])
    await client.post(f"/api/v1/journal/entries/{e['id']}/attachments", headers=DEMO, data={"kind": "photo"},
                      files={"file": ("p.jpg", jpeg_with_gps(), "image/jpeg")})
    sealed = await new_entry(client, entry_type="future_letter", title="Sealed", body=doc("later"),
                             unlock_at=(datetime.now(UTC) + timedelta(days=9)).isoformat())
    r = await client.get("/api/v1/journal/export", headers=DEMO)
    assert r.status_code == 200 and r.headers["content-type"] == "application/zip"
    z = zipfile.ZipFile(io.BytesIO(r.content))
    names = z.namelist()
    md = next(n for n in names if "export-me" in n)
    text = z.read(md).decode()
    assert "# Export me" in text and "\\*\\*not bold\\*\\*" in text and "](../media/" in text
    assert any(n.startswith("media/") and n.endswith(".jpg") for n in names)
    entries = json.loads(z.read("entries.json"))["entries"]
    sealed_row = next(x for x in entries if x["id"] == sealed["id"])
    assert sealed_row == {**sealed_row, "sealed": True} and "body" not in sealed_row
    assert "moods.json" in names and "README.txt" in names
    sel = await client.get("/api/v1/journal/export", params={"ids": e["id"], "media": "false"}, headers=DEMO)
    z2 = zipfile.ZipFile(io.BytesIO(sel.content))
    assert len(json.loads(z2.read("entries.json"))["entries"]) == 1
    assert not any(n.startswith("media/") for n in z2.namelist())
    other = await client.get("/api/v1/journal/export", params={"ids": e["id"]}, headers=OTHER)
    assert json.loads(zipfile.ZipFile(io.BytesIO(other.content)).read("entries.json"))["entries"] == []


async def test_account_export_contains_everything(client):
    await new_entry(client, title="In account export")
    r = await client.get("/api/v1/me/export", headers=DEMO)
    z = zipfile.ZipFile(io.BytesIO(r.content))
    account = json.loads(z.read("account.json"))
    assert account["profile"]["display_name"] == "Ananya"
    assert len(account["contacts"]) == 4 and account["occasions"]
    assert any(x.get("title") == "In account export" for x in json.loads(z.read("entries.json"))["entries"])


async def test_privacy_defaults(client):
    e = await new_entry(client)
    assert e["ai_allowed"] is False
    prefs = (await client.get("/api/v1/me/preferences", headers=DEMO)).json()
    assert prefs["journal_ai_enabled"] is False and prefs["hide_journal_previews"] is True
    assert prefs["vault_auto_lock_minutes"] == 5 and prefs["on_this_day_enabled"] is True
    bad = await client.patch("/api/v1/me/preferences", headers=DEMO, json={"vault_auto_lock_minutes": 0})
    assert bad.status_code == 422


async def test_account_deletion_removes_media(client, tmp_path):
    e = await new_entry(client)
    await client.post(f"/api/v1/journal/entries/{e['id']}/attachments", headers=DEMO, data={"kind": "photo"},
                      files={"file": ("p.jpg", jpeg_with_gps(), "image/jpeg")})
    assert any((tmp_path / "media").rglob("*.thumb"))
    r = await client.request("DELETE", "/api/v1/me", headers=DEMO, json={"confirm": "DELETE MY ACCOUNT"})
    assert r.status_code == 204
    assert not (tmp_path / "media" / str(DEMO_USER_ID)).exists()
