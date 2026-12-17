"""LLUVIA Journal: notebooks, categories, entries, calendar, On This Day and tags (spec §13, §16)."""

import uuid
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy import and_, delete, func, not_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile, local_today
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import (
    Contact, Journal, JournalAttachment, JournalCategory, JournalEntry, JournalEntryEmbedding, MoodRecord, Profile,
    UserPreferences, VaultKey, utcnow,
)
from app.schemas.journal import (
    CategoryCreate, CategoryOut, CategoryUpdate, EntryCreate, EntryOut, EntryPage, EntryType, EntryUpdate,
    JournalCalendar, JournalCreate, JournalDay, JournalOut, JournalUpdate, OnThisDay, OnThisDayItem, TagCount,
)
from app.services import journal_doc
from app.services.circle import bump, conflict
from app.services.memories import mark_source_deleted
from app.services.journal import (
    aware, ensure_default_journal, entry_out, get_owned_entry, is_sealed, summaries, wipe_entry,
)

router = APIRouter(prefix="/journal", tags=["journal"])

MAX_JOURNALS = 50
MAX_CATEGORIES = 100
MAX_RANGE_DAYS = 400
LETTER_TYPES = {"private_letter", "unsent_letter", "future_letter"}
EARLIEST = date(1900, 1, 1)


# ---------------------------------------------------------------------------
# Notebooks
# ---------------------------------------------------------------------------
async def _owned_journal(session: AsyncSession, owner_id: uuid.UUID, journal_id: uuid.UUID) -> Journal:
    j = await session.get(Journal, journal_id)
    if j is None or j.owner_id != owner_id or j.deleted_at is not None:
        raise ApiError(404, "not_found", "Journal not found.")
    return j


async def _name_taken(session: AsyncSession, model, owner_id: uuid.UUID, name: str, exclude: uuid.UUID | None) -> bool:
    stmt = select(model.id).where(model.owner_id == owner_id, func.lower(model.name) == name.lower())
    if model is Journal:
        stmt = stmt.where(Journal.deleted_at.is_(None))
    if exclude:
        stmt = stmt.where(model.id != exclude)
    return (await session.scalar(stmt)) is not None


async def _journals_out(session: AsyncSession, owner_id: uuid.UUID) -> list[JournalOut]:
    journals = (await session.scalars(
        select(Journal).where(Journal.owner_id == owner_id, Journal.deleted_at.is_(None))
        .order_by(Journal.is_default.desc(), Journal.sort_order, Journal.name))).all()
    counts = dict((await session.execute(
        select(JournalEntry.journal_id, func.count()).where(
            JournalEntry.owner_id == owner_id, JournalEntry.deleted_at.is_(None))
        .group_by(JournalEntry.journal_id))).all())
    return [JournalOut(id=j.id, name=j.name, colour=j.colour, is_default=j.is_default, sort_order=j.sort_order,
                       entry_count=counts.get(j.id, 0), version=j.version) for j in journals]


@router.get("/journals", response_model=list[JournalOut])
async def list_journals(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    await ensure_default_journal(session, profile.id)
    await session.commit()
    return await _journals_out(session, profile.id)


@router.post("/journals", response_model=JournalOut, status_code=201)
async def create_journal(body: JournalCreate, profile: Profile = Depends(current_profile),
                         session: AsyncSession = Depends(get_session)):
    await ensure_default_journal(session, profile.id)
    n = await session.scalar(select(func.count()).select_from(Journal).where(
        Journal.owner_id == profile.id, Journal.deleted_at.is_(None)))
    if n >= MAX_JOURNALS:
        raise ApiError(409, "journal_limit_reached", f"You can keep up to {MAX_JOURNALS} journals.")
    if await _name_taken(session, Journal, profile.id, body.name, None):
        raise ApiError(409, "name_taken", "You already have a journal with that name.")
    j = Journal(owner_id=profile.id, name=body.name, colour=body.colour, sort_order=n)
    session.add(j)
    await session.commit()
    return JournalOut(id=j.id, name=j.name, colour=j.colour, is_default=False, sort_order=j.sort_order,
                      entry_count=0, version=j.version)


@router.patch("/journals/{journal_id}", response_model=JournalOut)
async def update_journal(journal_id: uuid.UUID, body: JournalUpdate, profile: Profile = Depends(current_profile),
                         session: AsyncSession = Depends(get_session)):
    j = await _owned_journal(session, profile.id, journal_id)
    if body.version != j.version:
        current = next(o for o in await _journals_out(session, profile.id) if o.id == j.id)
        raise conflict("journal", current.model_dump(mode="json"))
    changes = body.model_dump(exclude_unset=True, exclude={"version"})
    if "name" in changes:
        changes["name"] = " ".join((changes["name"] or "").split())
        if not changes["name"]:
            raise ApiError(422, "validation_failed", "Give the journal a name.")
        if await _name_taken(session, Journal, profile.id, changes["name"], j.id):
            raise ApiError(409, "name_taken", "You already have a journal with that name.")
    for k, v in changes.items():
        setattr(j, k, v)
    bump(j)
    await session.commit()
    return next(o for o in await _journals_out(session, profile.id) if o.id == j.id)


@router.delete("/journals/{journal_id}", status_code=204)
async def delete_journal(journal_id: uuid.UUID, profile: Profile = Depends(current_profile),
                         session: AsyncSession = Depends(get_session)):
    """Removes the notebook only. Its entries move to your default journal — nothing is lost."""
    j = await _owned_journal(session, profile.id, journal_id)
    if j.is_default:
        raise ApiError(409, "default_journal", "Your main journal can't be deleted. Rename it instead.")
    default = await ensure_default_journal(session, profile.id)
    for e in (await session.scalars(select(JournalEntry).where(JournalEntry.journal_id == j.id))).all():
        e.journal_id = default.id
        bump(e)
    j.deleted_at = utcnow()
    bump(j)
    await session.commit()
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# Categories
# ---------------------------------------------------------------------------
async def _owned_category(session: AsyncSession, owner_id: uuid.UUID, category_id: uuid.UUID) -> JournalCategory:
    c = await session.get(JournalCategory, category_id)
    if c is None or c.owner_id != owner_id:
        raise ApiError(404, "not_found", "Category not found.")
    return c


@router.get("/categories", response_model=list[CategoryOut])
async def list_categories(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    return (await session.scalars(select(JournalCategory).where(JournalCategory.owner_id == profile.id)
                                  .order_by(func.lower(JournalCategory.name)))).all()


@router.post("/categories", response_model=CategoryOut, status_code=201)
async def create_category(body: CategoryCreate, profile: Profile = Depends(current_profile),
                          session: AsyncSession = Depends(get_session)):
    name = " ".join(body.name.split())
    if not name:
        raise ApiError(422, "validation_failed", "Name the category.")
    n = await session.scalar(select(func.count()).select_from(JournalCategory)
                             .where(JournalCategory.owner_id == profile.id))
    if n >= MAX_CATEGORIES:
        raise ApiError(409, "category_limit_reached", f"You can keep up to {MAX_CATEGORIES} categories.")
    if await _name_taken(session, JournalCategory, profile.id, name, None):
        raise ApiError(409, "name_taken", "You already have a category with that name.")
    c = JournalCategory(owner_id=profile.id, name=name)
    session.add(c)
    await session.commit()
    return c


@router.patch("/categories/{category_id}", response_model=CategoryOut)
async def update_category(category_id: uuid.UUID, body: CategoryUpdate, profile: Profile = Depends(current_profile),
                          session: AsyncSession = Depends(get_session)):
    c = await _owned_category(session, profile.id, category_id)
    if body.version != c.version:
        raise conflict("category", CategoryOut.model_validate(c).model_dump(mode="json"))
    name = " ".join(body.name.split())
    if not name:
        raise ApiError(422, "validation_failed", "Name the category.")
    if await _name_taken(session, JournalCategory, profile.id, name, c.id):
        raise ApiError(409, "name_taken", "You already have a category with that name.")
    c.name = name
    bump(c)
    await session.commit()
    return c


@router.delete("/categories/{category_id}", status_code=204)
async def delete_category(category_id: uuid.UUID, profile: Profile = Depends(current_profile),
                          session: AsyncSession = Depends(get_session)):
    """Entries in the category stay; they just lose the label."""
    c = await _owned_category(session, profile.id, category_id)
    for e in (await session.scalars(select(JournalEntry).where(JournalEntry.category_id == c.id))).all():
        e.category_id = None
        bump(e)
    await session.delete(c)
    await session.commit()
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# Entries
# ---------------------------------------------------------------------------
def _like(q: str) -> str:
    return "%" + q.lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


@router.get("/entries", response_model=EntryPage)
async def list_entries(
    journal_id: uuid.UUID | None = None,
    category_id: uuid.UUID | None = None,
    entry_type: list[EntryType] | None = Query(default=None),
    tag: str | None = Query(default=None, max_length=40),
    favourite: bool | None = None,
    pinned: bool | None = None,
    archived: Literal["exclude", "only", "include"] = "exclude",
    vault: Literal["include", "exclude", "only"] = "include",
    has: Literal["photo", "audio", "any"] | None = None,
    mood: str | None = Query(default=None, max_length=20),
    date_from: date | None = Query(default=None, alias="from"),
    date_to: date | None = Query(default=None, alias="to"),
    q: str | None = Query(default=None, max_length=200),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0, le=100_000),
    profile: Profile = Depends(current_profile),
    session: AsyncSession = Depends(get_session),
):
    E = JournalEntry
    conds = [E.owner_id == profile.id, E.deleted_at.is_(None)]
    if journal_id:
        conds.append(E.journal_id == journal_id)
    if category_id:
        conds.append(E.category_id == category_id)
    if entry_type:
        conds.append(E.entry_type.in_(entry_type))
    if favourite is not None:
        conds.append(E.is_favourite.is_(favourite))
    if pinned is not None:
        conds.append(E.is_pinned.is_(pinned))
    if archived == "exclude":
        conds.append(E.archived_at.is_(None))
    elif archived == "only":
        conds.append(E.archived_at.is_not(None))
    if vault == "exclude":
        conds.append(E.is_vault.is_(False))
    elif vault == "only":
        conds.append(E.is_vault.is_(True))
    if date_from:
        conds.append(E.entry_date >= date_from)
    if date_to:
        conds.append(E.entry_date <= date_to)
    if has:
        att = select(JournalAttachment.id).where(JournalAttachment.entry_id == E.id,
                                                 JournalAttachment.deleted_at.is_(None))
        if has != "any":
            att = att.where(JournalAttachment.kind == ("photo" if has == "photo" else "audio"))
        conds.append(att.exists())
    if mood:
        conds.append(select(MoodRecord.id).where(MoodRecord.entry_id == E.id, MoodRecord.mood == mood,
                                                 MoodRecord.deleted_at.is_(None)).exists())
    sealed = and_(E.entry_type == "future_letter", E.unlock_at.is_not(None), E.unlock_at > utcnow())
    if q and q.strip():
        pattern = _like(q.strip())
        # Sealed letters are never matched by their contents; Vault entries can't be (server has ciphertext only).
        conds += [not_(sealed), or_(func.lower(func.coalesce(E.title, "")).like(pattern, escape="\\"),
                                    func.lower(func.coalesce(E.body_text, "")).like(pattern, escape="\\"))]
    rows = (await session.scalars(select(E).where(*conds)
                                  .order_by(E.is_pinned.desc(), E.entry_date.desc(), E.created_at.desc()))).all()
    if tag:  # tags are an array column; match case-insensitively in Python (portable across SQLite/Postgres)
        t = tag.strip().lstrip("#").lower()
        rows = [e for e in rows if t in {x.lower() for x in e.tags or []}]
    page = list(rows[offset:offset + limit])
    return EntryPage(items=await summaries(session, page), total=len(rows), offset=offset, limit=limit)


async def _validate_links(session: AsyncSession, profile: Profile, journal_id, category_id, contact_id) -> None:
    if journal_id:
        await _owned_journal(session, profile.id, journal_id)
    if category_id:
        await _owned_category(session, profile.id, category_id)
    if contact_id:
        c = await session.get(Contact, contact_id)
        if c is None or c.owner_id != profile.id or c.deleted_at is not None:
            raise ApiError(404, "not_found", "That person isn't in your Circle.")


def _check_date(d: date, today: date) -> None:
    if not EARLIEST <= d <= today + timedelta(days=366):
        raise ApiError(422, "validation_failed", "Choose a date between 1900 and next year.")


def _check_unlock(entry_type: str, unlock_at: datetime | None) -> None:
    if entry_type == "future_letter":
        if unlock_at is None:
            return  # still a draft: it seals when an opening time is set
        unlock_at = aware(unlock_at)
        if unlock_at < utcnow() + timedelta(minutes=5):
            raise ApiError(422, "validation_failed", "Choose a time in the future for your letter to open.")
        if unlock_at > utcnow() + timedelta(days=365 * 50):
            raise ApiError(422, "validation_failed", "Letters can open up to 50 years from now.")
    elif unlock_at is not None:
        raise ApiError(422, "validation_failed", "Only letters to your future self have an opening date.")


@router.post("/entries", response_model=EntryOut, status_code=201)
async def create_entry(body: EntryCreate, request: Request, response: Response,
                       profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    """Create with a device-generated id. Sending the same id again returns the saved entry instead of a
    duplicate, so an offline queue can safely retry."""
    existing = await session.get(JournalEntry, body.id)
    if existing is not None:
        if existing.owner_id != profile.id:
            raise ApiError(409, "id_in_use", "That entry id can't be used. Generate a new one.")
        if existing.deleted_at is not None:
            raise ApiError(409, "entry_deleted", "This entry was deleted on another device.")
        response.status_code = 200
        return await entry_out(session, existing, str(request.base_url))

    today = local_today(profile)
    _check_date(body.entry_date, today)
    _check_unlock(body.entry_type, body.unlock_at)
    if body.entry_type not in LETTER_TYPES and (body.letter_recipient_contact_id or body.letter_recipient_label):
        raise ApiError(422, "validation_failed", "Only letters have a recipient.")
    await _validate_links(session, profile, body.journal_id, body.category_id, body.letter_recipient_contact_id)
    journal_id = body.journal_id or (await ensure_default_journal(session, profile.id)).id

    entry = JournalEntry(
        id=body.id, owner_id=profile.id, journal_id=journal_id, entry_type=body.entry_type,
        entry_date=body.entry_date, timezone=profile.timezone, is_favourite=body.is_favourite,
        is_pinned=body.is_pinned, unlock_at=body.unlock_at, exclude_from_resurfacing=body.exclude_from_resurfacing,
        tags=[],
    )
    if body.is_vault:
        key = await session.get(VaultKey, profile.id)
        if key is None:
            raise ApiError(409, "vault_not_set_up", "Set up your Private Vault first.")
        if key.key_id != body.vault_key_id:
            raise ApiError(409, "vault_key_mismatch", "This entry was locked with a different Vault key.")
        entry.is_vault = True
        entry.vault_ciphertext, entry.vault_nonce, entry.vault_key_id = (
            body.vault_ciphertext, body.vault_nonce, body.vault_key_id)
    else:
        doc, _ = journal_doc.normalise(body.body) if body.body is not None else (None, [])
        text = journal_doc.plain_text(doc)
        entry.title = (body.title or "").strip() or None
        entry.body, entry.body_text, entry.word_count = doc, text or None, journal_doc.word_count(text)
        entry.category_id, entry.tags, entry.ai_allowed = body.category_id, body.tags, body.ai_allowed
        entry.letter_recipient_contact_id = body.letter_recipient_contact_id
        entry.letter_recipient_label = (body.letter_recipient_label or "").strip() or None
    session.add(entry)
    await session.commit()
    return await entry_out(session, entry, str(request.base_url))


@router.get("/entries/{entry_id}", response_model=EntryOut)
async def get_entry(entry_id: uuid.UUID, request: Request, profile: Profile = Depends(current_profile),
                    session: AsyncSession = Depends(get_session)):
    entry = await get_owned_entry(session, profile.id, entry_id)
    return await entry_out(session, entry, str(request.base_url))


VAULT_PLAINTEXT_FIELDS = {"title", "body", "tags", "category_id", "ai_allowed", "letter_recipient_contact_id",
                          "letter_recipient_label"}
SEALED_ALLOWED = {"is_favourite", "is_pinned", "archived"}


@router.patch("/entries/{entry_id}", response_model=EntryOut)
async def update_entry(entry_id: uuid.UUID, body: EntryUpdate, request: Request,
                       profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    base_url = str(request.base_url)
    entry = await get_owned_entry(session, profile.id, entry_id, for_update=True)
    if body.version != entry.version:
        raise conflict("entry", (await entry_out(session, entry, base_url)).model_dump(mode="json"))
    changes = {k: getattr(body, k) for k in body.model_fields_set if k != "version"}
    if is_sealed(entry) and set(changes) - SEALED_ALLOWED:
        raise ApiError(409, "letter_sealed", "This letter is sealed until its opening date.")
    if entry.is_vault:
        if set(changes) & VAULT_PLAINTEXT_FIELDS:
            raise ApiError(422, "validation_failed", "Vault entries keep their content inside the ciphertext.")
    elif "vault_ciphertext" in changes or "vault_nonce" in changes:
        raise ApiError(422, "validation_failed", "Only Vault entries carry ciphertext.")

    await _validate_links(session, profile, changes.get("journal_id"), changes.get("category_id"),
                          changes.get("letter_recipient_contact_id"))
    if "entry_date" in changes:
        if changes["entry_date"] is None:
            raise ApiError(422, "validation_failed", "An entry needs a date.")
        _check_date(changes["entry_date"], local_today(profile))
    new_type = changes.get("entry_type") or entry.entry_type
    if "entry_type" in changes or "unlock_at" in changes:
        unlock = changes["unlock_at"] if "unlock_at" in changes else entry.unlock_at
        if new_type != "future_letter":
            unlock = None
        _check_unlock(new_type, unlock)
        entry.unlock_at = unlock
    if new_type not in LETTER_TYPES:
        entry.letter_recipient_contact_id = entry.letter_recipient_label = None
        changes.pop("letter_recipient_contact_id", None)
        changes.pop("letter_recipient_label", None)

    for field, value in changes.items():
        if field == "unlock_at":
            continue
        if field == "archived":
            entry.archived_at = (entry.archived_at or utcnow()) if value else None
        elif field == "body":
            doc, _ = journal_doc.normalise(value) if value is not None else (None, [])
            text = journal_doc.plain_text(doc)
            entry.body, entry.body_text, entry.word_count = doc, text or None, journal_doc.word_count(text)
        elif field in ("title", "letter_recipient_label"):
            setattr(entry, field, (value or "").strip() or None)
        elif field == "journal_id":
            entry.journal_id = value or (await ensure_default_journal(session, profile.id)).id
        elif field in ("entry_type", "entry_date", "is_favourite", "is_pinned", "exclude_from_resurfacing",
                       "ai_allowed", "tags"):
            if value is None:
                raise ApiError(422, "validation_failed", f"{field} can't be empty.")
            setattr(entry, field, value)
        else:  # nullable links and Vault ciphertext
            setattr(entry, field, value)
    bump(entry)
    if not entry.ai_allowed or entry.is_vault or is_sealed(entry):  # AI no longer allowed: drop its search vector
        await session.execute(delete(JournalEntryEmbedding).where(JournalEntryEmbedding.entry_id == entry.id))
    await session.commit()
    return await entry_out(session, entry, base_url)


@router.delete("/entries/{entry_id}", status_code=204)
async def delete_entry(entry_id: uuid.UUID, profile: Profile = Depends(current_profile),
                       session: AsyncSession = Depends(get_session),
                       derived_memories: Literal["keep", "delete"] = Query(default="keep")):
    """Memories the person approved from this entry are kept (marked "source deleted") unless they ask to
    delete them too. The apps ask before deleting an entry that has any."""
    entry = await get_owned_entry(session, profile.id, entry_id, for_update=True)
    await mark_source_deleted(session, profile.id, entry.id, delete_memories=derived_memories == "delete",
                              now=utcnow())
    await wipe_entry(session, entry)
    await session.commit()
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# Calendar, tags, On This Day
# ---------------------------------------------------------------------------
@router.get("/calendar", response_model=JournalCalendar)
async def journal_calendar(start: date, end: date, profile: Profile = Depends(current_profile),
                           session: AsyncSession = Depends(get_session)):
    if end < start or (end - start).days > MAX_RANGE_DAYS:
        raise ApiError(422, "validation_failed", f"Ask for up to {MAX_RANGE_DAYS} days, with end after start.")
    counts = dict((await session.execute(
        select(JournalEntry.entry_date, func.count()).where(
            JournalEntry.owner_id == profile.id, JournalEntry.deleted_at.is_(None),
            JournalEntry.archived_at.is_(None), JournalEntry.entry_date.between(start, end))
        .group_by(JournalEntry.entry_date))).all())
    moods: dict[date, list[str]] = defaultdict(list)
    for d, m in (await session.execute(
            select(MoodRecord.local_date, MoodRecord.mood).where(
                MoodRecord.owner_id == profile.id, MoodRecord.deleted_at.is_(None),
                MoodRecord.local_date.between(start, end)).order_by(MoodRecord.recorded_at))).all():
        moods[d].append(m)
    days = sorted(set(counts) | set(moods))
    return JournalCalendar(start=start, end=end, days=[
        JournalDay(date=d, entry_count=counts.get(d, 0), moods=moods.get(d, [])) for d in days])


@router.get("/tags", response_model=list[TagCount])
async def list_tags(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    counter: Counter[str] = Counter()
    display: dict[str, str] = {}
    for tags in (await session.scalars(select(JournalEntry.tags).where(
            JournalEntry.owner_id == profile.id, JournalEntry.deleted_at.is_(None)))).all():
        for t in tags or []:
            counter[t.lower()] += 1
            display.setdefault(t.lower(), t)
    return [TagCount(tag=display[k], count=n) for k, n in sorted(counter.items(), key=lambda kv: (-kv[1], kv[0]))]


@router.get("/on-this-day", response_model=OnThisDay)
async def on_this_day(on: date | None = Query(default=None, alias="date"), profile: Profile = Depends(current_profile),
                      session: AsyncSession = Depends(get_session)):
    """Entries from this calendar day in earlier years. Vault entries, sealed letters, archived entries and
    anything the person excluded are never resurfaced (spec §16.2)."""
    day = on or local_today(profile)
    prefs = await session.get(UserPreferences, profile.id)
    if not prefs.on_this_day_enabled:
        return OnThisDay(enabled=False, date=day, items=[])
    excluded = set(prefs.on_this_day_excluded_dates or [])
    rows = (await session.scalars(select(JournalEntry).where(
        JournalEntry.owner_id == profile.id, JournalEntry.deleted_at.is_(None), JournalEntry.archived_at.is_(None),
        JournalEntry.is_vault.is_(False), JournalEntry.exclude_from_resurfacing.is_(False),
        JournalEntry.entry_date < date(day.year, 1, 1),
    ).order_by(JournalEntry.entry_date.desc()))).all()
    matches = [e for e in rows if (e.entry_date.month, e.entry_date.day) == (day.month, day.day)
               and e.entry_date.isoformat() not in excluded and not is_sealed(e)]
    items = await summaries(session, matches[:20])
    return OnThisDay(enabled=True, date=day, items=[
        OnThisDayItem(years_ago=day.year - s.entry_date.year, entry=s) for s in items])
