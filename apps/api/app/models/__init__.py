"""
ORM mappings for the tables created by supabase/migrations. Postgres schema is
owned by those migrations; `Base.metadata.create_all` is only used for the
SQLite development database and tests.
"""
import uuid
from datetime import date, datetime, time, timezone

from sqlalchemy import (
    JSON, REAL, BigInteger, Boolean, Date, DateTime, ForeignKey, Integer, SmallInteger, String, Text, Time,
    UniqueConstraint, Uuid, func,
)
from sqlalchemy.dialects.postgresql import ARRAY, ENUM, JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.types import TypeDecorator


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


StringList = ARRAY(String).with_variant(JSON(), "sqlite")
IntList = ARRAY(Integer).with_variant(JSON(), "sqlite")
FloatList = ARRAY(REAL).with_variant(JSON(), "sqlite")


class _UuidJsonList(TypeDecorator):
    """SQLite stand-in for uuid[]: a JSON list of strings."""
    impl = JSON
    cache_ok = True

    def process_bind_param(self, value, dialect):
        return None if value is None else [str(v) for v in value]

    def process_result_value(self, value, dialect):
        return None if value is None else [uuid.UUID(v) for v in value]


UuidList = ARRAY(Uuid).with_variant(_UuidJsonList(), "sqlite")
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
    memory_ai_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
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
        pg_enum("none", "razorpay", "google_play", "app_store", "dev", name="billing_provider"), default="none")
    provider_subscription_id: Mapped[str | None] = mapped_column(String(120))
    billing_interval: Mapped[str] = mapped_column(pg_enum("none", "month", "year", name="billing_interval"),
                                                  default="none")
    current_period_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    current_period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_at_period_end: Mapped[bool] = mapped_column(Boolean, default=False)
    grace_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))       # Phase 7
    last_payment_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    store_product_id: Mapped[str | None] = mapped_column(Text)
    simulated: Mapped[bool] = mapped_column(Boolean, default=False)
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
    unlock_notified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # Phase 8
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


class DevicePushToken(Base):
    __tablename__ = "device_push_tokens"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    device_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("user_devices.id", ondelete="CASCADE"), index=True)
    provider: Mapped[str] = mapped_column(String(16))
    token: Mapped[str] = mapped_column(Text, unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# ---------------------------------------------------------------------------
# Phase 4 — Wishes, cards, Flow, delivery (migration 20261209000001_wishes_flow.sql)
# ---------------------------------------------------------------------------
GREETING_OCCASIONS = ("birthday", "anniversary", "wedding", "festival", "graduation", "promotion", "achievement",
                      "farewell", "congratulations", "appreciation", "apology", "get_well", "condolence",
                      "good_morning", "good_night", "custom")
GREETING_TONES = ("heartfelt", "professional", "humorous", "emotional", "poetic", "casual", "formal", "minimal")
GREETING_LENGTHS = ("short", "medium", "long")
GREETING_SOURCES = ("ai", "template", "manual")
GREETING_CHANGES = ("generated", "regenerated", "translated", "grammar", "tone", "manual", "template", "restored")
JOB_KINDS = ("occasion_reminder", "journal_reminder", "custom_reminder", "greeting_reminder", "greeting_delivery")
JOB_STATUSES = ("draft", "approval_required", "scheduled", "queued", "processing", "submitted", "delivered", "failed",
                "cancelled", "expired")
JOB_RECURRENCES = ("none", "daily", "weekly", "monthly", "yearly")
CHANNELS = ("in_app", "push", "email", "whatsapp")
DELIVERY_STATUSES = ("queued", "processing", "submitted", "delivered", "failed", "cancelled", "expired")
SmallIntList = ARRAY(SmallInteger).with_variant(JSON(), "sqlite")


class Greeting(Base):
    __tablename__ = "greetings"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    contact_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("contacts.id", ondelete="SET NULL"))
    occasion_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("occasions.id", ondelete="SET NULL"))
    occasion: Mapped[str] = mapped_column(pg_enum(*GREETING_OCCASIONS, name="greeting_occasion"), default="birthday")
    custom_occasion: Mapped[str | None] = mapped_column(Text)
    language: Mapped[str] = mapped_column(Text, default="en")
    tone: Mapped[str] = mapped_column(pg_enum(*GREETING_TONES, name="greeting_tone"), default="heartfelt")
    length: Mapped[str] = mapped_column(pg_enum(*GREETING_LENGTHS, name="greeting_length"), default="medium")
    options: Mapped[dict] = mapped_column(JsonDoc, default=dict)
    recipient_name: Mapped[str | None] = mapped_column(Text)
    body: Mapped[str] = mapped_column(Text, default="")
    source: Mapped[str] = mapped_column(pg_enum(*GREETING_SOURCES, name="greeting_source"), default="manual")
    is_favourite: Mapped[bool] = mapped_column(Boolean, default=False)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class GreetingVersion(Base):
    __tablename__ = "greeting_versions"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    greeting_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("greetings.id", ondelete="CASCADE"), index=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"))
    body: Mapped[str] = mapped_column(Text)
    change: Mapped[str] = mapped_column(pg_enum(*GREETING_CHANGES, name="greeting_change"))
    language: Mapped[str] = mapped_column(Text)
    tone: Mapped[str | None] = mapped_column(pg_enum(*GREETING_TONES, name="greeting_tone"))
    provider: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Template(Base):
    __tablename__ = "templates"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    occasion: Mapped[str | None] = mapped_column(pg_enum(*GREETING_OCCASIONS, name="greeting_occasion"))
    language: Mapped[str | None] = mapped_column(Text)
    tone: Mapped[str | None] = mapped_column(pg_enum(*GREETING_TONES, name="greeting_tone"))
    body: Mapped[str | None] = mapped_column(Text)
    card_doc: Mapped[dict | None] = mapped_column(JsonDoc)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Card(Base):
    __tablename__ = "cards"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    greeting_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("greetings.id", ondelete="SET NULL"))
    title: Mapped[str] = mapped_column(Text, default="Untitled card")
    doc: Mapped[dict] = mapped_column(JsonDoc)
    template_ref: Mapped[str | None] = mapped_column(Text)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class MediaAsset(Base):
    __tablename__ = "media_assets"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(Text, default="card_image")
    mime_type: Mapped[str] = mapped_column(Text)
    size_bytes: Mapped[int] = mapped_column(BigInteger)
    storage_path: Mapped[str] = mapped_column(Text)
    width: Mapped[int | None] = mapped_column(Integer)
    height: Mapped[int | None] = mapped_column(Integer)
    duration_ms: Mapped[int | None] = mapped_column(Integer)  # audio (Phase 6)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ScheduledJob(Base):
    __tablename__ = "scheduled_jobs"
    __table_args__ = (UniqueConstraint("owner_id", "dedupe_key"),)
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(pg_enum(*JOB_KINDS, name="job_kind"))
    status: Mapped[str] = mapped_column(pg_enum(*JOB_STATUSES, name="job_status"), default="scheduled")
    title: Mapped[str] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(Text)
    channel: Mapped[str] = mapped_column(pg_enum(*CHANNELS, name="delivery_channel"), default="in_app")
    greeting_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("greetings.id", ondelete="SET NULL"))
    card_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("cards.id", ondelete="SET NULL"))
    contact_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("contacts.id", ondelete="SET NULL"))
    occasion_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("occasions.id", ondelete="CASCADE"))
    recipient_address: Mapped[str | None] = mapped_column(Text)
    timezone: Mapped[str] = mapped_column(Text)
    local_time: Mapped[time] = mapped_column(Time, default=time(9, 0))
    start_date: Mapped[date] = mapped_column(Date)
    end_date: Mapped[date | None] = mapped_column(Date)
    recurrence: Mapped[str] = mapped_column(pg_enum(*JOB_RECURRENCES, name="job_recurrence"), default="none")
    weekdays: Mapped[list[int]] = mapped_column(SmallIntList, default=list)
    feb29_policy: Mapped[str] = mapped_column(pg_enum("feb28", "mar1", name="feb29_policy"), default="feb28")
    offsets_days: Mapped[list[int]] = mapped_column(IntList, default=list)
    next_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)
    next_occurrence_date: Mapped[date | None] = mapped_column(Date)
    requires_approval: Mapped[bool] = mapped_column(Boolean, default=False)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    dedupe_key: Mapped[str | None] = mapped_column(Text)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    locked_by: Mapped[str | None] = mapped_column(Text)
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_error: Mapped[str | None] = mapped_column(Text)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Delivery(Base):
    __tablename__ = "deliveries"
    __table_args__ = (UniqueConstraint("job_id", "occurrence_at"),)
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    job_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("scheduled_jobs.id", ondelete="CASCADE"), index=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    occurrence_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    occurrence_date: Mapped[date | None] = mapped_column(Date)
    channel: Mapped[str] = mapped_column(pg_enum(*CHANNELS, name="delivery_channel"))
    status: Mapped[str] = mapped_column(pg_enum(*DELIVERY_STATUSES, name="delivery_status"), default="queued")
    simulated: Mapped[bool] = mapped_column(Boolean, default=False)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    next_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    provider: Mapped[str | None] = mapped_column(Text)
    provider_message_id: Mapped[str | None] = mapped_column(Text)
    error_code: Mapped[str | None] = mapped_column(Text)
    error_message: Mapped[str | None] = mapped_column(Text)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class DeliveryAttempt(Base):
    __tablename__ = "delivery_attempts"
    __table_args__ = (UniqueConstraint("delivery_id", "attempt_no"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    delivery_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("deliveries.id", ondelete="CASCADE"), index=True)
    attempt_no: Mapped[int] = mapped_column(Integer)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    outcome: Mapped[str | None] = mapped_column(Text)
    provider: Mapped[str | None] = mapped_column(Text)
    error_code: Mapped[str | None] = mapped_column(Text)
    error_message: Mapped[str | None] = mapped_column(Text)


class Notification(Base):
    __tablename__ = "notifications"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    body: Mapped[str] = mapped_column(Text, default="")
    link: Mapped[str | None] = mapped_column(Text)
    job_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("scheduled_jobs.id", ondelete="SET NULL"))
    delivery_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("deliveries.id", ondelete="SET NULL"))
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class RecipientConsent(Base):
    __tablename__ = "recipient_consents"
    __table_args__ = (UniqueConstraint("owner_id", "channel", "address"),)
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    contact_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("contacts.id", ondelete="CASCADE"))
    channel: Mapped[str] = mapped_column(pg_enum(*CHANNELS, name="delivery_channel"))
    address: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="pending")
    token_hash: Mapped[str] = mapped_column(Text, unique=True)
    requested_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = mapped_column(Integer, default=1)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ChannelOptOut(Base):
    __tablename__ = "channel_opt_outs"
    channel: Mapped[str] = mapped_column(pg_enum(*CHANNELS, name="delivery_channel"), primary_key=True)
    address_hash: Mapped[str] = mapped_column(Text, primary_key=True)
    source: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class WebhookEvent(Base):
    __tablename__ = "webhook_events"
    __table_args__ = (UniqueConstraint("provider", "event_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    provider: Mapped[str] = mapped_column(Text)
    event_id: Mapped[str] = mapped_column(Text)
    event_type: Mapped[str] = mapped_column(Text)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class FeatureFlag(Base):
    __tablename__ = "feature_flags"
    key: Mapped[str] = mapped_column(Text, primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    description: Mapped[str] = mapped_column(Text, default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# ---------------------------------------------------------------------------
# SQLite (development/tests) stores timestamps without an offset and returns naive datetimes. Postgres
# returns aware ones. Normalise on load so every API response carries UTC ("Z") on both — otherwise a
# browser would read a naive timestamp as local time.
# ---------------------------------------------------------------------------
from sqlalchemy import event as _event  # noqa: E402
from sqlalchemy.orm.attributes import set_committed_value as _set_committed  # noqa: E402


def _utc_on_load(target, *_args) -> None:
    for attr in target.__mapper__.column_attrs:
        col_type = attr.columns[0].type
        if isinstance(col_type, DateTime) and col_type.timezone:
            value = target.__dict__.get(attr.key)
            if isinstance(value, datetime) and value.tzinfo is None:
                _set_committed(target, attr.key, value.replace(tzinfo=timezone.utc))


_event.listen(Base, "load", _utc_on_load, propagate=True)
_event.listen(Base, "refresh", _utc_on_load, propagate=True)


# ---------------------------------------------------------------------------
# Phase 5: Memories, Muse, Journal AI (migration 20261210000001_intelligence.sql)
# ---------------------------------------------------------------------------
MEMORY_CATEGORIES = ("shared_experience", "conversation", "favourite_activity", "achievement", "celebration",
                     "preference", "gift", "milestone", "fact", "other")


class Memory(Base):
    __tablename__ = "memories"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    contact_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("contacts.id", ondelete="CASCADE"))
    category: Mapped[str] = mapped_column(Text, default="other")
    title: Mapped[str] = mapped_column(Text)
    body: Mapped[str] = mapped_column(Text, default="")
    happened_on: Mapped[date | None] = mapped_column(Date)
    origin: Mapped[str] = mapped_column(Text, default="manual")
    ai_allowed: Mapped[bool] = mapped_column(Boolean, default=True)
    is_pinned: Mapped[bool] = mapped_column(Boolean, default=False)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MemorySource(Base):
    __tablename__ = "memory_sources"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    memory_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("memories.id", ondelete="CASCADE"), index=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"))
    source_type: Mapped[str] = mapped_column(Text)
    source_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    consented_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    source_deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MemoryEmbedding(Base):
    __tablename__ = "memory_embeddings"
    memory_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("memories.id", ondelete="CASCADE"), primary_key=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    model: Mapped[str] = mapped_column(Text)
    content_hash: Mapped[str] = mapped_column(Text)
    embedding: Mapped[list[float]] = mapped_column(FloatList)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class JournalEntryEmbedding(Base):
    __tablename__ = "journal_entry_embeddings"
    entry_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("journal_entries.id", ondelete="CASCADE"), primary_key=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    model: Mapped[str] = mapped_column(Text)
    content_hash: Mapped[str] = mapped_column(Text)
    embedding: Mapped[list[float]] = mapped_column(FloatList)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class WritingProfile(Base):
    __tablename__ = "writing_profiles"
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    examples: Mapped[list] = mapped_column(JsonDoc, default=list)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AIConversation(Base):
    __tablename__ = "ai_conversations"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(Text, default="New conversation")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AIMessage(Base):
    __tablename__ = "ai_messages"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("ai_conversations.id", ondelete="CASCADE"), index=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"))
    role: Mapped[str] = mapped_column(Text)
    content: Mapped[str] = mapped_column(Text, default="")
    tool_name: Mapped[str | None] = mapped_column(Text)
    tool_payload: Mapped[dict | None] = mapped_column(JsonDoc)
    provider: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AIAction(Base):
    __tablename__ = "ai_actions"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    conversation_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("ai_conversations.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(Text)
    summary: Mapped[str] = mapped_column(Text)
    payload: Mapped[dict] = mapped_column(JsonDoc)
    status: Mapped[str] = mapped_column(Text, default="proposed")
    result: Mapped[dict | None] = mapped_column(JsonDoc)
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class JournalReflection(Base):
    __tablename__ = "journal_reflections"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    period_start: Mapped[date | None] = mapped_column(Date)
    period_end: Mapped[date | None] = mapped_column(Date)
    entry_ids: Mapped[list[uuid.UUID]] = mapped_column(UuidList, default=list)
    recorded: Mapped[list] = mapped_column(JsonDoc, default=list)
    reflection: Mapped[str] = mapped_column(Text, default="")
    provider: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# ---------------------------------------------------------------------------
# Phase 6: Moments, voice greetings, digital gifts (migration 20261217000001_celebrations.sql)
# ---------------------------------------------------------------------------
MEDIA_KINDS = ("card_image", "celebration_image", "audio")
SURPRISE_THEMES = ("rose", "midnight", "pearl", "gold")
SURPRISE_EVENT_KINDS = ("view", "candles", "gift_opened", "quiz_completed", "hunt_completed", "finale")
GIFT_KINDS = ("flowers", "gift_box", "greeting_gift")
PRICE_BANDS = ("under_500", "500_2000", "2000_5000", "over_5000")



class SurprisePage(Base):
    __tablename__ = "surprise_pages"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    contact_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("contacts.id", ondelete="SET NULL"))
    title: Mapped[str] = mapped_column(Text)
    template_key: Mapped[str] = mapped_column(Text)
    theme: Mapped[str] = mapped_column(Text, default="rose")
    doc: Mapped[dict] = mapped_column(JsonDoc)
    published_doc: Mapped[dict | None] = mapped_column(JsonDoc)
    status: Mapped[str] = mapped_column(Text, default="draft")
    public_slug: Mapped[str | None] = mapped_column(Text, unique=True)
    password_hash: Mapped[str | None] = mapped_column(Text)
    password_version: Mapped[int] = mapped_column(Integer, default=0)
    unlock_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    share_title: Mapped[str | None] = mapped_column(Text)
    share_description: Mapped[str | None] = mapped_column(Text)
    analytics_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    quota_counted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    taken_down_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # Phase 9
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SurpriseContribution(Base):
    __tablename__ = "surprise_contributions"
    asset_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("media_assets.id", ondelete="SET NULL"))
    invite_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("collaboration_invites.id", ondelete="SET NULL"))
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    page_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("surprise_pages.id", ondelete="CASCADE"), index=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"))
    component_id: Mapped[str] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(Text)
    name: Mapped[str] = mapped_column(Text)
    message: Mapped[str] = mapped_column(Text, default="")
    rsvp_response: Mapped[str | None] = mapped_column(Text)
    guests: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class SurpriseEvent(Base):
    __tablename__ = "surprise_events"
    page_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("surprise_pages.id", ondelete="CASCADE"),
                                               primary_key=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"))
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    kind: Mapped[str] = mapped_column(Text, primary_key=True)
    count: Mapped[int] = mapped_column(Integer, default=0)


class RateLimitBucket(Base):
    __tablename__ = "rate_limit_buckets"
    key: Mapped[str] = mapped_column(Text, primary_key=True)
    window_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    count: Mapped[int] = mapped_column(Integer, default=0)


class VoiceGreeting(Base):
    __tablename__ = "voice_greetings"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    contact_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("contacts.id", ondelete="SET NULL"))
    greeting_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("greetings.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(Text, default="voice")
    source: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    text: Mapped[str | None] = mapped_column(Text)
    language: Mapped[str | None] = mapped_column(Text)
    voice: Mapped[str | None] = mapped_column(Text)
    speaking_rate: Mapped[float | None] = mapped_column(REAL)
    asset_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("media_assets.id", ondelete="SET NULL"))
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    provider: Mapped[str | None] = mapped_column(Text)
    rights_confirmed: Mapped[bool] = mapped_column(Boolean, default=False)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class DigitalGift(Base):
    __tablename__ = "digital_gifts"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    contact_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("contacts.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(Text)
    style: Mapped[str] = mapped_column(Text)
    recipient_name: Mapped[str] = mapped_column(Text)
    sender_name: Mapped[str] = mapped_column(Text)
    message: Mapped[str] = mapped_column(Text, default="")
    photo_asset_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("media_assets.id", ondelete="SET NULL"))
    voice_greeting_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("voice_greetings.id", ondelete="SET NULL"))
    public_slug: Mapped[str | None] = mapped_column(Text, unique=True)
    reveal_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    shared_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    taken_down_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # Phase 9
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class GiftIdea(Base):
    __tablename__ = "gift_ideas"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    contact_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("contacts.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(Text)
    note: Mapped[str] = mapped_column(Text, default="")
    url: Mapped[str | None] = mapped_column(Text)
    price_band: Mapped[str | None] = mapped_column(Text)
    occasion: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="idea")
    given_on: Mapped[date | None] = mapped_column(Date)
    source: Mapped[str] = mapped_column(Text, default="manual")
    digital_gift_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("digital_gifts.id", ondelete="SET NULL"))
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)



# ---------------------------------------------------------------------------
# Phase 7: Billing (migration 20261217000002_billing.sql)
# ---------------------------------------------------------------------------
class EntitlementGrant(Base):
    """Per-account overrides of plan limits/features (the foundation `entitlements` table): support grants,
    goodwill extensions. Expired grants are ignored."""
    __tablename__ = "entitlements"
    __table_args__ = (UniqueConstraint("user_id", "key"),)
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    key: Mapped[str] = mapped_column(Text)
    int_value: Mapped[int | None] = mapped_column(Integer)
    bool_value: Mapped[bool | None] = mapped_column(Boolean)
    source: Mapped[str] = mapped_column(Text, default="admin_grant")
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class BillingCheckout(Base):
    __tablename__ = "billing_checkouts"
    __table_args__ = (UniqueConstraint("provider", "provider_ref"),)
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    provider: Mapped[str] = mapped_column(Text)
    provider_ref: Mapped[str] = mapped_column(Text)
    plan_code: Mapped[str] = mapped_column(Text, ForeignKey("subscription_plans.code"))
    billing_interval: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="created")
    simulated: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Payment(Base):
    __tablename__ = "payments"
    __table_args__ = (UniqueConstraint("provider", "provider_payment_id"),)
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    subscription_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("subscriptions.id", ondelete="SET NULL"))
    provider: Mapped[str] = mapped_column(Text)
    provider_payment_id: Mapped[str] = mapped_column(Text)
    amount_paise: Mapped[int] = mapped_column(Integer)
    currency: Mapped[str] = mapped_column(Text, default="INR")
    status: Mapped[str] = mapped_column(Text)
    description: Mapped[str] = mapped_column(Text, default="")
    method: Mapped[str | None] = mapped_column(Text)
    failure_reason: Mapped[str | None] = mapped_column(Text)
    receipt_number: Mapped[str | None] = mapped_column(Text, unique=True)
    period_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    simulated: Mapped[bool] = mapped_column(Boolean, default=False)
    paid_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)



# ---------------------------------------------------------------------------
# Phase 8: Advanced experiences (migration 20261220000001_advanced.sql)
# ---------------------------------------------------------------------------
class TimeCapsule(Base):
    __tablename__ = "time_capsules"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(Text)
    audience: Mapped[str] = mapped_column(Text, default="private")
    contact_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("contacts.id", ondelete="SET NULL"))
    recipient_name: Mapped[str | None] = mapped_column(Text)
    sender_name: Mapped[str | None] = mapped_column(Text)
    theme: Mapped[str] = mapped_column(Text, default="pearl")
    unlock_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    timezone: Mapped[str] = mapped_column(Text, default="Asia/Kolkata")
    status: Mapped[str] = mapped_column(Text, default="draft")
    sealed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    public_slug: Mapped[str | None] = mapped_column(Text, unique=True)
    owner_notified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    taken_down_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # Phase 9
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class TimeCapsuleItem(Base):
    __tablename__ = "time_capsule_items"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    capsule_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("time_capsules.id", ondelete="CASCADE"), index=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text, default="")
    body: Mapped[str] = mapped_column(Text, default="")
    asset_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("media_assets.id", ondelete="SET NULL"))
    position: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CollaborationInvite(Base):
    __tablename__ = "collaboration_invites"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    page_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("surprise_pages.id", ondelete="CASCADE"), index=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"))
    token_hash: Mapped[str] = mapped_column(Text, unique=True)
    label: Mapped[str] = mapped_column(Text, default="")
    max_uses: Mapped[int] = mapped_column(Integer, default=50)
    uses: Mapped[int] = mapped_column(Integer, default=0)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class RelationshipRitual(Base):
    __tablename__ = "relationship_rituals"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    contact_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("contacts.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    note: Mapped[str] = mapped_column(Text, default="")
    job_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("scheduled_jobs.id", ondelete="SET NULL"))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    last_done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class RitualLog(Base):
    __tablename__ = "ritual_logs"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    ritual_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("relationship_rituals.id", ondelete="CASCADE"), index=True)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"))
    done_on: Mapped[date] = mapped_column(Date)
    note: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class LifeReplay(Base):
    __tablename__ = "life_replays"
    __table_args__ = (UniqueConstraint("owner_id", "year"),)
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    year: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(Text)
    intro: Mapped[str] = mapped_column(Text, default="")
    entry_ids: Mapped[list[uuid.UUID]] = mapped_column(UuidList, default=list)
    memory_ids: Mapped[list[uuid.UUID]] = mapped_column(UuidList, default=list)
    narrative: Mapped[str] = mapped_column(Text, default="")
    narrative_provider: Mapped[str | None] = mapped_column(Text)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MemoryBook(Base):
    __tablename__ = "memory_books"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(Text)
    subtitle: Mapped[str] = mapped_column(Text, default="")
    cover: Mapped[str] = mapped_column(Text, default="classic")
    theme: Mapped[str] = mapped_column(Text, default="rose")
    layout: Mapped[str] = mapped_column(Text, default="single")
    include_photos: Mapped[bool] = mapped_column(Boolean, default=True)
    chapters: Mapped[list] = mapped_column(JsonDoc, default=list)
    source: Mapped[str] = mapped_column(Text, default="manual")
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MediaRenderJob(Base):
    __tablename__ = "media_render_jobs"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(Text, default="slideshow")
    title: Mapped[str] = mapped_column(Text, default="")
    input: Mapped[dict] = mapped_column(JsonDoc)
    status: Mapped[str] = mapped_column(Text, default="queued")
    output_asset_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("media_assets.id", ondelete="SET NULL"))
    error: Mapped[str | None] = mapped_column(Text)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)



# ---------------------------------------------------------------------------
# Phase 9: Operations (migration 20261221000001_operations.sql)
# ---------------------------------------------------------------------------
class StaffRole(Base):
    __tablename__ = "staff_roles"
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    role: Mapped[str] = mapped_column(Text)
    granted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    granted_by: Mapped[str] = mapped_column(Text, default="cli")


class AbuseReport(Base):
    __tablename__ = "abuse_reports"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    target_type: Mapped[str] = mapped_column(Text)
    target_id: Mapped[uuid.UUID] = mapped_column(Uuid)
    owner_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="SET NULL"))
    reason: Mapped[str] = mapped_column(Text)
    details: Mapped[str] = mapped_column(Text, default="")
    contact: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="open")
    resolution_note: Mapped[str | None] = mapped_column(Text)
    resolved_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("profiles.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class WorkerHeartbeat(Base):
    __tablename__ = "worker_heartbeats"
    worker: Mapped[str] = mapped_column(Text, primary_key=True)
    version: Mapped[str] = mapped_column(Text)
    last_beat_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_job: Mapped[str | None] = mapped_column(Text)
    last_error_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
