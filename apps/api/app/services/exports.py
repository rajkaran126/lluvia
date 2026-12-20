"""
Diary export and account data export (spec §13.10, §17.4).

Both produce a zip the person can keep. Standard entries are written as Markdown (readable anywhere) and
as structured JSON (re-importable). Vault entries stay encrypted exactly as stored, together with the
wrapped key, so only the person's passphrase or recovery code can open them — the export never weakens
the Vault.
"""

from __future__ import annotations

import json
import re
import tempfile
import uuid
import zipfile
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    AIAction, AIConversation, AIMessage, AuditLog, Card, Contact, ContactGroup, ContactGroupMember, ContactPreferences, Delivery, Greeting, GreetingVersion,
    Journal, JournalAttachment, JournalCategory, JournalEntry, MediaAsset, MoodRecord, Notification, Occasion, Profile,
    JournalReflection, Memory, MemorySource, RecipientConsent, ScheduledJob, Subscription, Template, UserDevice,
    UserPreferences, VaultKey, WritingProfile, utcnow,
    DigitalGift, GiftIdea, LifeReplay, MediaRenderJob, MemoryBook, Payment, RelationshipRitual, RitualLog, TimeCapsule,
    TimeCapsuleItem, SurpriseContribution, SurpriseEvent, SurprisePage, VoiceGreeting,
)
from app.services import journal_doc
from app.services.journal import is_sealed
from app.services.media import CARD_BUCKET, get_media_store
from app.services.moments import CELEBRATION_BUCKET

EXT = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/heic": "heic",
       "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/m4a": "m4a", "audio/x-m4a": "m4a",
       "audio/aac": "aac", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/3gpp": "3gp"}

README = """LLUVIA export — {when}

This archive was created at your request and contains your own data. Keep it somewhere safe:
standard diary entries inside are NOT encrypted.

  entries/        each standard entry as a Markdown file
  entries.json    the same entries in LLUVIA's structured format (re-importable)
  media/          photos and voice notes from those entries (photos without location metadata)
  moods.json      moods you recorded
  vault/          Private Vault entries, still encrypted (XChaCha20-Poly1305). vault/keys.json holds
                  your Vault key wrapped by your passphrase (scrypt) and by your recovery code. They can
                  only be opened with one of those; LLUVIA cannot open them for you.
{extra}"""


def _slug(text: str | None) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")
    return s[:40] or "entry"


def _iso(v: Any) -> Any:
    if isinstance(v, (datetime,)):
        return v.isoformat()
    if isinstance(v, uuid.UUID):
        return str(v)
    if hasattr(v, "isoformat"):
        return v.isoformat()
    return v


def _row(obj: Any, skip: tuple[str, ...] = ()) -> dict:
    return {c.key: _iso(getattr(obj, c.key)) for c in obj.__mapper__.column_attrs if c.key not in skip}


async def _write_journal(zf: zipfile.ZipFile, session: AsyncSession, owner_id: uuid.UUID,
                         entry_ids: list[uuid.UUID] | None, include_media: bool, include_sealed: bool) -> dict:
    stmt = select(JournalEntry).where(JournalEntry.owner_id == owner_id, JournalEntry.deleted_at.is_(None))
    if entry_ids:
        stmt = stmt.where(JournalEntry.id.in_(entry_ids))
    entries = (await session.scalars(stmt.order_by(JournalEntry.entry_date, JournalEntry.created_at))).all()
    journals = {j.id: j.name for j in (await session.scalars(select(Journal).where(Journal.owner_id == owner_id))).all()}
    categories = {c.id: c.name for c in (await session.scalars(
        select(JournalCategory).where(JournalCategory.owner_id == owner_id))).all()}
    ids = [e.id for e in entries]
    atts_by_entry: dict[uuid.UUID, list[JournalAttachment]] = {}
    if ids:
        for a in (await session.scalars(select(JournalAttachment).where(
                JournalAttachment.entry_id.in_(ids), JournalAttachment.deleted_at.is_(None))
                .order_by(JournalAttachment.sort_order))).all():
            atts_by_entry.setdefault(a.entry_id, []).append(a)
    moods_by_entry: dict[uuid.UUID, list[str]] = {}
    if ids:
        for m in (await session.scalars(select(MoodRecord).where(
                MoodRecord.entry_id.in_(ids), MoodRecord.deleted_at.is_(None)))).all():
            moods_by_entry.setdefault(m.entry_id, []).append(m.custom_label or m.mood)

    store = get_media_store() if include_media else None
    structured, vault_entries, sealed_skipped, missing_files = [], [], 0, 0
    for e in entries:
        atts = atts_by_entry.get(e.id, [])
        files: dict[str, str] = {}
        for a in atts:
            if store is None:
                continue
            data = await store.get(a.storage_path)
            if data is None:
                missing_files += 1
                continue
            name = (f"vault/media/{a.id}.bin" if a.is_encrypted else f"media/{a.id}.{EXT.get(a.mime_type, 'bin')}")
            zf.writestr(name, data)
            files[str(a.id)] = name
        att_meta = [{"id": str(a.id), "kind": a.kind, "mime_type": a.mime_type, "size_bytes": a.size_bytes,
                     "duration_ms": a.duration_ms, "transcript": a.transcript, "file": files.get(str(a.id)),
                     "encryption_nonce": a.encryption_nonce} for a in atts]
        common = {"id": str(e.id), "entry_type": e.entry_type, "entry_date": e.entry_date.isoformat(),
                  "journal": journals.get(e.journal_id), "is_favourite": e.is_favourite, "is_pinned": e.is_pinned,
                  "unlock_at": _iso(e.unlock_at), "archived": e.archived_at is not None,
                  "created_at": _iso(e.created_at), "updated_at": _iso(e.updated_at)}
        if e.is_vault:
            vault_entries.append({**common, "key_id": str(e.vault_key_id), "ciphertext": e.vault_ciphertext,
                                  "nonce": e.vault_nonce, "aad": f"lluvia-vault-v1:{e.id}", "attachments": att_meta})
            continue
        if is_sealed(e) and not include_sealed:
            sealed_skipped += 1
            structured.append({**common, "sealed": True})
            continue
        item = {**common, "title": e.title, "category": categories.get(e.category_id), "tags": list(e.tags or []),
                "moods": moods_by_entry.get(e.id, []), "letter_recipient": e.letter_recipient_label,
                "body": e.body, "word_count": e.word_count, "attachments": att_meta}
        structured.append(item)
        rel = {k: "../" + v for k, v in files.items()}
        front = ["---", f"date: {e.entry_date.isoformat()}", f"type: {e.entry_type}"]
        if e.title:
            front.append("title: " + json.dumps(e.title, ensure_ascii=False))
        if e.tags:
            front.append("tags: " + json.dumps(list(e.tags), ensure_ascii=False))
        if item["moods"]:
            front.append("moods: " + json.dumps(item["moods"], ensure_ascii=False))
        front.append("---\n")
        md = "\n".join(front) + (f"# {e.title}\n\n" if e.title else "") + journal_doc.to_markdown(e.body, rel)
        inline = set(journal_doc.normalise(e.body)[1]) if e.body else set()
        for a in atts:
            if a.kind == "photo" and str(a.id) in rel and str(a.id) not in inline:
                md += f"\n![photo]({rel[str(a.id)]})\n"
            if a.kind == "audio" and str(a.id) in rel:
                md += f"\n[Voice note]({rel[str(a.id)]})" + (f"\n\n> {a.transcript}" if a.transcript else "") + "\n"
        zf.writestr(f"entries/{e.entry_date.isoformat()}-{_slug(e.title)}-{str(e.id)[:8]}.md", md)

    zf.writestr("entries.json", json.dumps({"format": "lluvia-journal-v1", "entries": structured},
                                           ensure_ascii=False, indent=2))
    if vault_entries:
        key = await session.get(VaultKey, owner_id)
        zf.writestr("vault/entries.json", json.dumps({"format": "lluvia-vault-v1", "entries": vault_entries},
                                                     ensure_ascii=False, indent=2))
        if key:
            zf.writestr("vault/keys.json", json.dumps(_row(key, skip=("owner_id",)), indent=2))
    return {"entries": len(structured), "vault_entries": len(vault_entries), "sealed_skipped": sealed_skipped,
            "missing_files": missing_files}


def _spool() -> tempfile.SpooledTemporaryFile:
    return tempfile.SpooledTemporaryFile(max_size=32 * 1024 * 1024)


async def build_journal_export(session: AsyncSession, owner_id: uuid.UUID, entry_ids: list[uuid.UUID] | None,
                               include_media: bool) -> tuple[Any, dict]:
    buf = _spool()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        stats = await _write_journal(zf, session, owner_id, entry_ids, include_media, include_sealed=False)
        if not entry_ids:
            moods = (await session.scalars(select(MoodRecord).where(
                MoodRecord.owner_id == owner_id, MoodRecord.deleted_at.is_(None)).order_by(MoodRecord.recorded_at))).all()
            zf.writestr("moods.json", json.dumps([_row(m, skip=("owner_id", "deleted_at")) for m in moods],
                                                 ensure_ascii=False, indent=2))
        extra = ""
        if stats["sealed_skipped"]:
            extra += (f"\n{stats['sealed_skipped']} letter(s) to your future self are still sealed and are listed "
                      "without their contents. They are included in a full account data export.\n")
        if not include_media:
            extra += "\nPhotos and voice notes were not included (you chose a text-only export).\n"
        if stats["missing_files"]:
            extra += f"\n{stats['missing_files']} file(s) could not be read from storage and are missing.\n"
        zf.writestr("README.txt", README.format(when=utcnow().strftime("%Y-%m-%d %H:%M UTC"), extra=extra))
    buf.seek(0)
    return buf, stats


async def build_account_export(session: AsyncSession, profile: Profile) -> Any:
    """Everything LLUVIA stores about the person (spec §17.4 'account data export')."""
    owner = profile.id
    buf = _spool()

    async def rows(model, *where, skip=("owner_id",)):
        return [_row(r, skip) for r in (await session.scalars(select(model).where(*where))).all()]

    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        contact_ids = [c.id for c in (await session.scalars(select(Contact).where(Contact.owner_id == owner))).all()]
        group_ids = [g.id for g in (await session.scalars(select(ContactGroup).where(ContactGroup.owner_id == owner))).all()]
        account = {
            "profile": _row(profile),
            "preferences": _row(await session.get(UserPreferences, owner), skip=("user_id",)),
            "subscriptions": await rows(Subscription, Subscription.user_id == owner, skip=("user_id",)),
            "payments": await rows(Payment, Payment.user_id == owner, skip=("user_id",)),
            "devices": await rows(UserDevice, UserDevice.user_id == owner, skip=("user_id",)),
            "contacts": await rows(Contact, Contact.owner_id == owner),
            "contact_preferences": await rows(ContactPreferences, ContactPreferences.contact_id.in_(contact_ids),
                                              skip=()) if contact_ids else [],
            "groups": await rows(ContactGroup, ContactGroup.owner_id == owner),
            "group_members": await rows(ContactGroupMember, ContactGroupMember.group_id.in_(group_ids),
                                        skip=()) if group_ids else [],
            "occasions": await rows(Occasion, Occasion.owner_id == owner),
            "journals": await rows(Journal, Journal.owner_id == owner),
            "journal_categories": await rows(JournalCategory, JournalCategory.owner_id == owner),
            "moods": await rows(MoodRecord, MoodRecord.owner_id == owner),
            "activity_log": await rows(AuditLog, AuditLog.actor_id == owner, skip=("actor_id",)),
        }
        zf.writestr("account.json", json.dumps(account, ensure_ascii=False, indent=2))

        # Wishes and Flow (Phase 4). Consent link tokens are stored only as hashes and are left out.
        store = get_media_store(CARD_BUCKET)
        card_images = []
        for a in (await session.scalars(select(MediaAsset).where(MediaAsset.owner_id == owner,
                                                                 MediaAsset.kind == "card_image",
                                                                 MediaAsset.deleted_at.is_(None)))).all():
            data = await store.get(a.storage_path)
            name = f"card-images/{a.id}.{EXT.get(a.mime_type, 'bin')}" if data is not None else None
            if data is not None:
                zf.writestr(name, data)
            card_images.append({**_row(a, skip=("owner_id", "storage_path")), "file": name})
        wishes = {
            "greetings": await rows(Greeting, Greeting.owner_id == owner),
            "greeting_versions": await rows(GreetingVersion, GreetingVersion.owner_id == owner),
            "templates": await rows(Template, Template.owner_id == owner),
            "cards": await rows(Card, Card.owner_id == owner),
            "card_images": card_images,
            "scheduled": await rows(ScheduledJob, ScheduledJob.owner_id == owner),
            "deliveries": await rows(Delivery, Delivery.owner_id == owner),
            "notifications": await rows(Notification, Notification.owner_id == owner),
            "whatsapp_consents": await rows(RecipientConsent, RecipientConsent.owner_id == owner,
                                            skip=("owner_id", "token_hash")),
        }
        zf.writestr("wishes.json", json.dumps(wishes, ensure_ascii=False, indent=2))

        # Memories, Muse and Journal AI (Phase 5). Search vectors are derived data and are left out.
        memory_ids = [m.id for m in (await session.scalars(select(Memory).where(Memory.owner_id == owner))).all()]
        intelligence = {
            "memories": await rows(Memory, Memory.owner_id == owner),
            "memory_sources": await rows(MemorySource, MemorySource.owner_id == owner) if memory_ids else [],
            "writing_style": await rows(WritingProfile, WritingProfile.owner_id == owner),
            "muse_conversations": await rows(AIConversation, AIConversation.owner_id == owner),
            "muse_messages": await rows(AIMessage, AIMessage.owner_id == owner),
            "muse_suggestions": await rows(AIAction, AIAction.owner_id == owner),
            "journal_reflections": await rows(JournalReflection, JournalReflection.owner_id == owner),
        }
        zf.writestr("intelligence.json", json.dumps(intelligence, ensure_ascii=False, indent=2))

        # Moments, voice greetings and gifts (Phase 6). Password hashes and link slugs are left out.
        cstore = get_media_store(CELEBRATION_BUCKET)
        celebration_media = []
        for a in (await session.scalars(select(MediaAsset).where(
                MediaAsset.owner_id == owner, MediaAsset.kind.in_(("celebration_image", "audio", "video")),
                MediaAsset.deleted_at.is_(None)))).all():
            data = await cstore.get(a.storage_path)
            ext = EXT.get(a.mime_type, "bin")
            name = f"celebration-media/{a.id}.{ext}" if data is not None else None
            if data is not None:
                zf.writestr(name, data)
            celebration_media.append({**_row(a, skip=("owner_id", "storage_path")), "file": name})
        celebrations = {
            "surprise_pages": await rows(SurprisePage, SurprisePage.owner_id == owner,
                                         skip=("owner_id", "password_hash", "public_slug")),
            "surprise_messages_and_rsvps": await rows(SurpriseContribution, SurpriseContribution.owner_id == owner),
            "surprise_counts": await rows(SurpriseEvent, SurpriseEvent.owner_id == owner),
            "voice_greetings": await rows(VoiceGreeting, VoiceGreeting.owner_id == owner),
            "digital_gifts": await rows(DigitalGift, DigitalGift.owner_id == owner, skip=("owner_id", "public_slug")),
            "gift_ideas_and_history": await rows(GiftIdea, GiftIdea.owner_id == owner),
            "time_capsules": await rows(TimeCapsule, TimeCapsule.owner_id == owner, skip=("owner_id", "public_slug")),
            "time_capsule_items": await rows(TimeCapsuleItem, TimeCapsuleItem.owner_id == owner),
            "rituals": await rows(RelationshipRitual, RelationshipRitual.owner_id == owner),
            "ritual_log": await rows(RitualLog, RitualLog.owner_id == owner),
            "life_replays": await rows(LifeReplay, LifeReplay.owner_id == owner),
            "memory_books": await rows(MemoryBook, MemoryBook.owner_id == owner),
            "slideshow_videos": await rows(MediaRenderJob, MediaRenderJob.owner_id == owner),
            "media": celebration_media,
        }
        zf.writestr("celebrations.json", json.dumps(celebrations, ensure_ascii=False, indent=2, default=str))
        await _write_journal(zf, session, owner, None, include_media=True, include_sealed=True)
        zf.writestr("README.txt", README.format(
            when=utcnow().strftime("%Y-%m-%d %H:%M UTC"),
            extra="\n  account.json    your profile, settings, plan, devices, Circle, occasions, moods and the\n"
                  "                  activity log of your own account actions\n"
                  "  wishes.json     greetings, versions, templates, cards, schedules, deliveries, notifications\n"
                  "  intelligence.json  memories (and where they came from), writing-style examples, Muse\n"
                  "                  conversations and suggestions, saved diary reflections\n"
                  "  celebrations.json  surprise pages (drafts and published), messages and RSVPs you received,\n"
                  "                  voice greetings, virtual gifts, gift ideas and history, time capsules\n"
                  "                  (including unopened ones), rituals, Life Replays, memory books; files are in\n"
                  "                  celebration-media/\n"
                  "\nLetters to your future self are included here even if still sealed.\n"))
    buf.seek(0)
    return buf


def iter_file(buf, chunk: int = 64 * 1024):
    try:
        while data := buf.read(chunk):
            yield data
    finally:
        buf.close()

