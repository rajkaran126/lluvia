"""Diary photos and voice notes (spec §13.5–13.6). Uploaded through the API so type, size, quota and
metadata stripping are enforced before anything is stored."""

import base64
import binascii
import uuid

from fastapi import APIRouter, Depends, File, Form, Query, Request, Response, UploadFile
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import JournalAttachment, MediaAsset, Profile
from app.schemas.journal import AttachmentOut, AttachmentUpdate
from app.services.journal import (
    attachment_out, get_owned_entry, is_sealed, new_object_paths, storage_limit_bytes, storage_used_bytes,
)
from app.services.media import (
    AUDIO_TYPES, MAX_AUDIO_BYTES, MAX_PHOTO_BYTES, PHOTO_TYPES, LocalMediaStore, check_audio, get_media_store,
    process_photo,
)

router = APIRouter(tags=["journal"])
MAX_ATTACHMENTS_PER_ENTRY = 30
ENCRYPTION_OVERHEAD = 1024


async def _owned_attachment(session: AsyncSession, owner_id: uuid.UUID, attachment_id: uuid.UUID) -> JournalAttachment:
    att = await session.get(JournalAttachment, attachment_id)
    if att is None or att.owner_id != owner_id or att.deleted_at is not None:
        raise ApiError(404, "not_found", "Attachment not found.")
    return att


@router.post("/journal/entries/{entry_id}/attachments", response_model=AttachmentOut, status_code=201)
async def upload_attachment(
    entry_id: uuid.UUID,
    request: Request,
    response: Response,
    file: UploadFile = File(...),
    kind: str = Form(...),
    id: uuid.UUID | None = Form(default=None),
    duration_ms: int | None = Form(default=None),
    encrypted: bool = Form(default=False),
    encryption_nonce: str | None = Form(default=None),
    mime_type: str | None = Form(default=None, max_length=80),
    width: int | None = Form(default=None, ge=1, le=20_000),
    height: int | None = Form(default=None, ge=1, le=20_000),
    profile: Profile = Depends(current_profile),
    session: AsyncSession = Depends(get_session),
):
    base_url = str(request.base_url)
    if id is not None:  # device-generated id: a retried upload returns the stored file instead of a copy
        existing = await session.get(JournalAttachment, id)
        if existing is not None:
            if existing.owner_id != profile.id or existing.entry_id != entry_id:
                raise ApiError(409, "id_in_use", "That attachment id can't be used. Generate a new one.")
            response.status_code = 200
            return await attachment_out(existing, base_url)

    entry = await get_owned_entry(session, profile.id, entry_id, for_update=True)
    if is_sealed(entry):
        raise ApiError(409, "letter_sealed", "This letter is sealed until its opening date.")
    if kind in ("video", "document"):
        raise ApiError(422, "unsupported_file", "Video and document attachments aren't available yet.")
    if kind not in ("photo", "audio"):
        raise ApiError(422, "validation_failed", "kind must be photo or audio.")
    if entry.is_vault != encrypted:
        raise ApiError(422, "validation_failed",
                       "Vault attachments must be encrypted on your device; other attachments must not be.")
    n = await session.scalar(select(func.count()).select_from(JournalAttachment).where(
        JournalAttachment.entry_id == entry.id, JournalAttachment.deleted_at.is_(None)))
    if n >= MAX_ATTACHMENTS_PER_ENTRY:
        raise ApiError(409, "attachment_limit_reached", f"An entry can hold up to {MAX_ATTACHMENTS_PER_ENTRY} files.")

    cap = (MAX_PHOTO_BYTES if kind == "photo" else MAX_AUDIO_BYTES) + (ENCRYPTION_OVERHEAD if encrypted else 0)
    raw = await file.read(cap + 1)
    if len(raw) > cap:
        raise ApiError(413, "file_too_large",
                       "Photos can be up to 25 MB and voice notes up to 50 MB.")
    if not raw:
        raise ApiError(422, "validation_failed", "The file is empty.")

    att_id = id or uuid.uuid4()
    main_path, thumb_path = new_object_paths(profile.id, entry.id, att_id)
    thumb: bytes | None = None
    declared = (mime_type or file.content_type or "").split(";")[0].strip().lower()
    if encrypted:
        try:
            if len(base64.b64decode(encryption_nonce or "", validate=True)) != 24:
                raise ValueError
        except (binascii.Error, ValueError):
            raise ApiError(422, "validation_failed", "encryption_nonce must be a base64 24-byte nonce.") from None
        allowed = PHOTO_TYPES if kind == "photo" else AUDIO_TYPES
        if declared not in allowed:
            raise ApiError(422, "unsupported_file", "That file type isn't supported.")
        if kind == "audio" and duration_ms is not None and not 0 <= duration_ms <= 30 * 60 * 1000:
            raise ApiError(422, "validation_failed", "Voice notes can be up to 30 minutes long.")
        data, stored_mime, w, h = raw, declared, width, height
    elif kind == "photo":
        if declared and declared not in PHOTO_TYPES and declared != "application/octet-stream":
            raise ApiError(422, "unsupported_file", "Try a JPEG, PNG or WebP photo.")
        photo = process_photo(raw)
        data, stored_mime, w, h, thumb = photo.data, photo.mime_type, photo.width, photo.height, photo.thumbnail
    else:
        check_audio(raw, declared, duration_ms)
        data, stored_mime, w, h = raw, declared, None, None

    used = await storage_used_bytes(session, profile.id)
    limit = await storage_limit_bytes(session, profile.id)
    needed = len(data) + len(thumb or b"")
    if used + needed > limit:
        raise ApiError(409, "storage_limit_reached",
                       "Your journal storage is full. Remove some photos or voice notes, or upgrade for more space.",
                       {"used_bytes": used, "limit_bytes": limit, "needed_bytes": needed})

    store = get_media_store()
    await store.put(main_path, data, "application/octet-stream" if encrypted else stored_mime)
    if thumb:
        await store.put(thumb_path, thumb, stored_mime)
    att = JournalAttachment(
        id=att_id, owner_id=profile.id, entry_id=entry.id, kind=kind, mime_type=stored_mime, size_bytes=len(data),
        storage_path=main_path, thumbnail_path=thumb_path if thumb else None, thumbnail_size_bytes=len(thumb or b""),
        width=w, height=h, duration_ms=duration_ms if kind == "audio" else None, is_encrypted=encrypted,
        encryption_nonce=encryption_nonce if encrypted else None, sort_order=n,
    )
    session.add(att)
    # The entry's version isn't bumped: it guards the entry's own fields, and bumping it here would make an
    # edit typed while the file uploaded look like a conflict. Other devices refresh via journal_attachments.
    try:
        await session.commit()
    except Exception:
        await store.delete([p for p in (main_path, thumb_path if thumb else None) if p])
        raise
    return await attachment_out(att, base_url)


@router.get("/journal/attachments/{attachment_id}", response_model=AttachmentOut)
async def get_attachment(attachment_id: uuid.UUID, request: Request, profile: Profile = Depends(current_profile),
                         session: AsyncSession = Depends(get_session)):
    """Fresh signed URLs (they expire after 30 minutes)."""
    att = await _owned_attachment(session, profile.id, attachment_id)
    if is_sealed(await get_owned_entry(session, profile.id, att.entry_id)):
        raise ApiError(409, "letter_sealed", "This letter is sealed until its opening date.")
    return await attachment_out(att, str(request.base_url))


@router.patch("/journal/attachments/{attachment_id}", response_model=AttachmentOut)
async def update_attachment(attachment_id: uuid.UUID, body: AttachmentUpdate, request: Request,
                            profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    att = await _owned_attachment(session, profile.id, attachment_id)
    entry = await get_owned_entry(session, profile.id, att.entry_id, for_update=True)
    if is_sealed(entry):
        raise ApiError(409, "letter_sealed", "This letter is sealed until its opening date.")
    changes = body.model_dump(exclude_unset=True)
    if "transcript" in changes:
        if att.is_encrypted:
            raise ApiError(422, "validation_failed",
                           "Vault voice notes keep their transcript inside the encrypted entry.")
        att.transcript = (changes["transcript"] or "").strip() or None
    if changes.get("sort_order") is not None:
        att.sort_order = changes["sort_order"]
    await session.commit()
    return await attachment_out(att, str(request.base_url))


@router.delete("/journal/attachments/{attachment_id}", status_code=204)
async def delete_attachment(attachment_id: uuid.UUID, profile: Profile = Depends(current_profile),
                            session: AsyncSession = Depends(get_session)):
    """Removes the file from storage immediately."""
    att = await _owned_attachment(session, profile.id, attachment_id)
    entry = await get_owned_entry(session, profile.id, att.entry_id, for_update=True)
    if is_sealed(entry):
        raise ApiError(409, "letter_sealed", "This letter is sealed until its opening date.")
    paths = [p for p in (att.storage_path, att.thumbnail_path) if p]
    await session.delete(att)
    await session.commit()
    await get_media_store().delete(paths)
    return Response(status_code=204)


@router.get("/media/{path:path}", include_in_schema=False)
async def serve_dev_media(path: str, expires: int = Query(...), sig: str = Query(..., max_length=100),
                          session: AsyncSession = Depends(get_session)):
    """Development storage only: serves a file for a valid, unexpired signed URL. Production files are
    served by Supabase Storage signed URLs and never pass through here."""
    store = get_media_store()
    if not isinstance(store, LocalMediaStore) or not store.verify(path, expires, sig):
        raise ApiError(403, "forbidden", "This link has expired.")
    att = await session.scalar(select(JournalAttachment).where(
        or_(JournalAttachment.storage_path == path, JournalAttachment.thumbnail_path == path)))
    card_image = None if att else await session.scalar(select(MediaAsset).where(MediaAsset.storage_path == path))
    data = store.read(path)
    if (att is None and card_image is None) or data is None:
        raise ApiError(404, "not_found", "File not found.")
    media_type = card_image.mime_type if card_image else (
        "application/octet-stream" if att.is_encrypted else att.mime_type)
    return Response(content=data, media_type=media_type, headers={
        "Cache-Control": "private, max-age=1800", "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline", "Cross-Origin-Resource-Policy": "cross-origin"})
