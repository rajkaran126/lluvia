"""
ORM mappings for the tables created by supabase/migrations. Postgres schema is
owned by those migrations; `Base.metadata.create_all` is only used for the
SQLite development database and tests.
"""
import uuid
from datetime import date, datetime, timezone

from sqlalchemy import (
    JSON, BigInteger, Boolean, Date, DateTime, ForeignKey, Integer, SmallInteger, String, Text, UniqueConstraint,
    Uuid, func,
)
from sqlalchemy.dialects.postgresql import ARRAY, ENUM, JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


StringList = ARRAY(String).with_variant(JSON(), "sqlite")
IntList = ARRAY(Integer).with_variant(JSON(), "sqlite")
JsonDoc = JSON().with_variant(JSONB(), "postgresql")


def pg_enum(*values: str, name: str) -> ENUM:
    # Types are created by the SQL migration; never let SQLAlchemy create them.
    # On SQLite this renders as VARCHAR.
    return ENUM(*values, name=name, create_type=False, validate_strings=True)


class Base(DeclarativeBase):
    pass


class Profile(Base):
    __tablename__ = "profiles"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    display_name: Mapped[str] = mapped_column(String(60), default="")
    preferred_language: Mapped[str] = mapped_column(String(8), default="en")
    timezone: Mapped[str] = mapped_column(String(64), default="Asia/Kolkata")
    avatar_url: Mapped[str | None] = mapped_column(Text)
    country_code: Mapped[str | None] = mapped_column(String(2))
    onboarding_completed: Mapped[bool] = mapped_column(Boolean, default=False)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())


DEFAULT_NOTIFICATIONS = {
    "occasion_reminders": True,
    "journal_reminders": False,
    "delivery_updates": True,
    "hide_sensitive_previews": True,
}


class UserPreferences(Base):
    __tablename__ = "user_preferences"
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    notifications: Mapped[dict] = mapped_column(JsonDoc, default=lambda: dict(DEFAULT_NOTIFICATIONS))
    hide_journal_previews: Mapped[bool] = mapped_column(Boolean, default=True)
    reduce_motion: Mapped[bool] = mapped_column(Boolean, default=False)
    journal_ai_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    on_this_day_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    on_this_day_excluded_dates: Mapped[list[str]] = mapped_column(StringList, default=list)
    vault_auto_lock_minutes: Mapped[int] = mapped_column(Integer, default=5)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class UserDevice(Base):
    __tablename__ = "user_devices"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    platform: Mapped[str] = mapped_column(pg_enum("web", "pwa", "android", "ios", name="client_platform"))
    device_name: Mapped[str] = mapped_column(String(120))
    app_version: Mapped[str] = mapped_column(String(40), default="")
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Contact(Base):
    __tablename__ = "contacts"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    workspace_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    first_name: Mapped[str] = mapped_column(String(120), default="")
    last_name: Mapped[str] = mapped_column(String(120), default="")
    display_name: Mapped[str] = mapped_column(String(120))
    nickname: Mapped[str | None] = mapped_column(String(120))
    relationship_type: Mapped[str] = mapped_column(
        pg_enum("family", "friend", "partner", "colleague", "mentor", "classmate", "professional", "custom",
                name="relationship_type"),
        default="friend",
    )
    relationship_label: Mapped[str | None] = mapped_column(String(60))
    phones: Mapped[list[str]] = mapped_column(StringList, default=list)
    emails: Mapped[list[str]] = mapped_column(StringList, default=list)
    organisation: Mapped[str | None] = mapped_column(String(120))
    job_title: Mapped[str | None] = mapped_column(String(120))
    photo_path: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)
    is_favourite: Mapped[bool] = mapped_column(Boolean, default=False)
    ai_context_allowed: Mapped[bool] = mapped_column(Boolean, default=True)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    merged_into_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("contacts.id", ondelete="SET NULL"))
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


PREFERENCE_FIELDS = (
    "languages", "channels", "interests", "hobbies", "favourite_colours", "favourite_foods", "gift_preferences",
)


class ContactPreferences(Base):
    __tablename__ = "contact_preferences"
    contact_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("contacts.id", ondelete="CASCADE"), primary_key=True)
    languages: Mapped[list[str]] = mapped_column(StringList, default=list)
    channels: Mapped[list[str]] = mapped_column(StringList, default=list)
    interests: Mapped[list[str]] = mapped_column(StringList, default=list)
    hobbies: Mapped[list[str]] = mapped_column(StringList, default=list)
    favourite_colours: Mapped[list[str]] = mapped_column(StringList, default=list)
    favourite_foods: Mapped[list[str]] = mapped_column(StringList, default=list)
    gift_preferences: Mapped[list[str]] = mapped_column(StringList, default=list)
    ai_allowed_fields: Mapped[list[str]] = mapped_column(StringList, default=list)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ContactGroup(Base):
    __tablename__ = "contact_groups"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(60))
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    __table_args__ = (UniqueConstraint("owner_id", "name"),)


class ContactGroupMember(Base):
    __tablename__ = "contact_group_members"
    group_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("contact_groups.id", ondelete="CASCADE"), primary_key=True)
    contact_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("contacts.id", ondelete="CASCADE"), primary_key=True)


CONTACT_SOURCES = ("manual", "android_contacts", "ios_contacts", "browser_contact_picker", "google_contacts",
                   "csv", "vcard")


class ContactImportBatch(Base):
    __tablename__ = "contact_import_batches"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    source: Mapped[str] = mapped_column(pg_enum(*CONTACT_SOURCES, name="contact_source"))
    status: Mapped[str] = mapped_column(
        pg_enum("previewing", "confirmed", "completed", "failed", "cancelled", name="import_status"),
        default="previewing")
    selected_count: Mapped[int] = mapped_column(Integer, default=0)
    imported_count: Mapped[int] = mapped_column(Integer, default=0)
    duplicate_count: Mapped[int] = mapped_column(Integer, default=0)
    skipped_count: Mapped[int] = mapped_column(Integer, default=0)
    idempotency_key: Mapped[str] = mapped_column(String(128))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (UniqueConstraint("owner_id", "idempotency_key"),)


class ContactImportItem(Base):
    __tablename__ = "contact_import_items"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    batch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("contact_import_batches.id", ondelete="CASCADE"), index=True)
    payload: Mapped[dict] = mapped_column(JsonDoc)
    resolution: Mapped[str] = mapped_column(String(10), default="pending")
    matched_contact_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("contacts.id", ondelete="SET NULL"))
    created_contact_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("contacts.id", ondelete="SET NULL"))


class ContactSourceLink(Base):
    __tablename__ = "contact_source_links"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    contact_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("contacts.id", ondelete="CASCADE"), index=True)
    source: Mapped[str] = mapped_column(pg_enum(*CONTACT_SOURCES, name="contact_source"))
    external_id: Mapped[str | None] = mapped_column(Text)
    import_batch_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("contact_import_batches.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ContactDuplicateDismissal(Base):
    __tablename__ = "contact_duplicate_dismissals"
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    contact_a: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("contacts.id", ondelete="CASCADE"), primary_key=True)
    contact_b: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("contacts.id", ondelete="CASCADE"), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class IdempotencyKey(Base):
    __tablename__ = "idempotency_keys"
    owner_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    key: Mapped[str] = mapped_column(String(128), primary_key=True)
    endpoint: Mapped[str] = mapped_column(String(80))
    response_status: Mapped[int] = mapped_column(Integer)
    response_body: Mapped[dict] = mapped_column(JsonDoc)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class RecurrenceRule(Base):
    __tablename__ = "recurrence_rules"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    freq: Mapped[str] = mapped_column(pg_enum("none", "yearly", "monthly", "weekly", name="recurrence_freq"),
                                      default="yearly")
    interval_count: Mapped[int] = mapped_column(Integer, default=1)
    rrule: Mapped[str | None] = mapped_column(Text)
    feb29_policy: Mapped[str] = mapped_column(pg_enum("feb28", "mar1", name="feb29_policy"), default="feb28")


class Occasion(Base):
    __tablename__ = "occasions"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    contact_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("contacts.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(pg_enum("birthday", "anniversary", "custom", name="occasion_kind"))
    title: Mapped[str] = mapped_column(String(120))
    occasion_date: Mapped[date] = mapped_column(Date)
    year_known: Mapped[bool] = mapped_column(Boolean, default=True)
    recurrence_rule_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("recurrence_rules.id", ondelete="SET NULL"))
    timezone: Mapped[str] = mapped_column(String(64), default="Asia/Kolkata")
    reminder_offsets_days: Mapped[list[int]] = mapped_column(IntList, default=lambda: [7, 1, 0])
    recurrence: Mapped[str] = mapped_column(
        pg_enum("none", "yearly", "monthly", "weekly", name="recurrence_freq"), default="yearly")
    feb29_policy: Mapped[str] = mapped_column(pg_enum("feb28", "mar1", name="feb29_policy"), default="feb28")
    notes: Mapped[str | None] = mapped_column(Text)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class SubscriptionPlan(Base):
    __tablename__ = "subscription_plans"
    code: Mapped[str] = mapped_column(pg_enum("free", "plus", name="plan_code"), primary_key=True)
    name: Mapped[str] = mapped_column(String(60))
    monthly_price_paise: Mapped[int] = mapped_column(Integer)
    annual_price_paise: Mapped[int | None] = mapped_column(Integer)
    limits: Mapped[dict] = mapped_column(JsonDoc)
    features: Mapped[dict] = mapped_column(JsonDoc)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class Subscription(Base):
    __tablename__ = "subscriptions"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    plan_code: Mapped[str] = mapped_column(pg_enum("free", "plus", name="plan_code"),
                                           ForeignKey("subscription_plans.code"))
    status: Mapped[str] = mapped_column(
        pg_enum("active", "trialing", "past_due", "grace", "cancelled", "expired", name="subscription_status"),
        default="active",
    )
    provider: Mapped[str] = mapped_column(
        pg_enum("none", "razorpay", "google_play", "app_store", name="billing_provider"), default="none")
    provider_subscription_id: Mapped[str | None] = mapped_column(String(120))
    billing_interval: Mapped[str] = mapped_column(pg_enum("none", "month", "year", name="billing_interval"),
                                                  default="none")
    current_period_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    current_period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_at_period_end: Mapped[bool] = mapped_column(Boolean, default=False)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CreditLedger(Base):
    __tablename__ = "credit_ledger"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    meter: Mapped[str] = mapped_column(String(40))
    delta: Mapped[int] = mapped_column(Integer)
    period_start: Mapped[date] = mapped_column(Date)
    reason: Mapped[str] = mapped_column(String(120))
    idempotency_key: Mapped[str] = mapped_column(String(120))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AuditLog(Base):
    __tablename__ = "audit_logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    actor_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    action: Mapped[str] = mapped_column(String(80))
    target_type: Mapped[str | None] = mapped_column(String(40))
    target_id: Mapped[str | None] = mapped_column(String(80))
    metadata_: Mapped[dict] = mapped_column("metadata", JsonDoc, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# ---------------------------------------------------------------------------
# Phase 3 — LLUVIA Journal (migration 20261208000001_journal.sql)
# ---------------------------------------------------------------------------
ENTRY_TYPES = ("daily", "personal", "gratitude", "dream", "travel", "relationship", "achievement", "reflection",
               "goals", "private_letter", "unsent_letter", "future_letter", "photo", "voice")
MOOD_KINDS = ("happy", "excited", "calm", "grateful", "neutral", "tired", "stressed", "sad", "frustrated", "custom")
ATTACHMENT_KINDS = ("photo", "audio", "video", "document")


class Journal(Base):
    __tablename__ = "journals"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(60))
    colour: Mapped[str | None] = mapped_column(Text)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class JournalCategory(Base):
    __tablename__ = "journal_categories"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(40))
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class JournalEntry(Base):
    __tablename__ = "journal_entries"
    # Generated on the device (offline-first); no server default.
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    journal_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("journals.id", ondelete="SET NULL"))
    category_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("journal_categories.id", ondelete="SET NULL"))
    entry_type: Mapped[str] = mapped_column(pg_enum(*ENTRY_TYPES, name="journal_entry_type"), default="daily")
    title: Mapped[str | None] = mapped_column(Text)
    body: Mapped[dict | None] = mapped_column(JsonDoc)
    body_text: Mapped[str | None] = mapped_column(Text)
    word_count: Mapped[int] = mapped_column(Integer, default=0)
    entry_date: Mapped[date] = mapped_column(Date)
    timezone: Mapped[str] = mapped_column(Text, default="Asia/Kolkata")
    tags: Mapped[list[str]] = mapped_column(StringList, default=list)
    is_favourite: Mapped[bool] = mapped_column(Boolean, default=False)
    is_pinned: Mapped[bool] = mapped_column(Boolean, default=False)
    letter_recipient_contact_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("contacts.id", ondelete="SET NULL"))
    letter_recipient_label: Mapped[str | None] = mapped_column(Text)
    unlock_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    exclude_from_resurfacing: Mapped[bool] = mapped_column(Boolean, default=False)
    ai_allowed: Mapped[bool] = mapped_column(Boolean, default=False)
    is_vault: Mapped[bool] = mapped_column(Boolean, default=False)
    vault_ciphertext: Mapped[str | None] = mapped_column(Text)
    vault_nonce: Mapped[str | None] = mapped_column(Text)
    vault_key_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class JournalAttachment(Base):
    __tablename__ = "journal_attachments"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    entry_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("journal_entries.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(pg_enum(*ATTACHMENT_KINDS, name="attachment_kind"))
    mime_type: Mapped[str] = mapped_column(Text)
    size_bytes: Mapped[int] = mapped_column(BigInteger)
    storage_path: Mapped[str] = mapped_column(Text)
    thumbnail_path: Mapped[str | None] = mapped_column(Text)
    thumbnail_size_bytes: Mapped[int] = mapped_column(BigInteger, default=0)
    width: Mapped[int | None] = mapped_column(Integer)
    height: Mapped[int | None] = mapped_column(Integer)
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    is_encrypted: Mapped[bool] = mapped_column(Boolean, default=False)
    encryption_nonce: Mapped[str | None] = mapped_column(Text)
    transcript: Mapped[str | None] = mapped_column(Text)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class MoodRecord(Base):
    __tablename__ = "mood_records"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    mood: Mapped[str] = mapped_column(pg_enum(*MOOD_KINDS, name="mood_kind"))
    custom_label: Mapped[str | None] = mapped_column(Text)
    intensity: Mapped[int | None] = mapped_column(SmallInteger)
    note: Mapped[str | None] = mapped_column(Text)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    local_date: Mapped[date] = mapped_column(Date)
    entry_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("journal_entries.id", ondelete="SET NULL"))
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class VaultKey(Base):
    __tablename__ = "vault_keys"
    owner_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    key_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    algorithm: Mapped[str] = mapped_column(Text, default="xchacha20poly1305")
    passphrase_kdf: Mapped[dict] = mapped_column(JsonDoc)
    wrapped_key_passphrase: Mapped[str] = mapped_column(Text)
    wrapped_key_passphrase_nonce: Mapped[str] = mapped_column(Text)
    recovery_kdf: Mapped[dict] = mapped_column(JsonDoc)
    wrapped_key_recovery: Mapped[str] = mapped_column(Text)
    wrapped_key_recovery_nonce: Mapped[str] = mapped_column(Text)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
