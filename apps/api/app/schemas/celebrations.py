"""Phase 6 request/response models: Moments, voice greetings, digital gifts (spec §22.2, §23, §27)."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas import UsageMeter

Theme = Literal["rose", "midnight", "pearl", "gold"]
PriceBand = Literal["under_500", "500_2000", "2000_5000", "over_5000"]


def _aware(v: datetime | None) -> datetime | None:
    if v is not None and v.tzinfo is None:
        raise ValueError("Include a timezone.")
    return v


# ---------------------------------------------------------------------------
# Moments
# ---------------------------------------------------------------------------
class MomentTemplateOut(BaseModel):
    key: str
    name: str
    category: str
    description: str
    theme: Theme
    premium: bool
    available: bool
    sections: list[str]


class MomentCreate(BaseModel):
    template_key: str = Field(max_length=40)
    title: str | None = Field(default=None, max_length=80)
    contact_id: uuid.UUID | None = None
    recipient_name: str | None = Field(default=None, max_length=60)


class MomentUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int
    title: str | None = Field(default=None, min_length=1, max_length=80)
    theme: Theme | None = None
    doc: dict | None = None
    contact_id: uuid.UUID | None = None
    share_title: str | None = Field(default=None, max_length=80)
    share_description: str | None = Field(default=None, max_length=160)
    analytics_enabled: bool | None = None
    unlock_at: datetime | None = None
    expires_at: datetime | None = None

    @field_validator("unlock_at", "expires_at")
    @classmethod
    def _check_tz(cls, v):
        return _aware(v)


class MomentPassword(BaseModel):
    password: str | None = Field(default=None, min_length=4, max_length=64)


class MomentSummary(BaseModel):
    id: uuid.UUID
    title: str
    template_key: str
    theme: Theme
    status: Literal["draft", "published", "unpublished"]
    contact_id: uuid.UUID | None
    contact_name: str | None
    public_url: str | None
    has_password: bool
    unlock_at: datetime | None
    expires_at: datetime | None
    pending_messages: int
    rsvps: int
    section_count: int
    updated_at: datetime
    published_at: datetime | None


class MomentOut(MomentSummary):
    version: int
    doc: dict
    published_doc: dict | None
    has_unpublished_changes: bool
    share_title: str | None
    share_description: str | None
    analytics_enabled: bool
    media: dict[str, dict]
    publish_problems: list[str]


class MomentPublishOut(BaseModel):
    moment: MomentOut
    usage: UsageMeter


class MomentLinkOut(BaseModel):
    url: str
    expires_at: datetime | None = None


class MomentAssetOut(BaseModel):
    id: uuid.UUID
    url: str
    width: int | None
    height: int | None


class ContributionOut(BaseModel):
    id: uuid.UUID
    component_id: str
    kind: Literal["wall", "rsvp", "together"]
    name: str
    message: str
    rsvp_response: Literal["yes", "no", "maybe"] | None
    guests: int | None
    status: Literal["pending", "approved", "hidden", "received"]
    created_at: datetime
    photo_url: str | None = None


class InviteIn(BaseModel):
    label: str = Field(default="", max_length=60)
    days_valid: int = Field(default=14, ge=1, le=60)
    max_uses: int = Field(default=50, ge=1, le=500)


class InviteOut(BaseModel):
    id: uuid.UUID
    label: str
    uses: int
    max_uses: int
    expires_at: datetime
    revoked: bool
    url: str | None = None  # only when just created: the token is stored hashed and can't be shown again


class PublicTogetherOut(BaseModel):
    page_title: str
    section_title: str
    prompt: str
    from_name: str


class ContributionUpdate(BaseModel):
    status: Literal["approved", "hidden"]


class MomentStatsOut(BaseModel):
    enabled: bool
    totals: dict[str, int]
    days: list[dict]


class MomentsStatusOut(BaseModel):
    usage: UsageMeter
    premium_templates: bool
    media_used: int
    media_limit: int


# --- Public -------------------------------------------------------------------------------------
class PublicMomentOut(BaseModel):
    state: Literal["open", "password", "locked", "expired"]
    title: str
    theme: Theme
    unlock_at: datetime | None = None
    doc: dict | None = None
    media: dict[str, dict] = Field(default_factory=dict)
    wall: list[dict] = Field(default_factory=list)
    analytics_notice: bool = False
    preview: bool = False


class PublicMomentMeta(BaseModel):
    title: str
    description: str


class PublicUnlockIn(BaseModel):
    password: str = Field(min_length=1, max_length=64)


class PublicUnlockOut(BaseModel):
    access_token: str


class PublicEventIn(BaseModel):
    kind: Literal["view", "candles", "gift_opened", "quiz_completed", "hunt_completed", "finale"]


class PublicContributionIn(BaseModel):
    component_id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,40}$")
    name: str = Field(min_length=1, max_length=60)
    message: str = Field(default="", max_length=500)
    rsvp_response: Literal["yes", "no", "maybe"] | None = None
    guests: int | None = Field(default=None, ge=0, le=20)
    website: str = Field(default="", max_length=200)  # honeypot: people never fill this in


class PublicContributionOut(BaseModel):
    status: Literal["pending", "received"]
    message: str


# ---------------------------------------------------------------------------
# Voice greetings
# ---------------------------------------------------------------------------
class VoiceLanguage(BaseModel):
    code: str
    label: str


class VoiceStatusOut(BaseModel):
    on_plan: bool
    tts_available: bool
    tts_provider: str | None
    languages: list[VoiceLanguage]
    voices: list[Literal["female", "male"]]
    usage: UsageMeter
    media_used: int
    media_limit: int


class VoiceTTSIn(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    text: str = Field(min_length=1, max_length=1500)
    language: str = Field(max_length=10)
    voice: Literal["female", "male"] = "female"
    speaking_rate: float = Field(default=1.0, ge=0.5, le=1.5)
    contact_id: uuid.UUID | None = None
    greeting_id: uuid.UUID | None = None


class VoiceUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int
    title: str | None = Field(default=None, min_length=1, max_length=80)
    contact_id: uuid.UUID | None = None
    greeting_id: uuid.UUID | None = None


class VoiceOut(BaseModel):
    id: uuid.UUID
    kind: Literal["voice", "music"]
    source: Literal["tts", "recording", "upload"]
    title: str
    text: str | None
    language: str | None
    voice: str | None
    speaking_rate: float | None
    duration_ms: int | None
    contact_id: uuid.UUID | None
    greeting_id: uuid.UUID | None
    provider: str | None
    url: str | None
    mime_type: str | None
    version: int
    created_at: datetime


# ---------------------------------------------------------------------------
# Gifts
# ---------------------------------------------------------------------------
class GiftStatusOut(BaseModel):
    virtual_gifts_on_plan: bool
    recommendations_on_plan: bool
    ai_available: bool
    ai_simulated: bool
    assist_usage: UsageMeter


class DigitalGiftIn(BaseModel):
    kind: Literal["flowers", "gift_box", "greeting_gift"]
    style: str = Field(max_length=30)
    recipient_name: str = Field(min_length=1, max_length=60)
    sender_name: str = Field(min_length=1, max_length=60)
    message: str = Field(default="", max_length=1000)
    contact_id: uuid.UUID | None = None
    photo_asset_id: uuid.UUID | None = None
    voice_greeting_id: uuid.UUID | None = None
    reveal_at: datetime | None = None

    @field_validator("reveal_at")
    @classmethod
    def _check_tz(cls, v):
        return _aware(v)


class DigitalGiftUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int
    style: str | None = Field(default=None, max_length=30)
    recipient_name: str | None = Field(default=None, min_length=1, max_length=60)
    sender_name: str | None = Field(default=None, min_length=1, max_length=60)
    message: str | None = Field(default=None, max_length=1000)
    contact_id: uuid.UUID | None = None
    photo_asset_id: uuid.UUID | None = None
    voice_greeting_id: uuid.UUID | None = None
    reveal_at: datetime | None = None

    @field_validator("reveal_at")
    @classmethod
    def _check_tz(cls, v):
        return _aware(v)


class DigitalGiftOut(BaseModel):
    id: uuid.UUID
    kind: Literal["flowers", "gift_box", "greeting_gift"]
    style: str
    recipient_name: str
    sender_name: str
    message: str
    contact_id: uuid.UUID | None
    contact_name: str | None
    photo_asset_id: uuid.UUID | None
    photo_url: str | None
    voice_greeting_id: uuid.UUID | None
    public_url: str | None
    reveal_at: datetime | None
    shared_at: datetime | None
    opened_at: datetime | None
    version: int
    created_at: datetime


class GiftIdeaIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    note: str = Field(default="", max_length=500)
    url: str | None = Field(default=None, max_length=500, pattern=r"^https://[^\s<>\"']+$")
    price_band: PriceBand | None = None
    occasion: str | None = Field(default=None, max_length=40)
    contact_id: uuid.UUID | None = None
    status: Literal["idea", "given"] = "idea"
    given_on: date | None = None
    source: Literal["manual", "suggestion", "recommendation"] = "manual"


class GiftIdeaUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int
    title: str | None = Field(default=None, min_length=1, max_length=120)
    note: str | None = Field(default=None, max_length=500)
    url: str | None = Field(default=None, max_length=500, pattern=r"^https://[^\s<>\"']+$")
    price_band: PriceBand | None = None
    occasion: str | None = Field(default=None, max_length=40)
    contact_id: uuid.UUID | None = None
    status: Literal["idea", "given"] | None = None
    given_on: date | None = None


class GiftIdeaOut(BaseModel):
    id: uuid.UUID
    title: str
    note: str
    url: str | None
    price_band: PriceBand | None
    occasion: str | None
    contact_id: uuid.UUID | None
    contact_name: str | None
    status: Literal["idea", "given"]
    given_on: date | None
    source: str
    digital_gift_id: uuid.UUID | None
    version: int
    created_at: datetime


class GiftSuggestion(BaseModel):
    title: str
    why: str
    price_band: PriceBand
    tags: list[str] = Field(default_factory=list)


class GiftSuggestionsOut(BaseModel):
    items: list[GiftSuggestion]
    used_interests: list[str]


class GiftRecommendIn(BaseModel):
    contact_id: uuid.UUID | None = None
    occasion: str = Field(default="birthday", max_length=40)
    budget: PriceBand | None = None
    notes: str = Field(default="", max_length=300)
    use_contact_details: bool = False


class GiftRecommendOut(BaseModel):
    items: list[GiftSuggestion]
    provider: str
    simulated: bool
    notice: str | None
    context_used: dict
    usage: UsageMeter


class PublicGiftOut(BaseModel):
    state: Literal["open", "locked"]
    kind: Literal["flowers", "gift_box", "greeting_gift"]
    style: str
    recipient_name: str
    sender_name: str
    reveal_at: datetime | None = None
    message: str | None = None
    photo_url: str | None = None
    audio_url: str | None = None
    opened_notice: bool = True
