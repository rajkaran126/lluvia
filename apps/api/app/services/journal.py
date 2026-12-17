"""Journal domain helpers shared by the journal, media, mood, vault and export routes."""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import datetime, timezone

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.models import (
    Journal, JournalAttachment, JournalEntry, JournalEntryEmbedding, MoodRecord, SubscriptionPlan, utcnow,
)
from app.schemas.journal import AttachmentOut, EntryOut, EntrySummary, MoodOut
from app.services.accounts import get_live_subscription
from app.services.media import get_media_store, object_path

EXCERPT_CHARS = 220
DEFAULT_JOURNAL_NAME = "My Journal"


def aware(dt: datetime | None) -> datetime | None:
    """SQLite returns naive datetimes; treat them as UTC."""
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def is_sealed(entry: JournalEntry, now: datetime | None = None) -> bool:
    """A letter to your future self stays closed until its unlock time. This is enforced by the API
    (the content isn't sent before then); it is not a cryptographic time-lock."""
    unlock = aware(entry.unlock_at)
    return entry.entry_type == "future_letter" and unlock is not None and unlock > (now or utcnow())


async def ensure_default_journal(session: AsyncSession, owner_id: uuid.UUID) -> Journal:
    journal = await session.scalar(
        select(Journal).where(Journal.owner_id == owner_id, Journal.is_default.is_(True), Journal.deleted_at.is_(None)))
    if journal is None:
        journal = Journal(owner_id=owner_id, name=DEFAULT_JOURNAL_NAME, is_default=True)
        session.add(journal)
        await session.flush()
    return journal


async def get_owned_entry(session: AsyncSession, owner_id: uuid.UUID, entry_id: uuid.UUID,
                          for_update: bool = False, include_deleted: bool = False) -> JournalEntry:
    stmt = select(JournalEntry).where(JournalEntry.id == entry_id)
    if for_update:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    entry = await session.scalar(stmt)
    if entry is None or entry.owner_id != owner_id or (entry.deleted_at is not None and not include_deleted):
        raise ApiError(404, "not_found", "Entry not found.")
    return entry


async def storage_used_bytes(session: AsyncSession, owner_id: uuid.UUID) -> int:
    total = await session.scalar(
        select(func.coalesce(func.sum(JournalAttachment.size_bytes + JournalAttachment.thumbnail_size_bytes), 0))
        .where(JournalAttachment.owner_id == owner_id, JournalAttachment.deleted_at.is_(None)))
    return int(total or 0)


async def storage_limit_bytes(session: AsyncSession, owner_id: uuid.UUID) -> int:
    sub = await get_live_subscription(session, owner_id)
    plan = await session.get(SubscriptionPlan, sub.plan_code if sub else "free")
    return int(plan.limits.get("journal_storage_mb", 500)) * 1024 * 1024


async def _attachment_counts(session: AsyncSession, entry_ids: list[uuid.UUID]) -> dict[uuid.UUID, dict[str, int]]:
    counts: dict[uuid.UUID, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    if not entry_ids:
        return counts
    rows = await session.execute(
        select(JournalAttachment.entry_id, JournalAttachment.kind, func.count())
        .where(JournalAttachment.entry_id.in_(entry_ids), JournalAttachment.deleted_at.is_(None))
        .group_by(JournalAttachment.entry_id, JournalAttachment.kind))
    for entry_id, kind, n in rows.all():
        counts[entry_id][kind] += n
    return counts


async def _moods_by_entry(session: AsyncSession, entry_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[MoodRecord]]:
    out: dict[uuid.UUID, list[MoodRecord]] = defaultdict(list)
    if not entry_ids:
        return out
    rows = await session.scalars(
        select(MoodRecord).where(MoodRecord.entry_id.in_(entry_ids), MoodRecord.deleted_at.is_(None))
        .order_by(MoodRecord.recorded_at))
    for m in rows.all():
        out[m.entry_id].append(m)
    return out


def _summary(entry: JournalEntry, counts: dict[str, int], moods: list[MoodRecord], now: datetime) -> dict:
    sealed = is_sealed(entry, now)
    hidden = sealed  # a sealed letter shows only that it exists and when it opens
    excerpt = None
    if not entry.is_vault and not hidden and entry.body_text:
        text = " ".join(entry.body_text.split())
        excerpt = text if len(text) <= EXCERPT_CHARS else text[:EXCERPT_CHARS].rsplit(" ", 1)[0] + "…"
    return dict(
        id=entry.id, journal_id=entry.journal_id, category_id=entry.category_id, entry_type=entry.entry_type,
        title=None if hidden else entry.title, excerpt=excerpt, word_count=0 if hidden else entry.word_count,
        entry_date=entry.entry_date, tags=[] if hidden else list(entry.tags or []),
        is_favourite=entry.is_favourite, is_pinned=entry.is_pinned, is_vault=entry.is_vault,
        vault_ciphertext=None if hidden else entry.vault_ciphertext,
        vault_nonce=None if hidden else entry.vault_nonce, vault_key_id=entry.vault_key_id,
        unlock_at=aware(entry.unlock_at), sealed=sealed,
        letter_recipient_label=entry.letter_recipient_label,
        letter_recipient_contact_id=entry.letter_recipient_contact_id,
        attachment_count=sum(counts.values()), photo_count=counts.get("photo", 0), audio_count=counts.get("audio", 0),
        moods=[m.mood for m in moods], archived_at=aware(entry.archived_at), version=entry.version,
        created_at=aware(entry.created_at), updated_at=aware(entry.updated_at),
    )


async def summaries(session: AsyncSession, entries: list[JournalEntry]) -> list[EntrySummary]:
    ids = [e.id for e in entries]
    counts = await _attachment_counts(session, ids)
    moods = await _moods_by_entry(session, ids)
    now = utcnow()
    return [EntrySummary(**_summary(e, counts.get(e.id, {}), moods.get(e.id, []), now)) for e in entries]


async def attachment_out(att: JournalAttachment, base_url: str, with_urls: bool = True) -> AttachmentOut:
    url = thumb = None
    if with_urls:
        store = get_media_store()
        url = await store.signed_url(att.storage_path, base_url)
        if att.thumbnail_path:
            thumb = await store.signed_url(att.thumbnail_path, base_url)
    return AttachmentOut(
        id=att.id, entry_id=att.entry_id, kind=att.kind, mime_type=att.mime_type, size_bytes=att.size_bytes,
        width=att.width, height=att.height, duration_ms=att.duration_ms, is_encrypted=att.is_encrypted,
        encryption_nonce=att.encryption_nonce, transcript=att.transcript, sort_order=att.sort_order,
        created_at=aware(att.created_at), url=url, thumbnail_url=thumb)


async def entry_out(session: AsyncSession, entry: JournalEntry, base_url: str) -> EntryOut:
    now = utcnow()
    sealed = is_sealed(entry, now)
    atts = [] if sealed else (await session.scalars(
        select(JournalAttachment).where(JournalAttachment.entry_id == entry.id, JournalAttachment.deleted_at.is_(None))
        .order_by(JournalAttachment.sort_order, JournalAttachment.created_at))).all()
    # A sealed letter still reports how many files it holds, without revealing them.
    counts = (await _attachment_counts(session, [entry.id])).get(entry.id, {})
    moods = (await _moods_by_entry(session, [entry.id])).get(entry.id, [])
    base = _summary(entry, counts, moods, now)
    return EntryOut(
        **base, body=None if sealed else entry.body, exclude_from_resurfacing=entry.exclude_from_resurfacing,
        ai_allowed=entry.ai_allowed, timezone=entry.timezone,
        attachments=[await attachment_out(a, base_url) for a in atts],
        mood_records=[MoodOut.model_validate(m) for m in moods],
    )


async def wipe_entry(session: AsyncSession, entry: JournalEntry) -> None:
    """Delete an entry. Its words and files are removed now; a content-free tombstone stays for 30 days
    so every device learns about the deletion, then the worker removes it."""
    atts = (await session.scalars(select(JournalAttachment).where(JournalAttachment.entry_id == entry.id))).all()
    paths = [p for a in atts for p in (a.storage_path, a.thumbnail_path) if p]
    for a in atts:
        await session.delete(a)
    entry.title = None
    entry.body = None
    entry.body_text = None
    entry.word_count = 0
    entry.tags = []
    entry.letter_recipient_label = None
    entry.letter_recipient_contact_id = None
    if entry.is_vault:
        entry.vault_ciphertext = ""  # keeps the Vault shape constraint; the ciphertext is gone
    entry.deleted_at = utcnow()
    entry.version += 1
    entry.updated_at = utcnow()
    for m in (await session.scalars(select(MoodRecord).where(MoodRecord.entry_id == entry.id))).all():
        m.entry_id = None
    await session.execute(delete(JournalEntryEmbedding).where(JournalEntryEmbedding.entry_id == entry.id))
    await session.flush()
    if paths:
        await get_media_store().delete(paths)


def new_object_paths(owner_id: uuid.UUID, entry_id: uuid.UUID, attachment_id: uuid.UUID) -> tuple[str, str]:
    return object_path(owner_id, entry_id, attachment_id), object_path(owner_id, entry_id, attachment_id, thumb=True)
