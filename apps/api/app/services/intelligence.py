"""
Relationship Intelligence Engine (spec §19): the one place that decides what an AI request may know
about a person.

Inputs, in order of the switches that must all be on:
* the request's own switch ("use what I've saved about them"),
* the contact's "AI may use what I've saved" switch (``contacts.ai_context_allowed``),
* for profile fields: that field is in the contact's Muse permissions,
* for memories: the account-wide memory switch (``memory_ai_enabled``) and the memory's own switch.

Diary entries are never read here. A diary excerpt reaches this engine only after the person turned it
into a memory and approved it. Everything returned is labelled as information, not instructions, and
carries a source reference so the apps can show what was used.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.models import Contact, ContactPreferences, Greeting, Memory, UserPreferences, WritingProfile
from app.services import memories as mem
from app.services.usage import has_feature

MAX_MEMORIES = 6
MAX_STYLE_EXAMPLES = 5
STYLE_EXAMPLE_CHARS = 600
CONTEXT_FIELDS = ("interests", "hobbies", "favourite_colours", "favourite_foods")


@dataclass
class ContextUsed:
    fields: list[str] = field(default_factory=list)
    memories: list[dict] = field(default_factory=list)   # [{"id", "title"}]
    previous_greetings: int = 0
    writing_style: bool = False

    def as_dict(self) -> dict:
        return {"fields": self.fields, "memories": self.memories, "previous_greetings": self.previous_greetings,
                "writing_style": self.writing_style}


def _when(d: date | None) -> str | None:
    return d.strftime("%B %Y") if d else None


async def memories_allowed(session: AsyncSession, owner_id: uuid.UUID) -> bool:
    prefs = await session.get(UserPreferences, owner_id)
    return bool(prefs is None or prefs.memory_ai_enabled)


async def relevant_memories(session: AsyncSession, owner_id: uuid.UUID, contact_id: uuid.UUID, query: str | None,
                            limit: int = MAX_MEMORIES) -> list[Memory]:
    """Memories about this person that may be used with AI, most relevant first."""
    if query:
        hits = await mem.semantic_search(session, owner_id, query, contact_id=contact_id, ai_only=True, limit=limit)
        if hits:
            ranked = [h.memory for h in hits]
            pinned = [m for m in ranked if m.is_pinned]
            return (pinned + [m for m in ranked if not m.is_pinned])[:limit]
    rows = (await session.scalars(select(Memory).where(
        Memory.owner_id == owner_id, Memory.contact_id == contact_id, Memory.ai_allowed.is_(True))
        .order_by(Memory.is_pinned.desc(), Memory.updated_at.desc()).limit(limit))).all()
    return list(rows)


async def contact_context(session: AsyncSession, owner_id: uuid.UUID, contact_id: uuid.UUID | None,
                          use_details: bool, *, query: str | None = None,
                          exclude_greeting: uuid.UUID | None = None) -> tuple[Contact | None, dict, ContextUsed]:
    used = ContextUsed()
    if contact_id is None:
        return None, {}, used
    contact = await session.get(Contact, contact_id)
    if contact is None or contact.owner_id != owner_id or contact.deleted_at is not None:
        raise ApiError(404, "not_found", "That person isn't in your Circle.")
    ctx: dict = {"relationship": contact.relationship_label or contact.relationship_type}
    if not (use_details and contact.ai_context_allowed):
        return contact, ctx, used

    prefs = await session.get(ContactPreferences, contact.id)
    allowed = set(prefs.ai_allowed_fields or []) if prefs is not None else set()
    for key in CONTEXT_FIELDS:
        values = [str(v)[:40] for v in (getattr(prefs, key, None) or [])][:8] if key in allowed else []
        if values:
            ctx[key] = values
            used.fields.append(key)
    if "nickname" in allowed and contact.nickname:
        ctx["nickname"] = contact.nickname[:60]
        used.fields.append("nickname")
    if "notes" in allowed and contact.notes:
        ctx["about_them"] = contact.notes[:300]
        used.fields.append("notes")

    if await memories_allowed(session, owner_id):
        found = await relevant_memories(session, owner_id, contact.id, query)
        if found:
            ctx["shared_memories"] = [{k: v for k, v in {"title": m.title[:120], "detail": m.body[:300],
                                                         "when": _when(m.happened_on)}.items() if v} for m in found]
            used.memories = [{"id": str(m.id), "title": m.title} for m in found]

    # Openings of recent greetings to this person, so new ones don't repeat them.
    stmt = (select(Greeting.body).where(Greeting.owner_id == owner_id, Greeting.contact_id == contact.id,
                                        Greeting.deleted_at.is_(None), Greeting.body != "")
            .order_by(Greeting.updated_at.desc()).limit(2))
    if exclude_greeting:
        stmt = stmt.where(Greeting.id != exclude_greeting)
    previous = [b[:160] for b in (await session.scalars(stmt)).all()]
    if previous:
        ctx["recent_greetings_to_avoid_repeating"] = previous
        used.previous_greetings = len(previous)
    return contact, ctx, used


async def writing_style(session: AsyncSession, owner_id: uuid.UUID) -> list[str]:
    """Examples the person chose for style adaptation (Plus), or [] when off."""
    profile = await session.get(WritingProfile, owner_id)
    if profile is None or not profile.enabled or not profile.examples:
        return []
    if not await has_feature(session, owner_id, "writing_style"):
        return []
    return [str(e.get("text", ""))[:STYLE_EXAMPLE_CHARS] for e in profile.examples if e.get("text")][:MAX_STYLE_EXAMPLES]


def style_block(examples: list[str]) -> str:
    if not examples:
        return ""
    import json
    return ("Match the sender's own writing style — rhythm, vocabulary, punctuation and warmth — shown in these "
            "examples they chose. Do not copy their sentences or facts.\n"
            f"<style_examples>{json.dumps(examples, ensure_ascii=False)}</style_examples>\n")
