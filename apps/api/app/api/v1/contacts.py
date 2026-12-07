import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Header, Query, Response
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile, local_today
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import (
    AuditLog, Contact, ContactDuplicateDismissal, ContactGroup, ContactGroupMember, ContactSourceLink, Occasion,
    Profile, utcnow,
)
from app.schemas.circle import (
    BulkAction, BulkResult, ContactCreate, ContactDetailOut, ContactListOut, ContactUpdate, DismissDuplicate,
    DuplicateSuggestion, MergeRequest, RelationshipType,
)
from app.services import circle
from app.services.idempotency import check_key, remember, replay
from app.services.phones import phone_match_key

router = APIRouter(prefix="/contacts", tags=["contacts"])


async def _owned_group_ids(session: AsyncSession, owner_id: uuid.UUID, group_ids: list[uuid.UUID]) -> set:
    if not group_ids:
        return set()
    found = set((await session.scalars(select(ContactGroup.id).where(
        ContactGroup.owner_id == owner_id, ContactGroup.id.in_(group_ids)))).all())
    if len(found) != len(set(group_ids)):
        raise ApiError(404, "not_found", "Group not found.")
    return found


async def _set_groups(session: AsyncSession, contact_id: uuid.UUID, group_ids: set) -> None:
    await session.execute(delete(ContactGroupMember).where(ContactGroupMember.contact_id == contact_id))
    for gid in group_ids:
        session.add(ContactGroupMember(group_id=gid, contact_id=contact_id))


def _matches_query(c: Contact, q: str) -> bool:
    q = q.strip().casefold()
    if not q:
        return True
    haystack = " ".join(filter(None, [c.display_name, c.first_name, c.last_name, c.nickname, c.organisation,
                                      c.job_title, *(c.emails or [])])).casefold()
    if q in haystack:
        return True
    digits = "".join(ch for ch in q if ch.isdigit())
    return len(digits) >= 4 and any(digits in phone_match_key(p).lstrip("+") for p in c.phones or [])


# ---------------------------------------------------------------------------
# List & create
# ---------------------------------------------------------------------------
@router.get("", response_model=ContactListOut)
async def list_contacts(
    q: str = Query("", max_length=100),
    relationship: RelationshipType | None = None,
    group_id: uuid.UUID | None = None,
    favourite: bool | None = None,
    archived: Literal["exclude", "include", "only"] = "exclude",
    sort: Literal["name", "recent", "updated", "next_occasion"] = "name",
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    profile: Profile = Depends(current_profile),
    session: AsyncSession = Depends(get_session),
):
    today = local_today(profile)
    # Plan limits cap a Circle at 100 people, so filtering in memory is cheap and keeps search
    # identical on SQLite and Postgres (phones are matched by digits, names case-insensitively).
    contacts = await circle.owned_contacts(session, profile.id)
    related = await circle.load_related(session, [c.id for c in contacts])
    rows = [
        c for c in contacts
        if _matches_query(c, q)
        and (relationship is None or c.relationship_type == relationship)
        and (group_id is None or group_id in related.groups.get(c.id, []))
        and (favourite is None or c.is_favourite == favourite)
        and (archived == "include" or (archived == "only") == (c.archived_at is not None))
    ]
    items = [circle.contact_out(c, related, today) for c in rows]
    if sort == "name":
        items.sort(key=lambda c: c.display_name.casefold())
    elif sort == "recent":
        items.sort(key=lambda c: c.created_at, reverse=True)
    elif sort == "updated":
        items.sort(key=lambda c: c.updated_at, reverse=True)
    else:
        items.sort(key=lambda c: (c.next_occasion is None, c.next_occasion.days_until if c.next_occasion else 0,
                                  c.display_name.casefold()))
    used, cap = await circle.contact_usage(session, profile.id)
    return ContactListOut(items=items[offset:offset + limit], total=len(items), limit=limit, offset=offset,
                          contacts_used=used, contacts_limit=cap)


@router.post("", response_model=ContactDetailOut, status_code=201)
async def create_contact(
    body: ContactCreate,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    profile: Profile = Depends(current_profile),
    session: AsyncSession = Depends(get_session),
):
    key = check_key(idempotency_key)
    if (cached := await replay(session, profile.id, key, "contacts.create")) is not None:
        return cached
    await circle.lock_owner(session, profile.id)
    await circle.ensure_capacity(session, profile.id, 1)
    groups = await _owned_group_ids(session, profile.id, body.group_ids)

    phones, _ = circle.normalise_phones(body.phones, circle.region_for(profile))
    first, last = body.first_name.strip(), body.last_name.strip()
    display = circle.compose_display_name(body.display_name, first, last)
    contact = Contact(
        owner_id=profile.id, display_name=display, first_name=first, last_name=last,
        nickname=(body.nickname or "").strip() or None, relationship_type=body.relationship_type,
        relationship_label=(body.relationship_label or "").strip() or None if body.relationship_type == "custom"
        else None,
        phones=phones, emails=circle.normalise_emails(body.emails),
        organisation=(body.organisation or "").strip() or None, job_title=(body.job_title or "").strip() or None,
        notes=(body.notes or "").strip() or None, is_favourite=body.is_favourite,
        ai_context_allowed=body.ai_context_allowed,
    )
    session.add(contact)
    await session.flush()
    session.add(ContactSourceLink(contact_id=contact.id, source="manual"))
    if body.preferences:
        await circle.save_preferences(session, contact.id, body.preferences)
    await _set_groups(session, contact.id, groups)
    if body.birthday:
        circle.add_partial_occasion(session, profile, contact, "birthday", body.birthday)
    if body.anniversary:
        circle.add_partial_occasion(session, profile, contact, "anniversary", body.anniversary)
    await session.flush()
    detail = await circle.contact_detail(session, contact, local_today(profile))
    remember(session, profile.id, key, "contacts.create", 201, detail)
    try:
        await session.commit()
    except IntegrityError:  # same Idempotency-Key raced in from another request
        await session.rollback()
        if (cached := await replay(session, profile.id, key, "contacts.create")) is not None:
            return cached
        raise
    return detail


# ---------------------------------------------------------------------------
# Duplicates, merging, bulk (declared before /{contact_id})
# ---------------------------------------------------------------------------
@router.get("/duplicates", response_model=list[DuplicateSuggestion])
async def list_duplicates(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    today = local_today(profile)
    suggestions = await circle.duplicate_suggestions(session, profile.id)
    contacts = {c.id: c for c in await circle.owned_contacts(session, profile.id)}
    related = await circle.load_related(session, list(contacts))
    return [
        DuplicateSuggestion(contacts=[circle.contact_out(contacts[i], related, today) for i in s.ids],
                            strength=s.strength, reasons=s.reasons)
        for s in suggestions
    ]


@router.post("/duplicates/dismiss", status_code=204)
async def dismiss_duplicate(body: DismissDuplicate, profile: Profile = Depends(current_profile),
                            session: AsyncSession = Depends(get_session)):
    a, b = body.contact_ids
    if a == b:
        raise ApiError(422, "validation_failed", "Choose two different contacts.")
    for cid in (a, b):
        await circle.get_owned_contact(session, profile.id, cid)
    first, second = circle.ordered_pair(a, b)
    if await session.get(ContactDuplicateDismissal, (first, second)) is None:
        session.add(ContactDuplicateDismissal(owner_id=profile.id, contact_a=first, contact_b=second))
        await session.commit()
    return Response(status_code=204)


@router.post("/merge", response_model=ContactDetailOut)
async def merge(
    body: MergeRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    profile: Profile = Depends(current_profile),
    session: AsyncSession = Depends(get_session),
):
    key = check_key(idempotency_key)
    if (cached := await replay(session, profile.id, key, "contacts.merge")) is not None:
        return cached
    if body.primary_id in body.merge_ids or len(set(body.merge_ids)) != len(body.merge_ids):
        raise ApiError(422, "validation_failed", "Choose one main contact and different contacts to merge into it.")
    await circle.lock_owner(session, profile.id)
    primary = await circle.get_owned_contact(session, profile.id, body.primary_id, for_update=True)
    others = [await circle.get_owned_contact(session, profile.id, cid, for_update=True) for cid in body.merge_ids]
    await circle.merge_contacts(session, profile, primary, others, dict(body.field_sources))
    await session.flush()
    detail = await circle.contact_detail(session, primary, local_today(profile))
    remember(session, profile.id, key, "contacts.merge", 200, detail)
    await session.commit()
    return detail


@router.post("/bulk", response_model=BulkResult)
async def bulk(body: BulkAction, profile: Profile = Depends(current_profile),
               session: AsyncSession = Depends(get_session)):
    ids = list(dict.fromkeys(body.contact_ids))
    contacts = (await session.scalars(select(Contact).where(
        Contact.owner_id == profile.id, Contact.id.in_(ids), Contact.deleted_at.is_(None)))).all()
    if len(contacts) != len(ids):
        raise ApiError(404, "not_found", "Some contacts were not found.")
    if body.action in ("add_to_group", "remove_from_group"):
        if body.group_id is None:
            raise ApiError(422, "validation_failed", "Choose a group.")
        await _owned_group_ids(session, profile.id, [body.group_id])
        members = set((await session.scalars(select(ContactGroupMember.contact_id).where(
            ContactGroupMember.group_id == body.group_id, ContactGroupMember.contact_id.in_(ids)))).all())
        for c in contacts:
            if body.action == "add_to_group" and c.id not in members:
                session.add(ContactGroupMember(group_id=body.group_id, contact_id=c.id))
        if body.action == "remove_from_group":
            await session.execute(delete(ContactGroupMember).where(
                ContactGroupMember.group_id == body.group_id, ContactGroupMember.contact_id.in_(ids)))
    else:
        now = utcnow()
        for c in contacts:
            if body.action == "archive":
                c.archived_at = c.archived_at or now
            elif body.action == "unarchive":
                c.archived_at = None
            elif body.action == "favourite":
                c.is_favourite = True
            elif body.action == "unfavourite":
                c.is_favourite = False
            elif body.action == "delete":
                c.deleted_at = now
            circle.bump(c)
        if body.action == "delete":
            for o in (await session.scalars(select(Occasion).where(Occasion.contact_id.in_(ids),
                                                                    Occasion.deleted_at.is_(None)))).all():
                o.deleted_at = now
                circle.bump(o)
            session.add(AuditLog(actor_id=profile.id, action="contact.deleted", target_type="contact",
                                 target_id=None, metadata_={"count": len(contacts)}))
    await session.commit()
    return BulkResult(affected=len(contacts))


# ---------------------------------------------------------------------------
# Single contact
# ---------------------------------------------------------------------------
@router.get("/{contact_id}", response_model=ContactDetailOut)
async def get_contact(contact_id: uuid.UUID, profile: Profile = Depends(current_profile),
                      session: AsyncSession = Depends(get_session)):
    contact = await circle.get_owned_contact(session, profile.id, contact_id)
    return await circle.contact_detail(session, contact, local_today(profile))


@router.patch("/{contact_id}", response_model=ContactDetailOut)
async def update_contact(contact_id: uuid.UUID, body: ContactUpdate, profile: Profile = Depends(current_profile),
                         session: AsyncSession = Depends(get_session)):
    today = local_today(profile)
    contact = await circle.get_owned_contact(session, profile.id, contact_id, for_update=True)
    if body.version != contact.version:
        current = await circle.contact_detail(session, contact, today)
        raise circle.conflict("contact", current.model_dump(mode="json"))

    changes = body.model_dump(exclude_unset=True, exclude={"version", "preferences", "group_ids", "archived"})
    for field in ("first_name", "last_name", "nickname", "organisation", "job_title", "notes", "relationship_label"):
        if field in changes and isinstance(changes[field], str):
            changes[field] = changes[field].strip() or (None if field not in ("first_name", "last_name") else "")
    if "phones" in changes:
        changes["phones"], _ = circle.normalise_phones(changes["phones"] or [], circle.region_for(profile))
    if "emails" in changes:
        changes["emails"] = circle.normalise_emails(changes["emails"] or [])
    if "display_name" in changes:
        changes["display_name"] = changes["display_name"].strip()
        if not changes["display_name"]:
            raise ApiError(422, "validation_failed", "Add a name.")
    for field, value in changes.items():
        setattr(contact, field, value)
    if contact.relationship_type != "custom":
        contact.relationship_label = None
    if body.archived is not None:
        contact.archived_at = (contact.archived_at or utcnow()) if body.archived else None
    if body.preferences is not None:
        await circle.save_preferences(session, contact.id, body.preferences)
    if body.group_ids is not None:
        await _set_groups(session, contact.id, await _owned_group_ids(session, profile.id, body.group_ids))
    circle.bump(contact)
    await session.commit()
    return await circle.contact_detail(session, contact, today)


@router.delete("/{contact_id}", status_code=204)
async def delete_contact(contact_id: uuid.UUID, profile: Profile = Depends(current_profile),
                         session: AsyncSession = Depends(get_session)):
    contact = await circle.get_owned_contact(session, profile.id, contact_id, for_update=True)
    # Soft delete keeps other devices' sync consistent; the worker purges it permanently after 30 days.
    contact.deleted_at = utcnow()
    circle.bump(contact)
    for o in (await session.scalars(select(Occasion).where(Occasion.contact_id == contact.id,
                                                            Occasion.deleted_at.is_(None)))).all():
        o.deleted_at = contact.deleted_at
        circle.bump(o)
    session.add(AuditLog(actor_id=profile.id, action="contact.deleted", target_type="contact",
                         target_id=str(contact.id)))
    await session.commit()
    return Response(status_code=204)
