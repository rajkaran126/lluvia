"""Journal request/response schemas. Mirrored in packages/contracts/src/journal.ts."""
import base64
import binascii
import uuid
from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

EntryType = Literal["daily", "personal", "gratitude", "dream", "travel", "relationship", "achievement",
                    "reflection", "goals", "private_letter", "unsent_letter", "future_letter", "photo", "voice"]
MoodKind = Literal["happy", "excited", "calm", "grateful", "neutral", "tired", "stressed", "sad", "frustrated",
                   "custom"]
AttachmentKind = Literal["photo", "audio", "video", "document"]

MAX_CIPHERTEXT_CHARS = 2_000_000   # base64 of ~1.5 MB; Vault entries are text, attachments travel separately
MAX_TAGS = 30
HEX_COLOUR = r"^#[0-9A-Fa-f]{6}$"


def _b64(value: str | None, field: str, max_len: int) -> str | None:
    if value is None:
        return None
    if len(value) > max_len:
        raise ValueError(f"{field} is too large.")
    try:
        base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError(f"{field} must be base64.") from None
    return value


def _clean_tags(tags: list[str]) -> list[str]:
    seen: dict[str, str] = {}
    for t in tags:
        t = " ".join(t.strip().lstrip("#").split())
        if not t:
            continue
        if len(t) > 40:
            raise ValueError("Tags can be up to 40 characters.")
        seen.setdefault(t.lower(), t)
    if len(seen) > MAX_TAGS:
        raise ValueError(f"An entry can have up to {MAX_TAGS} tags.")
    return list(seen.values())


# ---------------------------------------------------------------------------
# Journals (notebooks) and categories
# ---------------------------------------------------------------------------
class JournalOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    name: str
    colour: str | None
    is_default: bool
    sort_order: int
    entry_count: int = 0
    version: int


class JournalCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=60)
    colour: str | None = Field(default=None, pattern=HEX_COLOUR)

    @field_validator("name")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = " ".join(v.split())
        if not v:
            raise ValueError("Give the journal a name.")
        return v


class JournalUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int
    name: str | None = Field(default=None, min_length=1, max_length=60)
    colour: str | None = Field(default=None, pattern=HEX_COLOUR)
    sort_order: int | None = Field(default=None, ge=0, le=10_000)


class CategoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    name: str
    version: int


class CategoryCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=40)


class CategoryUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int
    name: str = Field(min_length=1, max_length=40)


# ---------------------------------------------------------------------------
# Attachments and moods
# ---------------------------------------------------------------------------
class AttachmentOut(BaseModel):
    id: uuid.UUID
    entry_id: uuid.UUID
    kind: AttachmentKind
    mime_type: str
    size_bytes: int
    width: int | None
    height: int | None
    duration_ms: int | None
    is_encrypted: bool
    encryption_nonce: str | None
    transcript: str | None
    sort_order: int
    created_at: datetime
    url: str | None = None
    thumbnail_url: str | None = None


class AttachmentUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    transcript: str | None = Field(default=None, max_length=20_000)
    sort_order: int | None = Field(default=None, ge=0, le=10_000)


class MoodOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    mood: MoodKind
    custom_label: str | None
    intensity: int | None
    note: str | None
    recorded_at: datetime
    local_date: date
    entry_id: uuid.UUID | None
    version: int


class MoodCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: uuid.UUID
    mood: MoodKind
    custom_label: str | None = Field(default=None, max_length=40)
    intensity: int | None = Field(default=None, ge=1, le=5)
    note: str | None = Field(default=None, max_length=500)
    recorded_at: datetime
    local_date: date | None = None
    entry_id: uuid.UUID | None = None

    @model_validator(mode="after")
    def _custom(self) -> "MoodCreate":
        if self.mood == "custom" and not (self.custom_label or "").strip():
            raise ValueError("Name your mood.")
        if self.mood != "custom":
            self.custom_label = None
        return self


class MoodUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int
    mood: MoodKind | None = None
    custom_label: str | None = Field(default=None, max_length=40)
    intensity: int | None = Field(default=None, ge=1, le=5)
    note: str | None = Field(default=None, max_length=500)
    entry_id: uuid.UUID | None = None


class MoodOverview(BaseModel):
    start: date
    end: date
    total: int
    counts: dict[str, int]
    average_intensity: dict[str, float]
    days: list["DayMoods"]


class DayMoods(BaseModel):
    date: date
    moods: list[MoodKind]


# ---------------------------------------------------------------------------
# Entries
# ---------------------------------------------------------------------------
class _EntryFields(BaseModel):
    journal_id: uuid.UUID | None = None
    category_id: uuid.UUID | None = None
    entry_type: EntryType = "daily"
    title: str | None = Field(default=None, max_length=200)
    body: dict[str, Any] | None = None
    entry_date: date
    tags: list[str] = Field(default_factory=list, max_length=60)
    is_favourite: bool = False
    is_pinned: bool = False
    letter_recipient_contact_id: uuid.UUID | None = None
    letter_recipient_label: str | None = Field(default=None, max_length=80)
    unlock_at: datetime | None = None
    exclude_from_resurfacing: bool = False
    ai_allowed: bool = False

    @field_validator("tags")
    @classmethod
    def _tags(cls, v: list[str]) -> list[str]:
        return _clean_tags(v)


class EntryCreate(_EntryFields):
    model_config = ConfigDict(extra="forbid")
    id: uuid.UUID
    is_vault: bool = False
    vault_ciphertext: str | None = None
    vault_nonce: str | None = None
    vault_key_id: uuid.UUID | None = None

    @model_validator(mode="after")
    def _vault_shape(self) -> "EntryCreate":
        _b64(self.vault_ciphertext, "vault_ciphertext", MAX_CIPHERTEXT_CHARS)
        _b64(self.vault_nonce, "vault_nonce", 64)
        if self.is_vault:
            if not (self.vault_ciphertext and self.vault_nonce and self.vault_key_id):
                raise ValueError("A Vault entry needs its ciphertext, nonce and key id.")
            # Everything private lives inside the ciphertext; refuse plaintext that would leak it.
            if self.title or self.body or self.tags or self.category_id or self.ai_allowed \
                    or self.letter_recipient_contact_id or self.letter_recipient_label:
                raise ValueError("A Vault entry can't carry readable content outside its ciphertext.")
        elif self.vault_ciphertext or self.vault_nonce or self.vault_key_id:
            raise ValueError("Only Vault entries carry ciphertext.")
        return self


class EntryUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int
    journal_id: uuid.UUID | None = None
    category_id: uuid.UUID | None = None
    entry_type: EntryType | None = None
    title: str | None = Field(default=None, max_length=200)
    body: dict[str, Any] | None = None
    entry_date: date | None = None
    tags: list[str] | None = Field(default=None, max_length=60)
    is_favourite: bool | None = None
    is_pinned: bool | None = None
    letter_recipient_contact_id: uuid.UUID | None = None
    letter_recipient_label: str | None = Field(default=None, max_length=80)
    unlock_at: datetime | None = None
    exclude_from_resurfacing: bool | None = None
    ai_allowed: bool | None = None
    archived: bool | None = None
    vault_ciphertext: str | None = None
    vault_nonce: str | None = None

    @field_validator("tags")
    @classmethod
    def _tags(cls, v: list[str] | None) -> list[str] | None:
        return None if v is None else _clean_tags(v)

    @model_validator(mode="after")
    def _b64s(self) -> "EntryUpdate":
        _b64(self.vault_ciphertext, "vault_ciphertext", MAX_CIPHERTEXT_CHARS)
        _b64(self.vault_nonce, "vault_nonce", 64)
        if bool(self.vault_ciphertext) != bool(self.vault_nonce):
            raise ValueError("Send the new ciphertext and its nonce together.")
        return self


class EntrySummary(BaseModel):
    id: uuid.UUID
    journal_id: uuid.UUID | None
    category_id: uuid.UUID | None
    entry_type: EntryType
    title: str | None
    excerpt: str | None
    word_count: int
    entry_date: date
    tags: list[str]
    is_favourite: bool
    is_pinned: bool
    is_vault: bool
    vault_ciphertext: str | None
    vault_nonce: str | None
    vault_key_id: uuid.UUID | None
    unlock_at: datetime | None
    sealed: bool
    letter_recipient_label: str | None
    letter_recipient_contact_id: uuid.UUID | None
    attachment_count: int
    photo_count: int
    audio_count: int
    moods: list[MoodKind]
    archived_at: datetime | None
    version: int
    created_at: datetime
    updated_at: datetime


class EntryOut(EntrySummary):
    body: dict[str, Any] | None
    exclude_from_resurfacing: bool
    ai_allowed: bool
    timezone: str
    attachments: list[AttachmentOut]
    mood_records: list[MoodOut]


class EntryPage(BaseModel):
    items: list[EntrySummary]
    total: int
    offset: int
    limit: int


class TagCount(BaseModel):
    tag: str
    count: int


class JournalDay(BaseModel):
    date: date
    entry_count: int
    moods: list[MoodKind]


class JournalCalendar(BaseModel):
    start: date
    end: date
    days: list[JournalDay]


class OnThisDayItem(BaseModel):
    years_ago: int
    entry: EntrySummary


class OnThisDay(BaseModel):
    enabled: bool
    date: date
    items: list[OnThisDayItem]


# ---------------------------------------------------------------------------
# Private Vault keys
# ---------------------------------------------------------------------------
class KdfParams(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Literal["scrypt", "hkdf-sha256"]
    salt: str = Field(min_length=16, max_length=64)
    N: int | None = Field(default=None, ge=2**14, le=2**20)
    r: int | None = Field(default=None, ge=8, le=16)
    p: int | None = Field(default=None, ge=1, le=4)

    @model_validator(mode="after")
    def _params(self) -> "KdfParams":
        _b64(self.salt, "salt", 64)
        if self.name == "scrypt" and not (self.N and self.r and self.p):
            raise ValueError("scrypt needs N, r and p.")
        return self


class VaultKeyIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key_id: uuid.UUID
    algorithm: Literal["xchacha20poly1305"] = "xchacha20poly1305"
    passphrase_kdf: KdfParams
    wrapped_key_passphrase: str
    wrapped_key_passphrase_nonce: str
    recovery_kdf: KdfParams
    wrapped_key_recovery: str
    wrapped_key_recovery_nonce: str

    @model_validator(mode="after")
    def _b64s(self) -> "VaultKeyIn":
        for f in ("wrapped_key_passphrase", "wrapped_key_recovery"):
            _b64(getattr(self, f), f, 200)
        for f in ("wrapped_key_passphrase_nonce", "wrapped_key_recovery_nonce"):
            _b64(getattr(self, f), f, 64)
        if self.passphrase_kdf.name != "scrypt":
            raise ValueError("The passphrase must be stretched with scrypt.")
        return self


class VaultRewrap(BaseModel):
    """Change the passphrase and/or replace the recovery code. The Vault key itself never changes."""
    model_config = ConfigDict(extra="forbid")
    version: int
    key_id: uuid.UUID
    passphrase_kdf: KdfParams | None = None
    wrapped_key_passphrase: str | None = None
    wrapped_key_passphrase_nonce: str | None = None
    recovery_kdf: KdfParams | None = None
    wrapped_key_recovery: str | None = None
    wrapped_key_recovery_nonce: str | None = None

    @model_validator(mode="after")
    def _groups(self) -> "VaultRewrap":
        p = (self.passphrase_kdf, self.wrapped_key_passphrase, self.wrapped_key_passphrase_nonce)
        r = (self.recovery_kdf, self.wrapped_key_recovery, self.wrapped_key_recovery_nonce)
        for group, label in ((p, "passphrase"), (r, "recovery")):
            if any(x is not None for x in group) and not all(x is not None for x in group):
                raise ValueError(f"Send every {label} field together.")
        if all(x is None for x in p + r):
            raise ValueError("Nothing to change.")
        if self.passphrase_kdf and self.passphrase_kdf.name != "scrypt":
            raise ValueError("The passphrase must be stretched with scrypt.")
        for f in ("wrapped_key_passphrase", "wrapped_key_recovery"):
            _b64(getattr(self, f), f, 200)
        for f in ("wrapped_key_passphrase_nonce", "wrapped_key_recovery_nonce"):
            _b64(getattr(self, f), f, 64)
        return self


class VaultKeyOut(BaseModel):
    configured: bool
    key_id: uuid.UUID | None = None
    algorithm: str | None = None
    passphrase_kdf: dict | None = None
    wrapped_key_passphrase: str | None = None
    wrapped_key_passphrase_nonce: str | None = None
    recovery_kdf: dict | None = None
    wrapped_key_recovery: str | None = None
    wrapped_key_recovery_nonce: str | None = None
    version: int | None = None
    entry_count: int = 0
    updated_at: datetime | None = None


class VaultReset(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirm: Literal["ERASE MY VAULT"]


MoodOverview.model_rebuild()
