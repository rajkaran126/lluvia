"""Schemas for Memories, relationship intelligence, writing style, Journal AI and Muse (Phase 5)."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

MemoryCategory = Literal["shared_experience", "conversation", "favourite_activity", "achievement", "celebration",
                         "preference", "gift", "milestone", "fact", "other"]


def _clean(v: str | None) -> str | None:
    return v.strip() if isinstance(v, str) else v


# ---------------------------------------------------------------------------
# Memories
# ---------------------------------------------------------------------------
class MemorySourceIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: Literal["journal_entry", "muse_conversation"]
    id: uuid.UUID
    # The person confirmed they want this excerpt kept as a memory (Journal-to-Memories, step 5).
    consent: bool


class MemoryCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    contact_id: uuid.UUID | None = None
    category: MemoryCategory = "other"
    title: str = Field(min_length=1, max_length=120)
    body: str = Field(default="", max_length=2000)
    happened_on: date | None = None
    ai_allowed: bool = True
    is_pinned: bool = False
    source: MemorySourceIn | None = None
    # Save even though a near-identical memory exists.
    allow_duplicate: bool = False

    _strip = field_validator("title", "body")(_clean)


class MemoryUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int
    contact_id: uuid.UUID | None = None
    category: MemoryCategory | None = None
    title: str | None = Field(default=None, min_length=1, max_length=120)
    body: str | None = Field(default=None, max_length=2000)
    happened_on: date | None = None
    ai_allowed: bool | None = None
    is_pinned: bool | None = None

    _strip = field_validator("title", "body")(_clean)


class MemorySourceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    source_type: str
    source_id: uuid.UUID | None
    consented_at: datetime
    source_deleted_at: datetime | None


class MemoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    contact_id: uuid.UUID | None
    contact_name: str | None = None
    category: str
    title: str
    body: str
    happened_on: date | None
    origin: str
    ai_allowed: bool
    is_pinned: bool
    version: int
    created_at: datetime
    updated_at: datetime
    sources: list[MemorySourceOut] = []
    score: float | None = None


class MemoryPage(BaseModel):
    items: list[MemoryOut]
    next_cursor: str | None
    total: int
    limit: int


class SemanticStatus(BaseModel):
    available: bool
    simulated: bool
    provider: str | None


class MemorySearchOut(BaseModel):
    items: list[MemoryOut]
    mode: Literal["semantic", "keyword"]
    search: SemanticStatus


class MemoryBulkAI(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ids: list[uuid.UUID] = Field(min_length=1, max_length=500)
    ai_allowed: bool


class ProposalRequest(BaseModel):
    """Journal-to-Memories, steps 1–3: the person chose an excerpt and (optionally) a person."""
    model_config = ConfigDict(extra="forbid")
    entry_id: uuid.UUID
    excerpt: str = Field(min_length=1, max_length=2000)
    contact_id: uuid.UUID | None = None
    category: MemoryCategory | None = None
    # Vault entries are decrypted on the device; the excerpt is only sent if the person confirmed.
    vault_confirmed: bool = False
    # Ask the AI to tidy the excerpt into a memory (Plus, Journal AI on). Otherwise a plain proposal.
    use_ai: bool = False


class ProposalOut(BaseModel):
    contact_id: uuid.UUID | None
    category: str
    title: str
    body: str
    happened_on: date | None
    source: dict
    provider: str | None
    notice: str | None = None
    duplicate_of: MemoryOut | None = None


class DerivedCount(BaseModel):
    entry_id: uuid.UUID
    memories: int


# ---------------------------------------------------------------------------
# Writing style
# ---------------------------------------------------------------------------
class StyleExample(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(min_length=20, max_length=600)
    source: Literal["typed", "greeting"] = "typed"

    _strip = field_validator("text")(_clean)


class WritingStyleIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool
    examples: list[StyleExample] = Field(default_factory=list, max_length=5)


class WritingStyleOut(BaseModel):
    enabled: bool
    examples: list[StyleExample]
    available_on_plan: bool


# ---------------------------------------------------------------------------
# Relationship intelligence
# ---------------------------------------------------------------------------
class IntelligenceStatus(BaseModel):
    ai: dict
    search: SemanticStatus
    memory_ai_enabled: bool
    muse_on_plan: bool
    journal_ai_on_plan: bool
    advanced_memory_on_plan: bool
    assist_usage: dict


class Starter(BaseModel):
    text: str
    memory_ids: list[str] = []


class StartersOut(BaseModel):
    contact_id: uuid.UUID
    starters: list[Starter]
    context_used: dict
    provider: str
    notice: str | None = None


class Suggestion(BaseModel):
    kind: Literal["occasion_greeting"]
    contact_id: uuid.UUID | None
    contact_name: str | None
    occasion_id: uuid.UUID
    occasion_kind: str
    title: str
    date: date
    days_until: int
    has_greeting: bool


# ---------------------------------------------------------------------------
# Journal AI (§15)
# ---------------------------------------------------------------------------
JournalTask = Literal["summary", "reflection", "gratitude", "achievements", "themes", "organise", "grammar"]


class VaultItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    entry_id: uuid.UUID
    text: str = Field(min_length=1, max_length=8000)


class JournalAssistRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    task: JournalTask
    entry_ids: list[uuid.UUID] = Field(default_factory=list, max_length=60)
    start: date | None = None
    end: date | None = None
    # Vault content decrypted on the device for this one request (§17.3). Requires vault_confirmed.
    vault_items: list[VaultItem] = Field(default_factory=list, max_length=10)
    vault_confirmed: bool = False
    # For "organise" and "grammar": text the person typed or selected.
    text: str | None = Field(default=None, max_length=8000)


class ScopeEntry(BaseModel):
    id: uuid.UUID
    date: date
    title: str | None
    vault: bool = False


class RecordedPoint(BaseModel):
    text: str
    entry_ids: list[str] = []


class JournalAssistOut(BaseModel):
    task: str
    # What the entries say (each point cites the entries it comes from).
    recorded: list[RecordedPoint]
    # The AI's own interpretation or writing — labelled as generated in the apps.
    generated: str
    scope: list[ScopeEntry]
    skipped: dict
    provider: str
    notice: str | None = None
    usage: dict
    can_save: bool


class ReflectionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["summary", "reflection", "gratitude", "achievements", "themes"]
    title: str = Field(min_length=1, max_length=120)
    period_start: date | None = None
    period_end: date | None = None
    entry_ids: list[uuid.UUID] = Field(default_factory=list, max_length=60)
    recorded: list[RecordedPoint] = Field(default_factory=list, max_length=40)
    reflection: str = Field(default="", max_length=6000)
    provider: str = Field(max_length=20)


class ReflectionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    kind: str
    title: str
    period_start: date | None
    period_end: date | None
    entry_ids: list[uuid.UUID]
    recorded: list[RecordedPoint]
    reflection: str
    provider: str
    created_at: datetime


class JournalSearchHit(BaseModel):
    id: uuid.UUID
    date: date
    title: str | None
    snippet: str
    score: float


class JournalSearchOut(BaseModel):
    items: list[JournalSearchHit]
    searched: int
    search: SemanticStatus


# ---------------------------------------------------------------------------
# Muse (§20)
# ---------------------------------------------------------------------------
class MuseMessageIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(min_length=1, max_length=2000)

    _strip = field_validator("text")(_clean)


class ActionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    kind: str
    summary: str
    payload: dict
    status: str
    result: dict | None
    error: str | None
    created_at: datetime
    decided_at: datetime | None


class MuseMessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    role: str
    content: str
    tool_name: str | None
    tool_payload: dict | None
    provider: str | None
    created_at: datetime


class ConversationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    title: str
    created_at: datetime
    updated_at: datetime


class ConversationDetail(ConversationOut):
    messages: list[MuseMessageOut]
    actions: list[ActionOut]


class MuseTurnOut(BaseModel):
    conversation: ConversationOut
    messages: list[MuseMessageOut]
    actions: list[ActionOut]
    provider: str
    notice: str | None = None
    usage: dict
