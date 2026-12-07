"""LLUVIA Circle API: contacts, groups, duplicates, merging, imports, occasions, calendar."""

import uuid
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import select

from app.core.db import session_scope
from app.dev_seed import DEMO_USER_ID
from app.models import Contact, Occasion
from app.worker import purge_deleted_circle_records
from tests.conftest import auth

DEMO = auth(DEMO_USER_ID)
API = "/api/v1"


async def create(client, headers=DEMO, **body):
    res = await client.post(f"{API}/contacts", headers=headers, json={"first_name": "Test", **body})
    assert res.status_code == 201, res.text
    return res.json()


async def contacts(client, headers=DEMO, **params):
    res = await client.get(f"{API}/contacts", headers=headers, params=params)
    assert res.status_code == 200, res.text
    return res.json()


# ---------------------------------------------------------------------------
# Manual creation, editing, deletion
# ---------------------------------------------------------------------------
async def test_create_normalises_and_adds_birthday(client):
    c = await create(client, first_name="Priya", last_name="Sharma", phones=["98765 43210", "12-34"],
                     emails=["  Priya@Example.COM"], birthday={"month": 5, "day": 12},
                     relationship_type="classmate", preferences={"interests": ["Music", "music", " Art "]})
    assert c["display_name"] == "Priya Sharma"
    assert c["phones"] == ["+919876543210", "12-34"]          # IN from the profile's timezone; bad one kept as typed
    assert c["emails"] == ["priya@example.com"]
    assert c["sources"] == ["manual"]
    assert c["preferences"]["interests"] == ["Music", "Art"]
    assert c["preferences"]["ai_allowed_fields"] == []          # AI sees nothing until the user allows it
    [bday] = c["occasions"]
    assert (bday["kind"], bday["title"], bday["month"], bday["day"], bday["year"]) == (
        "birthday", "Priya's Birthday", 5, 12, None)
    assert (await contacts(client))["total"] == 5


async def test_create_requires_a_name(client):
    res = await client.post(f"{API}/contacts", headers=DEMO, json={"phones": ["9876543210"]})
    assert res.status_code == 422 and res.json()["error"]["code"] == "validation_failed"


async def test_create_is_idempotent(client):
    headers = {**DEMO, "Idempotency-Key": "create-key-123"}
    first = await client.post(f"{API}/contacts", headers=headers, json={"first_name": "Once"})
    again = await client.post(f"{API}/contacts", headers=headers, json={"first_name": "Once"})
    assert first.status_code == again.status_code == 201
    assert first.json()["id"] == again.json()["id"]
    assert (await contacts(client, q="Once"))["total"] == 1


async def test_free_plan_limit_is_enforced(client):
    user = auth(uuid.uuid4())
    for i in range(25):
        await create(client, user, first_name=f"P{i}")
    res = await client.post(f"{API}/contacts", headers=user, json={"first_name": "One too many"})
    assert res.status_code == 409
    body = res.json()["error"]
    assert body["code"] == "contact_limit_reached" and body["details"] == {"used": 25, "limit": 25, "requested": 1}


async def test_update_with_version_conflict(client):
    c = await create(client, first_name="Asha")
    ok = await client.patch(f"{API}/contacts/{c['id']}", headers=DEMO,
                            json={"version": c["version"], "nickname": "Ash", "phones": ["+44 20 7946 0958"]})
    assert ok.status_code == 200
    assert ok.json()["nickname"] == "Ash" and ok.json()["phones"] == ["+442079460958"]
    assert ok.json()["version"] == c["version"] + 1
    stale = await client.patch(f"{API}/contacts/{c['id']}", headers=DEMO,
                               json={"version": c["version"], "nickname": "Overwrite"})
    assert stale.status_code == 409
    err = stale.json()["error"]
    assert err["code"] == "version_conflict" and err["details"]["current"]["nickname"] == "Ash"


async def test_archive_search_filter_and_sort(client):
    data = await contacts(client, q="rohit")
    assert [c["display_name"] for c in data["items"]] == ["Rohit Sharma (Demo)"]
    assert (await contacts(client, q="98000 00002"))["items"][0]["display_name"] == "Meera Iyer (Demo)"
    assert (await contacts(client, q="kabir.demo@"))["total"] == 1
    assert (await contacts(client, relationship="family"))["items"][0]["display_name"] == "Amma (Demo)"
    by_date = [c["display_name"] for c in (await contacts(client, sort="next_occasion"))["items"]]
    assert by_date[0] == "Rohit Sharma (Demo)"
    assert (await contacts(client))["contacts_used"] == 4

    rohit = (await contacts(client, q="rohit"))["items"][0]
    await client.patch(f"{API}/contacts/{rohit['id']}", headers=DEMO, json={"version": rohit["version"],
                                                                          "archived": True})
    assert (await contacts(client))["total"] == 3
    assert [c["display_name"] for c in (await contacts(client, archived="only"))["items"]] == ["Rohit Sharma (Demo)"]
    dash = (await client.get(f"{API}/dashboard/summary", headers=DEMO)).json()
    assert all(o["title"] != "Rohit's Birthday" for o in dash["upcoming_occasions"])
    assert dash["stats"]["circle_count"] == 3


async def test_delete_hides_contact_and_occasions(client):
    c = await create(client, first_name="Gone", birthday={"month": 1, "day": 1})
    assert (await client.delete(f"{API}/contacts/{c['id']}", headers=DEMO)).status_code == 204
    assert (await client.get(f"{API}/contacts/{c['id']}", headers=DEMO)).status_code == 404
    cal = (await client.get(f"{API}/calendar", headers=DEMO,
                            params={"start": "2027-01-01", "end": "2027-01-31"})).json()
    assert all(i["contact_id"] != c["id"] for i in cal["items"])


async def test_other_users_cannot_touch_contacts(client):
    mine = await create(client, first_name="Private")
    other = auth(uuid.uuid4())
    assert (await client.get(f"{API}/contacts/{mine['id']}", headers=other)).status_code == 404
    assert (await client.patch(f"{API}/contacts/{mine['id']}", headers=other,
                               json={"version": 1, "nickname": "x"})).status_code == 404
    assert (await client.delete(f"{API}/contacts/{mine['id']}", headers=other)).status_code == 404
    own = await create(client, other, first_name="Theirs")
    merge = await client.post(f"{API}/contacts/merge", headers=other,
                              json={"primary_id": own["id"], "merge_ids": [mine["id"]]})
    assert merge.status_code == 404
    assert (await client.post(f"{API}/occasions", headers=other, json={
        "contact_id": mine["id"], "kind": "birthday", "date": {"month": 1, "day": 2}})).status_code == 404
    assert (await contacts(client, other))["total"] == 1


# ---------------------------------------------------------------------------
# Groups & bulk actions
# ---------------------------------------------------------------------------
async def test_groups_and_bulk(client):
    groups = (await client.get(f"{API}/groups", headers=DEMO)).json()
    assert [(g["name"], g["member_count"]) for g in groups] == [("Family", 1)]
    work = await client.post(f"{API}/groups", headers=DEMO, json={"name": " Work  friends "})
    assert work.status_code == 201 and work.json()["name"] == "Work friends"
    dup = await client.post(f"{API}/groups", headers=DEMO, json={"name": "work FRIENDS"})
    assert dup.status_code == 409

    ids = [c["id"] for c in (await contacts(client))["items"][:2]]
    gid = work.json()["id"]
    res = await client.post(f"{API}/contacts/bulk", headers=DEMO,
                            json={"action": "add_to_group", "contact_ids": ids, "group_id": gid})
    assert res.json() == {"affected": 2}
    assert (await contacts(client, group_id=gid))["total"] == 2
    await client.post(f"{API}/contacts/bulk", headers=DEMO, json={"action": "favourite", "contact_ids": ids})
    assert (await contacts(client, favourite=True))["total"] == 2

    assert (await client.delete(f"{API}/groups/{gid}", headers=DEMO)).status_code == 204
    assert (await contacts(client))["total"] == 4      # deleting a group never deletes people

    other = auth(uuid.uuid4())
    theirs = await client.post(f"{API}/groups", headers=other, json={"name": "Mine"})
    steal = await client.post(f"{API}/groups/{theirs.json()['id']}/members", headers=other,
                              json={"contact_ids": ids[:1]})
    assert steal.status_code == 404


# ---------------------------------------------------------------------------
# Duplicates & merging
# ---------------------------------------------------------------------------
async def test_duplicate_suggestions_and_dismiss(client):
    await create(client, first_name="R", display_name="Rohit S", phones=["+91 98000 00001"])
    await create(client, display_name="Kabir Rao (Demo)")
    found = (await client.get(f"{API}/contacts/duplicates", headers=DEMO)).json()
    strengths = sorted((s["strength"], s["reasons"][0]) for s in found)
    assert strengths == [("possible", "same name"), ("strong", "same phone number")]
    possible = next(s for s in found if s["strength"] == "possible")
    res = await client.post(f"{API}/contacts/duplicates/dismiss", headers=DEMO,
                            json={"contact_ids": [c["id"] for c in possible["contacts"]]})
    assert res.status_code == 204
    assert len((await client.get(f"{API}/contacts/duplicates", headers=DEMO)).json()) == 1


async def test_merge_preserves_everything(client):
    rohit = (await contacts(client, q="rohit"))["items"][0]
    dup = await create(client, display_name="Rohit (work)", first_name="Rohit", phones=["9800000001", "9800000099"],
                       emails=["rohit@work.test"], organisation="Acme", notes="Loves filter coffee",
                       ai_context_allowed=False, birthday={"month": 9, "day": 9},
                       preferences={"interests": ["Cricket"], "ai_allowed_fields": ["interests"]})
    family = (await client.get(f"{API}/groups", headers=DEMO)).json()[0]["id"]
    await client.post(f"{API}/groups/{family}/members", headers=DEMO, json={"contact_ids": [dup["id"]]})
    # A second birthday on the same day as Rohit's existing one must be retired, not duplicated.
    rohit_bday = (await client.get(f"{API}/contacts/{rohit['id']}", headers=DEMO)).json()["occasions"][0]
    await client.post(f"{API}/occasions", headers=DEMO, json={
        "contact_id": dup["id"], "kind": "birthday", "date": {"month": rohit_bday["month"], "day": rohit_bday["day"]}})

    headers = {**DEMO, "Idempotency-Key": "merge-key-0001"}
    body = {"primary_id": rohit["id"], "merge_ids": [dup["id"]], "field_sources": {"organisation": dup["id"]}}
    res = await client.post(f"{API}/contacts/merge", headers=headers, json=body)
    assert res.status_code == 200, res.text
    merged = res.json()
    assert merged["display_name"] == "Rohit Sharma (Demo)"
    assert merged["phones"] == ["+919800000001", "+919800000099"]
    assert merged["emails"] == ["rohit.demo@lluvia.test", "rohit@work.test"]
    assert merged["organisation"] == "Acme"
    assert "Loves filter coffee" in merged["notes"]
    assert merged["ai_context_allowed"] is False               # stricter privacy choice wins
    assert merged["preferences"]["interests"] == ["Cricket"]
    assert merged["preferences"]["ai_allowed_fields"] == []   # only what every record allowed
    assert family in merged["group_ids"]
    kinds = sorted((o["kind"], o["month"], o["day"]) for o in merged["occasions"])
    assert kinds == sorted([("birthday", rohit_bday["month"], rohit_bday["day"]), ("birthday", 9, 9)])
    assert (await client.get(f"{API}/contacts/{dup['id']}", headers=DEMO)).status_code == 404
    async with session_scope() as session:
        assert (await session.get(Contact, uuid.UUID(dup["id"]))).merged_into_id == uuid.UUID(rohit["id"])
    again = await client.post(f"{API}/contacts/merge", headers=headers, json=body)
    assert again.status_code == 200 and again.json()["id"] == rohit["id"]


# ---------------------------------------------------------------------------
# Imports
# ---------------------------------------------------------------------------
CANDIDATES = [
    {"display_name": "Rohit From Phone", "phones": ["+91 98000 00001"], "organisation": "Should Fill",
     "birthday": {"month": 3, "day": 3}},
    {"display_name": "Amma (Demo)", "phones": ["+91 90000 00077"]},
    {"first_name": "Neha", "last_name": "Kapoor", "phones": ["99999 88888", "12-34", "xx"], "emails": ["NEHA@x.test"]},
    {"display_name": "Neha again", "emails": ["neha@x.test"]},
]


async def test_import_preview_classifies(client):
    res = await client.post(f"{API}/contacts/imports/preview", headers=DEMO,
                            json={"source": "android_contacts", "candidates": CANDIDATES})
    assert res.status_code == 200, res.text
    data = res.json()
    assert [i["status"] for i in data["items"]] == ["duplicate", "possible_duplicate", "new", "already_in_import"]
    rohit = data["items"][0]
    assert rohit["match"]["display_name"] == "Rohit Sharma (Demo)" and rohit["match"]["reasons"] == ["same phone number"]
    assert set(rohit["new_fields"]) == {"organisation"}         # Rohit already has a birthday
    neha = data["items"][2]
    assert neha["candidate"]["phones"] == ["+919999988888", "12-34"] and neha["unrecognised_phones"] == ["12-34"]
    assert neha["candidate"]["emails"] == ["neha@x.test"] and neha["candidate"]["display_name"] == "Neha Kapoor"
    assert (data["contacts_used"], data["contacts_limit"], data["remaining"]) == (4, 25, 21)


async def test_import_commit_merge_create_skip_and_idempotency(client):
    rohit = (await contacts(client, q="rohit"))["items"][0]
    items = [
        {"candidate": CANDIDATES[0], "action": "merge", "merge_into_id": rohit["id"]},
        {"candidate": CANDIDATES[1], "action": "skip"},
        {"candidate": {**CANDIDATES[2], "external_id": "dev-42"}, "action": "create", "fields": ["phones", "birthday"]},
    ]
    headers = {**DEMO, "Idempotency-Key": "import-key-0001"}
    res = await client.post(f"{API}/contacts/imports/commit", headers=headers,
                            json={"source": "android_contacts", "items": items})
    assert res.status_code == 200, res.text
    summary = res.json()
    assert (summary["created"], summary["merged"], summary["skipped"]) == (1, 1, 1)
    again = await client.post(f"{API}/contacts/imports/commit", headers=headers,
                              json={"source": "android_contacts", "items": items})
    assert again.json()["batch_id"] == summary["batch_id"]
    assert (await contacts(client))["total"] == 5                # replay created nothing new

    neha = (await client.get(f"{API}/contacts/{summary['created_ids'][0]}", headers=DEMO)).json()
    assert neha["emails"] == []                                  # field-level selection respected
    assert neha["sources"] == ["android_contacts"]
    updated = (await client.get(f"{API}/contacts/{rohit['id']}", headers=DEMO)).json()
    assert updated["organisation"] == "Should Fill"              # empty field filled
    assert updated["display_name"] == "Rohit Sharma (Demo)"      # existing data never overwritten
    assert len([o for o in updated["occasions"] if o["kind"] == "birthday"]) == 1
    assert set(updated["sources"]) == {"manual", "android_contacts"}

    history = (await client.get(f"{API}/contacts/imports", headers=DEMO)).json()
    assert len(history) == 1 and history[0]["imported_count"] == 1 and history[0]["status"] == "completed"


async def test_import_respects_limit_atomically(client):
    items = [{"candidate": {"display_name": f"Bulk {i}"}, "action": "create"} for i in range(22)]
    res = await client.post(f"{API}/contacts/imports/commit", headers=DEMO,
                            json={"source": "csv", "items": items})
    assert res.status_code == 409 and res.json()["error"]["details"]["requested"] == 22
    assert (await contacts(client))["total"] == 4                # nothing partially imported


async def test_parse_upload(client):
    vcf = b"BEGIN:VCARD\nVERSION:3.0\nFN:Zara\nTEL:+91 98111 22233\nEND:VCARD\n"
    res = await client.post(f"{API}/contacts/imports/parse", headers=DEMO,
                            files={"file": ("contacts.vcf", vcf, "text/vcard")})
    assert res.status_code == 200 and res.json()["source"] == "vcard"
    assert res.json()["candidates"][0]["display_name"] == "Zara"
    csv_res = await client.post(f"{API}/contacts/imports/parse", headers=DEMO,
                                files={"file": ("c.csv", b"Name,Phone\nZed,9811122233\n", "text/csv")})
    assert csv_res.json()["source"] == "csv"
    bad = await client.post(f"{API}/contacts/imports/parse", headers=DEMO,
                            files={"file": ("x.csv", b"a,b\n1,2\n", "text/csv")})
    assert bad.status_code == 422 and bad.json()["error"]["code"] == "unreadable_file"


# ---------------------------------------------------------------------------
# Occasions & calendar
# ---------------------------------------------------------------------------
async def test_occasion_rules(client):
    c = await create(client, first_name="Leap")
    no_year = await client.post(f"{API}/occasions", headers=DEMO, json={
        "contact_id": c["id"], "kind": "custom", "title": "Trip", "recurrence": "none",
        "date": {"month": 6, "day": 1}})
    assert no_year.status_code == 422
    bad_date = await client.post(f"{API}/occasions", headers=DEMO, json={
        "kind": "custom", "title": "Nope", "date": {"year": 2027, "month": 2, "day": 30}})
    assert bad_date.status_code == 422
    leap = await client.post(f"{API}/occasions", headers=DEMO, json={
        "contact_id": c["id"], "kind": "birthday", "date": {"year": 2000, "month": 2, "day": 29},
        "feb29_policy": "mar1", "notes": "private note"})
    assert leap.status_code == 201 and leap.json()["title"] == "Leap's Birthday"

    cal = (await client.get(f"{API}/calendar", headers=DEMO,
                            params={"start": "2027-02-01", "end": "2027-03-31", "contact_id": c["id"]})).json()
    assert [(i["date"], i["years"]) for i in cal["items"]] == [("2027-03-01", 27)]
    leap_year = (await client.get(f"{API}/calendar", headers=DEMO,
                                  params={"start": "2028-02-01", "end": "2028-03-31",
                                          "contact_id": c["id"]})).json()
    assert [i["date"] for i in leap_year["items"]] == ["2028-02-29"]
    too_long = await client.get(f"{API}/calendar", headers=DEMO, params={"start": "2027-01-01", "end": "2029-01-01"})
    assert too_long.status_code == 422

    occ = leap.json()
    stale = await client.patch(f"{API}/occasions/{occ['id']}", headers=DEMO,
                               json={"version": occ["version"] + 5, "title": "x"})
    assert stale.status_code == 409
    ok = await client.patch(f"{API}/occasions/{occ['id']}", headers=DEMO,
                            json={"version": occ["version"], "reminder_offsets_days": [1, 14, 1]})
    assert ok.json()["reminder_offsets_days"] == [14, 1]

    ics = await client.get(f"{API}/calendar/export.ics", headers=DEMO)
    assert ics.status_code == 200 and ics.headers["content-type"].startswith("text/calendar")
    assert "Leap's Birthday" in ics.text and "BYYEARDAY=60" in ics.text
    assert "private note" not in ics.text and "+91" not in ics.text   # no notes or contact details exported

    assert (await client.delete(f"{API}/occasions/{occ['id']}", headers=DEMO)).status_code == 204
    assert (await client.get(f"{API}/occasions", headers=DEMO, params={"contact_id": c["id"]})).json() == []


async def test_default_calendar_is_current_month(client):
    res = (await client.get(f"{API}/calendar", headers=DEMO)).json()
    assert res["start"].endswith("-01")
    assert all(res["start"] <= i["date"] <= res["end"] for i in res["items"])


async def test_purge_job_removes_old_deleted_records(client):
    old = await create(client, first_name="Old", birthday={"month": 1, "day": 1})
    recent = await create(client, first_name="Recent")
    await client.delete(f"{API}/contacts/{old['id']}", headers=DEMO)
    await client.delete(f"{API}/contacts/{recent['id']}", headers=DEMO)
    async with session_scope() as session:
        row = await session.get(Contact, uuid.UUID(old["id"]))
        row.deleted_at = datetime.now(UTC) - timedelta(days=31)
        for o in (await session.scalars(select(Occasion).where(Occasion.contact_id == row.id))).all():
            o.deleted_at = row.deleted_at
        await session.commit()
    async with session_scope() as session:
        assert await purge_deleted_circle_records(session, datetime.now(UTC)) == 2
    async with session_scope() as session:
        assert await session.get(Contact, uuid.UUID(old["id"])) is None
        assert await session.get(Contact, uuid.UUID(recent["id"])) is not None
