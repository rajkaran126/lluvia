"""LLUVIA Circle domain logic: limits, normalisation, duplicate detection, merging, serialisation."""

from __future__ import annotations

import re
import uuid
from collections import defaultdict
from dataclasses import dataclass
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.models import (
    PREFERENCE_FIELDS, AuditLog, Contact, ContactDuplicateDismissal, ContactGroupMember, ContactPreferences,
    ContactSourceLink, Occasion, Profile, SubscriptionPlan, utcnow,
)
from app.schemas.circle import (
    ContactDetailOut, ContactOut, ContactPreferencesIO, ImportCandidate, OccasionOut, PartialDate,
)
from app.services.accounts import get_live_subscription
from app.services.occasions import UNKNOWN_YEAR, next_for
from app.services.phones import clean_phone, default_region, dedupe, normalise_email, phone_match_key

OCCASION_TITLES = {"birthday": "{name}'s Birthday", "anniversary": "{name}'s Anniversary"}


# ---------------------------------------------------------------------------
# Plan limits (shared by manual creation and every import path — spec §29)
# ---------------------------------------------------------------------------
async def contact_usage(session: AsyncSession, owner_id: uuid.UUID) -> tuple[int, int]:
    subscription = await get_live_subscription(session, owner_id)
    plan = await session.get(SubscriptionPlan, subscription.plan_code if subscription else "free")
    limit = int(plan.limits["contacts"]) if plan else 25
    used = await session.scalar(
        select(func.count()).select_from(Contact).where(Contact.owner_id == owner_id, Contact.deleted_at.is_(None))
    ) or 0
    return used, limit


async def lock_owner(session: AsyncSession, owner_id: uuid.UUID) -> None:
    """Serialise limit-sensitive writes per account (Postgres row lock; SQLite serialises writes anyway).

    Without this, two concurrent imports could each see room for 10 contacts and together exceed the limit.
    """
    await session.execute(select(Profile.id).where(Profile.id == owner_id).with_for_update())


async def ensure_capacity(session: AsyncSession, owner_id: uuid.UUID, adding: int) -> tuple[int, int]:
    used, limit = await contact_usage(session, owner_id)
    if used + adding > limit:
        raise ApiError(409, "contact_limit_reached",
                       f"Your plan includes {limit} people in your Circle. You have room for {max(limit - used, 0)}.",
                       {"used": used, "limit": limit, "requested": adding})
    return used, limit


# ---------------------------------------------------------------------------
# Normalisation
# ---------------------------------------------------------------------------
def region_for(profile: Profile) -> str | None:
    return default_region(profile.country_code, profile.timezone)


def normalise_phones(raw: list[str], region: str | None) -> tuple[list[str], list[str]]:
    """(stored phones, phones we couldn't recognise). Unrecognised numbers are still stored as typed."""
    stored, unrecognised = [], []
    for value in raw:
        cleaned, ok = clean_phone(value, region)
        if not cleaned or not any(ch.isdigit() for ch in cleaned):
            continue  # no digits at all: not a phone number
        stored.append(cleaned)
        if not ok:
            unrecognised.append(cleaned)
    return dedupe(stored, phone_match_key), unrecognised


def normalise_emails(raw: list[str]) -> list[str]:
    return dedupe([e for e in (normalise_email(v) for v in raw) if e])


def name_key(name: str) -> str:
    return re.sub(r"[^\w]+", " ", (name or "").casefold()).strip()


def split_display_name(display: str) -> tuple[str, str]:
    parts = display.strip().split()
    if len(parts) <= 1:
        return (parts[0] if parts else ""), ""
    return " ".join(parts[:-1]), parts[-1]


def compose_display_name(display: str | None, first: str, last: str) -> str:
    return ((display or "").strip() or " ".join(p for p in (first.strip(), last.strip()) if p))[:120]


def normalise_candidate(c: ImportCandidate, region: str | None) -> tuple[ImportCandidate, list[str]]:
    phones, unrecognised = normalise_phones(c.phones, region)
    data = c.model_dump()
    data.update(
        phones=phones,
        emails=normalise_emails(c.emails),
        first_name=c.first_name.strip()[:120],
        last_name=c.last_name.strip()[:120],
        display_name=compose_display_name(c.display_name, c.first_name, c.last_name) or (
            (c.organisation or "").strip()[:120] or (phones[0] if phones else "")),
        nickname=(c.nickname or "").strip()[:120] or None,
        organisation=(c.organisation or "").strip()[:120] or None,
        job_title=(c.job_title or "").strip()[:120] or None,
    )
    return ImportCandidate.model_validate(data), unrecognised


# ---------------------------------------------------------------------------
# Duplicate detection (spec §9): exact phone / exact email = strong; same name = suggestion only.
# ---------------------------------------------------------------------------
def match_reasons(phones: list[str], emails: list[str], name: str, contact: Contact) -> tuple[str | None, list[str]]:
    reasons: list[str] = []
    their_phones = {phone_match_key(p) for p in contact.phones or []}
    if any(phone_match_key(p) in their_phones for p in phones):
        reasons.append("same phone number")
    their_emails = {e.lower() for e in contact.emails or []}
    if any(e.lower() in their_emails for e in emails):
        reasons.append("same email")
    if reasons:
        return "strong", reasons
    if name and name_key(name) == name_key(contact.display_name):
        return "possible", ["same name"]
    return None, []


def find_match(candidate: ImportCandidate, contacts: list[Contact]) -> tuple[str | None, Contact | None, list[str]]:
    best: tuple[str | None, Contact | None, list[str]] = (None, None, [])
    for contact in contacts:
        strength, reasons = match_reasons(candidate.phones, candidate.emails, candidate.display_name, contact)
        if strength == "strong":
            return strength, contact, reasons
        if strength == "possible" and best[0] is None:
            best = (strength, contact, reasons)
    return best


@dataclass
class Suggestion:
    ids: tuple[uuid.UUID, uuid.UUID]
    strength: str
    reasons: list[str]


async def duplicate_suggestions(session: AsyncSession, owner_id: uuid.UUID) -> list[Suggestion]:
    contacts = await owned_contacts(session, owner_id)
    dismissed = {
        (row.contact_a, row.contact_b) for row in (await session.scalars(
            select(ContactDuplicateDismissal).where(ContactDuplicateDismissal.owner_id == owner_id))).all()
    }
    out: list[Suggestion] = []
    for i, a in enumerate(contacts):
        for b in contacts[i + 1:]:
            pair = tuple(sorted((a.id, b.id), key=str))
            if pair in dismissed:
                continue
            strength, reasons = match_reasons(a.phones or [], a.emails or [], a.display_name, b)
            if strength:
                out.append(Suggestion(ids=pair, strength=strength, reasons=reasons))  # type: ignore[arg-type]
    out.sort(key=lambda s: (s.strength != "strong",))
    return out


def ordered_pair(a: uuid.UUID, b: uuid.UUID) -> tuple[uuid.UUID, uuid.UUID]:
    return tuple(sorted((a, b), key=str))  # type: ignore[return-value]


# ---------------------------------------------------------------------------
# Loading
# ---------------------------------------------------------------------------
async def owned_contacts(session: AsyncSession, owner_id: uuid.UUID) -> list[Contact]:
    return list((await session.scalars(
        select(Contact).where(Contact.owner_id == owner_id, Contact.deleted_at.is_(None))
        .order_by(Contact.created_at)
    )).all())


async def get_owned_contact(session: AsyncSession, owner_id: uuid.UUID, contact_id: uuid.UUID,
                            for_update: bool = False) -> Contact:
    """`for_update` row-locks (Postgres) so a version check and the write that follows are atomic."""
    stmt = select(Contact).where(Contact.id == contact_id)
    if for_update:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    contact = await session.scalar(stmt)
    if contact is None or contact.owner_id != owner_id or contact.deleted_at is not None:
        raise ApiError(404, "not_found", "Contact not found.")
    return contact


def conflict(entity: str, current: dict) -> ApiError:
    return ApiError(409, "version_conflict",
                    f"This {entity} was changed on another device. Review the latest version and try again.",
                    {"current": current})


# ---------------------------------------------------------------------------
# Occasions
# ---------------------------------------------------------------------------
def partial_to_date(p: PartialDate) -> tuple[date, bool]:
    return date(p.year or UNKNOWN_YEAR, p.month, p.day), p.year is not None


def occasion_out(o: Occasion, today: date) -> OccasionOut:
    nxt = next_for(o.occasion_date, o.recurrence or "yearly", today, o.feb29_policy or "feb28")
    return OccasionOut(
        id=o.id, contact_id=o.contact_id, kind=o.kind, title=o.title,
        month=o.occasion_date.month, day=o.occasion_date.day,
        year=o.occasion_date.year if o.year_known else None,
        recurrence=o.recurrence or "yearly", feb29_policy=o.feb29_policy or "feb28",
        reminder_offsets_days=list(o.reminder_offsets_days or []), notes=o.notes,
        next_date=nxt, days_until=(nxt - today).days if nxt else None, version=o.version,
    )


def occasion_title(kind: str, contact_name: str | None, title: str | None) -> str:
    if title and title.strip():
        return title.strip()[:120]
    first = (contact_name or "").split(" ")[0] or "Someone"
    return OCCASION_TITLES.get(kind, "{name}'s Occasion").format(name=first)[:120]


def add_partial_occasion(session: AsyncSession, owner: Profile, contact: Contact, kind: str,
                         when: PartialDate) -> Occasion:
    d, year_known = partial_to_date(when)
    occasion = Occasion(owner_id=owner.id, contact_id=contact.id, kind=kind,
                        title=occasion_title(kind, contact.first_name or contact.display_name, None),
                        occasion_date=d, year_known=year_known, timezone=owner.timezone, recurrence="yearly")
    session.add(occasion)
    return occasion


# ---------------------------------------------------------------------------
# Serialisation (batched: one query per related table, not per contact)
# ---------------------------------------------------------------------------
@dataclass
class Related:
    groups: dict[uuid.UUID, list[uuid.UUID]]
    sources: dict[uuid.UUID, list[str]]
    occasions: dict[uuid.UUID, list[Occasion]]


async def load_related(session: AsyncSession, contact_ids: list[uuid.UUID]) -> Related:
    groups: dict[uuid.UUID, list[uuid.UUID]] = defaultdict(list)
    sources: dict[uuid.UUID, list[str]] = defaultdict(list)
    occasions: dict[uuid.UUID, list[Occasion]] = defaultdict(list)
    if contact_ids:
        for m in (await session.scalars(
                select(ContactGroupMember).where(ContactGroupMember.contact_id.in_(contact_ids)))).all():
            groups[m.contact_id].append(m.group_id)
        for link in (await session.scalars(
                select(ContactSourceLink).where(ContactSourceLink.contact_id.in_(contact_ids)))).all():
            if link.source not in sources[link.contact_id]:
                sources[link.contact_id].append(link.source)
        for o in (await session.scalars(select(Occasion).where(
                Occasion.contact_id.in_(contact_ids), Occasion.deleted_at.is_(None)))).all():
            occasions[o.contact_id].append(o)
    return Related(groups, sources, occasions)


def contact_out(c: Contact, related: Related, today: date) -> ContactOut:
    occ = [occasion_out(o, today) for o in related.occasions.get(c.id, [])]
    upcoming = sorted((o for o in occ if o.days_until is not None), key=lambda o: o.days_until)
    return ContactOut(
        id=c.id, display_name=c.display_name, first_name=c.first_name, last_name=c.last_name,
        nickname=c.nickname, relationship_type=c.relationship_type, relationship_label=c.relationship_label,
        phones=list(c.phones or []), emails=list(c.emails or []), organisation=c.organisation,
        job_title=c.job_title, is_favourite=c.is_favourite, ai_context_allowed=c.ai_context_allowed,
        archived=c.archived_at is not None, group_ids=related.groups.get(c.id, []),
        sources=related.sources.get(c.id, []) or ["manual"], next_occasion=upcoming[0] if upcoming else None,
        version=c.version, created_at=c.created_at, updated_at=c.updated_at,
    )


async def contact_detail(session: AsyncSession, c: Contact, today: date) -> ContactDetailOut:
    related = await load_related(session, [c.id])
    prefs = await session.get(ContactPreferences, c.id)
    base = contact_out(c, related, today)
    occ = sorted((occasion_out(o, today) for o in related.occasions.get(c.id, [])),
                 key=lambda o: (o.days_until is None, o.days_until or 0))
    return ContactDetailOut(
        **base.model_dump(), notes=c.notes,
        preferences=ContactPreferencesIO.model_validate(prefs) if prefs else ContactPreferencesIO(),
        occasions=occ,
    )


async def save_preferences(session: AsyncSession, contact_id: uuid.UUID, prefs: ContactPreferencesIO) -> None:
    row = await session.get(ContactPreferences, contact_id)
    if row is None:
        row = ContactPreferences(contact_id=contact_id)
        session.add(row)
    for field in (*PREFERENCE_FIELDS, "ai_allowed_fields"):
        setattr(row, field, list(getattr(prefs, field)))
    if row.version is not None and row in session.dirty:
        row.version += 1


def bump(row) -> None:
    """Optimistic-concurrency version + timestamp (the Postgres trigger does the same; SQLite needs it here)."""
    row.version = (row.version or 0) + 1
    row.updated_at = utcnow()


# ---------------------------------------------------------------------------
# Import into an existing contact: add, never overwrite (spec §9)
# ---------------------------------------------------------------------------
def fields_merge_would_add(candidate: ImportCandidate, contact: Contact, has_birthday: bool) -> list[str]:
    adds: list[str] = []
    their_phones = {phone_match_key(p) for p in contact.phones or []}
    if any(phone_match_key(p) not in their_phones for p in candidate.phones):
        adds.append("phones")
    their_emails = {e.lower() for e in contact.emails or []}
    if any(e not in their_emails for e in candidate.emails):
        adds.append("emails")
    if candidate.birthday and not has_birthday:
        adds.append("birthday")
    for field in ("organisation", "job_title", "nickname"):
        if getattr(candidate, field) and not getattr(contact, field):
            adds.append(field)
    return adds


def apply_import_fields(session: AsyncSession, owner: Profile, contact: Contact, candidate: ImportCandidate,
                        fields: list[str], has_birthday: bool) -> list[str]:
    added: list[str] = []
    if "phones" in fields:
        merged = dedupe([*(contact.phones or []), *candidate.phones], phone_match_key)[:10]
        if len(merged) != len(contact.phones or []):
            contact.phones, added = merged, [*added, "phones"]
    if "emails" in fields:
        merged = dedupe([*(contact.emails or []), *candidate.emails])[:10]
        if len(merged) != len(contact.emails or []):
            contact.emails, added = merged, [*added, "emails"]
    for field in ("organisation", "job_title", "nickname"):
        if field in fields and getattr(candidate, field) and not getattr(contact, field):
            setattr(contact, field, getattr(candidate, field))
            added.append(field)
    if "birthday" in fields and candidate.birthday and not has_birthday:
        add_partial_occasion(session, owner, contact, "birthday", candidate.birthday)
        added.append("birthday")
    if added:
        bump(contact)
    return added


# ---------------------------------------------------------------------------
# Merging (spec §9: manual only; preserve occasions, memories and history)
# ---------------------------------------------------------------------------
SCALAR_MERGE_FIELDS = ("display_name", "first_name", "last_name", "nickname", "relationship_type", "organisation",
                       "job_title")


async def merge_contacts(session: AsyncSession, owner: Profile, primary: Contact, others: list[Contact],
                         field_sources: dict[str, uuid.UUID]) -> None:
    by_id = {c.id: c for c in [primary, *others]}
    for field, source_id in field_sources.items():
        if source_id not in by_id:
            raise ApiError(422, "validation_failed", f"{field}: choose one of the contacts being merged.")
    for field in SCALAR_MERGE_FIELDS:
        if field in field_sources:
            setattr(primary, field, getattr(by_id[field_sources[field]], field))
        elif not getattr(primary, field):
            fallback = next((getattr(o, field) for o in others if getattr(o, field)), None)
            if fallback:
                setattr(primary, field, fallback)
    if primary.relationship_type == "custom" and not primary.relationship_label:
        primary.relationship_label = next((o.relationship_label for o in others if o.relationship_label), None)

    primary.phones = dedupe([p for c in [primary, *others] for p in (c.phones or [])], phone_match_key)[:10]
    primary.emails = dedupe([e for c in [primary, *others] for e in (c.emails or [])])[:10]
    notes = [primary.notes] + [f"From {o.display_name}:\n{o.notes}" for o in others if o.notes]
    primary.notes = "\n\n".join(n for n in notes if n)[:5000] or None
    primary.is_favourite = any(c.is_favourite for c in [primary, *others])
    # Privacy-preserving: if any merged record opted out of AI use, the result opts out.
    primary.ai_context_allowed = all(c.ai_context_allowed for c in [primary, *others])

    # Preferences: combine tags; AI permissions keep only what every record allowed.
    pref_rows = [await session.get(ContactPreferences, c.id) for c in [primary, *others]]
    existing = [p for p in pref_rows if p is not None]
    if existing:
        combined = ContactPreferencesIO()
        for field in PREFERENCE_FIELDS:
            setattr(combined, field, dedupe([v for p in existing for v in (getattr(p, field) or [])],
                                            key=str.lower))
        # A record with no preferences row allowed nothing, so it counts as an empty permission set.
        allowed = [set(p.ai_allowed_fields or []) if p else set() for p in pref_rows]
        combined.ai_allowed_fields = sorted(set.intersection(*allowed))  # type: ignore[assignment]
        await save_preferences(session, primary.id, combined)

    other_ids = [o.id for o in others]
    # Occasions move to the primary; an exact same-kind same-day duplicate is retired, not lost.
    primary_occ = (await session.scalars(select(Occasion).where(
        Occasion.contact_id == primary.id, Occasion.deleted_at.is_(None)))).all()
    seen = {(o.kind, o.occasion_date.month, o.occasion_date.day) for o in primary_occ}
    for o in (await session.scalars(select(Occasion).where(
            Occasion.contact_id.in_(other_ids), Occasion.deleted_at.is_(None)))).all():
        key = (o.kind, o.occasion_date.month, o.occasion_date.day)
        o.contact_id = primary.id
        if key in seen:
            o.deleted_at = utcnow()
        seen.add(key)
        bump(o)

    primary_groups = {m.group_id for m in (await session.scalars(
        select(ContactGroupMember).where(ContactGroupMember.contact_id == primary.id))).all()}
    for m in (await session.scalars(
            select(ContactGroupMember).where(ContactGroupMember.contact_id.in_(other_ids)))).all():
        if m.group_id not in primary_groups:
            session.add(ContactGroupMember(group_id=m.group_id, contact_id=primary.id))
            primary_groups.add(m.group_id)
        await session.delete(m)

    primary_links = {(l.source, l.external_id or "") for l in (await session.scalars(
        select(ContactSourceLink).where(ContactSourceLink.contact_id == primary.id))).all()}
    for link in (await session.scalars(
            select(ContactSourceLink).where(ContactSourceLink.contact_id.in_(other_ids)))).all():
        if (link.source, link.external_id or "") in primary_links:
            await session.delete(link)
        else:
            link.contact_id = primary.id
            primary_links.add((link.source, link.external_id or ""))

    now = utcnow()
    for o in others:
        o.deleted_at, o.merged_into_id = now, primary.id
        bump(o)
    bump(primary)
    session.add(AuditLog(actor_id=owner.id, action="contact.merged", target_type="contact",
                         target_id=str(primary.id), metadata_={"merged": [str(i) for i in other_ids]}))
