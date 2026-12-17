"""Request/response schemas for /api/v1. Mirrored in packages/contracts."""
import uuid
from datetime import date, datetime
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, field_validator

SUPPORTED_LANGUAGES = {"en", "hi", "kn", "ta", "te", "ml", "mr", "bn", "gu", "pa", "es"}


def _validate_timezone(value: str) -> str:
    try:
        ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError):
        raise ValueError("Unknown timezone. Use an IANA name such as Asia/Kolkata.")
    return value


class ProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    display_name: str
    preferred_language: str
    timezone: str
    avatar_url: str | None
    onboarding_completed: bool
    created_at: datetime


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    display_name: str | None = Field(default=None, min_length=1, max_length=60)
    preferred_language: str | None = None
    timezone: str | None = None
    avatar_url: str | None = Field(default=None, max_length=2048)
    onboarding_completed: bool | None = None

    @field_validator("display_name")
    @classmethod
    def _strip_name(cls, v: str | None) -> str | None:
        if v is None:
            return v
        v = v.strip()
        if not v:
            raise ValueError("Display name cannot be blank.")
        return v

    @field_validator("preferred_language")
    @classmethod
    def _lang(cls, v: str | None) -> str | None:
        if v is not None and v not in SUPPORTED_LANGUAGES:
            raise ValueError("Unsupported language.")
        return v

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v: str | None) -> str | None:
        return None if v is None else _validate_timezone(v)


class AccountDeletionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirm: Literal["DELETE MY ACCOUNT"]


class NotificationPreferences(BaseModel):
    occasion_reminders: bool = True
    journal_reminders: bool = False
    delivery_updates: bool = True
    hide_sensitive_previews: bool = True
    # Wall-clock time (in your timezone) that occasion reminders arrive.
    reminder_time: str = Field(default="09:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")


class PreferencesOut(BaseModel):
    notifications: NotificationPreferences
    hide_journal_previews: bool
    reduce_motion: bool
    journal_ai_enabled: bool
    memory_ai_enabled: bool
    on_this_day_enabled: bool
    on_this_day_excluded_dates: list[date]
    vault_auto_lock_minutes: int


class PreferencesUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    notifications: NotificationPreferences | None = None
    hide_journal_previews: bool | None = None
    reduce_motion: bool | None = None
    journal_ai_enabled: bool | None = None
    memory_ai_enabled: bool | None = None
    on_this_day_enabled: bool | None = None
    on_this_day_excluded_dates: list[date] | None = Field(default=None, max_length=1000)
    vault_auto_lock_minutes: int | None = Field(default=None, ge=1, le=60)


class UsageMeter(BaseModel):
    used: int
    limit: int


class EntitlementsOut(BaseModel):
    plan: Literal["free", "plus"]
    contacts: UsageMeter
    ai_greetings_this_month: UsageMeter
    surprise_pages_this_month: UsageMeter
    journal_storage_bytes: UsageMeter
    deliveries_this_month: UsageMeter | None = None
    features: dict[str, bool]


class OccasionSummary(BaseModel):
    id: uuid.UUID
    contact_id: uuid.UUID | None
    contact_name: str | None
    kind: Literal["birthday", "anniversary", "custom"]
    title: str
    next_date: date
    days_until: int


class DashboardStats(BaseModel):
    circle_count: int
    upcoming_count: int
    scheduled_count: int


class DashboardSummary(BaseModel):
    display_name: str
    stats: DashboardStats
    upcoming_occasions: list[OccasionSummary]
    hero_occasion: OccasionSummary | None
    entitlements: EntitlementsOut
    journal_prompt: str
    is_demo_data: bool


class DeviceRegistration(BaseModel):
    platform: Literal["web", "pwa", "android", "ios"]
    device_name: str = Field(min_length=1, max_length=120)
    app_version: str = Field(default="", max_length=40)


class DeviceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    platform: Literal["web", "pwa", "android", "ios"]
    device_name: str
    app_version: str
    last_seen_at: datetime
    created_at: datetime


class HealthOut(BaseModel):
    status: Literal["ok"]
    version: str
    environment: str
    database: Literal["ok", "unavailable"]
