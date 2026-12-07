"""Contact imports: parse file -> preview (duplicates, limits) -> explicit commit -> summary/history.

Every import path (Android/iOS phone contacts, the browser Contact Picker, CSV, vCard) goes through
the same preview and commit endpoints, so duplicate rules and plan limits are identical everywhere.
"""

import uuid

from fastapi import APIRouter, Depends, File, Header, UploadFile
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import (
    AuditLog, Contact, ContactImportBatch, ContactImportItem, ContactSourceLink, Occasion, Profile, utcnow,
)
from app.schemas.circle import (
    ImportBatchOut, ImportCandidate, ImportCommitOut, ImportCommitRequest, ImportMatch, ImportPreviewItem,
    ImportPreviewOut, ImportPreviewRequest, ParsedFile,
)
from app.services import circle
from app.services.contact_parsing import ParseError, decode_upload, parse_csv, parse_vcard
from app.services.idempotency import check_key, remember, replay
from app.services.phones import phone_match_key

router = APIRouter(prefix="/contacts/imports", tags=["contact imports"])


async def _birthday_contact_ids(session: AsyncSession, owner_id: uuid.UUID) -> set[uuid.UUID]:
    return set((await session.scalars(select(Occasion.contact_id).where(
        Occasion.owner_id == owner_id, Occasion.kind == "birthday", Occasion.deleted_at.is_(None)))).all())


@router.post("/parse", response_model=ParsedFile)
async def parse_file(file: UploadFile = File(...), profile: Profile = Depends(current_profile)):
    data = await file.read(2 * 1024 * 1024 + 1)
    try:
        text = decode_upload(data)
        name = (file.filename or "").lower()
        is_vcard = name.endswith((".vcf", ".vcard")) or "BEGIN:VCARD" in text[:2000].upper()
        candidates, warnings = parse_vcard(text) if is_vcard else parse_csv(text)
    except ParseError as exc:
        raise ApiError(422, "unreadable_file", str(exc))
    return ParsedFile(source="vcard" if is_vcard else "csv",
                      candidates=[ImportCandidate.model_validate(c) for c in candidates], warnings=warnings)


@router.post("/preview", response_model=ImportPreviewOut)
async def preview(body: ImportPreviewRequest, profile: Profile = Depends(current_profile),
                  session: AsyncSession = Depends(get_session)):
    region = circle.region_for(profile)
    contacts = await circle.owned_contacts(session, profile.id)
    with_birthday = await _birthday_contact_ids(session, profile.id)
    seen_keys: set[str] = set()
    items: list[ImportPreviewItem] = []
    for index, raw in enumerate(body.candidates):
        candidate, unrecognised = circle.normalise_candidate(raw, region)
        keys = {phone_match_key(p) for p in candidate.phones} | set(candidate.emails)
        strength, match, reasons = circle.find_match(candidate, contacts)
        if keys & seen_keys:
            status = "already_in_import"
        elif strength == "strong":
            status = "duplicate"
        elif strength == "possible":
            status = "possible_duplicate"
        else:
            status = "new"
        seen_keys |= keys
        items.append(ImportPreviewItem(
            index=index, candidate=candidate, unrecognised_phones=unrecognised, status=status,
            match=ImportMatch(contact_id=match.id, display_name=match.display_name, reasons=reasons) if match else None,
            new_fields=circle.fields_merge_would_add(candidate, match, match.id in with_birthday) if match else [],
        ))
    used, limit = await circle.contact_usage(session, profile.id)
    return ImportPreviewOut(items=items, contacts_used=used, contacts_limit=limit, remaining=max(limit - used, 0))


@router.post("/commit", response_model=ImportCommitOut)
async def commit(
    body: ImportCommitRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    profile: Profile = Depends(current_profile),
    session: AsyncSession = Depends(get_session),
):
    key = check_key(idempotency_key) or str(uuid.uuid4())
    if (cached := await replay(session, profile.id, key, "contacts.imports.commit")) is not None:
        return cached

    await circle.lock_owner(session, profile.id)
    creating = sum(1 for i in body.items if i.action == "create")
    await circle.ensure_capacity(session, profile.id, creating)

    region = circle.region_for(profile)
    with_birthday = await _birthday_contact_ids(session, profile.id)
    batch = ContactImportBatch(owner_id=profile.id, source=body.source, status="confirmed",
                               selected_count=len(body.items), idempotency_key=key)
    session.add(batch)
    await session.flush()

    created_ids: list[uuid.UUID] = []
    merged_ids: list[uuid.UUID] = []
    skipped = 0
    for item in body.items:
        candidate, _ = circle.normalise_candidate(item.candidate, region)
        fields = set(item.fields)
        # Minimal history record: name and what was imported — not the phone numbers or emails themselves.
        record = ContactImportItem(batch_id=batch.id, resolution={"create": "import"}.get(item.action, item.action),
                                   payload={"display_name": candidate.display_name, "fields": sorted(fields)})
        if item.action == "skip":
            skipped += 1
        elif item.action == "create":
            if not candidate.display_name:
                raise ApiError(422, "validation_failed", "Every imported contact needs a name, phone or email.")
            first, last = candidate.first_name, candidate.last_name
            if not first and not last:
                first, last = circle.split_display_name(candidate.display_name)
            contact = Contact(
                owner_id=profile.id, display_name=candidate.display_name, first_name=first, last_name=last,
                nickname=candidate.nickname if "nickname" in fields else None,
                phones=candidate.phones if "phones" in fields else [],
                emails=candidate.emails if "emails" in fields else [],
                organisation=candidate.organisation if "organisation" in fields else None,
                job_title=candidate.job_title if "job_title" in fields else None,
            )
            session.add(contact)
            await session.flush()
            session.add(ContactSourceLink(contact_id=contact.id, source=body.source,
                                          external_id=candidate.external_id, import_batch_id=batch.id))
            if "birthday" in fields and candidate.birthday:
                circle.add_partial_occasion(session, profile, contact, "birthday", candidate.birthday)
            record.created_contact_id = contact.id
            created_ids.append(contact.id)
        else:  # merge into an existing contact: add missing details only, never overwrite
            target = await circle.get_owned_contact(session, profile.id, item.merge_into_id, for_update=True)
            circle.apply_import_fields(session, profile, target, candidate, list(fields),
                                       target.id in with_birthday)
            with_birthday |= {target.id} if "birthday" in fields and candidate.birthday else set()
            ext = candidate.external_id
            existing_link = await session.scalar(select(ContactSourceLink).where(
                ContactSourceLink.contact_id == target.id, ContactSourceLink.source == body.source,
                ContactSourceLink.external_id.is_(None) if ext is None else ContactSourceLink.external_id == ext))
            if existing_link is None:
                session.add(ContactSourceLink(contact_id=target.id, source=body.source,
                                              external_id=candidate.external_id, import_batch_id=batch.id))
            record.matched_contact_id = target.id
            merged_ids.append(target.id)
        session.add(record)

    batch.imported_count, batch.duplicate_count, batch.skipped_count = len(created_ids), len(merged_ids), skipped
    batch.status, batch.completed_at = "completed", utcnow()
    session.add(AuditLog(actor_id=profile.id, action="contacts.imported", target_type="import_batch",
                         target_id=str(batch.id),
                         metadata_={"source": body.source, "created": len(created_ids), "merged": len(merged_ids),
                                    "skipped": skipped}))
    result = ImportCommitOut(batch_id=batch.id, created=len(created_ids), merged=len(merged_ids), skipped=skipped,
                             created_ids=created_ids, merged_ids=merged_ids)
    remember(session, profile.id, key, "contacts.imports.commit", 200, result)
    try:
        await session.commit()
    except IntegrityError:  # the same import was submitted twice at once
        await session.rollback()
        if (cached := await replay(session, profile.id, key, "contacts.imports.commit")) is not None:
            return cached
        raise
    return result


@router.get("", response_model=list[ImportBatchOut])
async def history(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    return (await session.scalars(select(ContactImportBatch).where(ContactImportBatch.owner_id == profile.id)
                                  .order_by(ContactImportBatch.created_at.desc()).limit(50))).all()
