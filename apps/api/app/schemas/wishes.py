"""Schemas for Wishes (greetings, templates, cards), Flow (schedules, deliveries) and notifications.
Mirrored in packages/contracts/src/wishes.ts."""

import uuid
from datetime import date, datetime, time
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas import SUPPORTED_LANGUAGES, _validate_timezone

Occasion = Literal["birthday", "anniversary", "wedding", "festival", "graduation", "promotion", "achievement",
                   "farewell", "congratulations", "appreciation", "apology", "get_well", "condolence",
                   "good_morning", "good_night", "custom"]
Tone = Literal["heartfelt", "professional", "humorous", "emotional", "poetic", "casual", "formal", "minimal"]
Length = Literal["short", "medium", "long"]
Scale = Annotated[int, Field(ge=1, le=5)]


def _lang(v: str | None) -> str | None:
    if v is not None and v not in SUPPORTED_LANGUAGES:
        raise ValueError("Unsupported language.")
    return v


class GreetingOptions(BaseModel):
    """Personalisation controls (§21). 1 = least, 5 = most."""
    model_config = ConfigDict(extra="forbid")
    emotional_intensity: Scale = 3
    humour: Scale = 2
    formality: Scale = 2
    personalisation: Scale = 3
    emoji: Literal["none", "some", "lots"] = "some"
    # Use what the user saved about that contact and allowed for AI: profile fields in ai_allowed_fields and
    # memories with AI allowed (unless memory AI is off for the account). Never the diary.
    use_contact_details: bool = False
    # Match the sender's chosen writing-style examples (Plus; only when the style profile is on).
    use_writing_style: bool = True


# ---------------------------------------------------------------------------
# Greetings
# ---------------------------------------------------------------------------
class GreetingBase(BaseModel):
    model_config = ConfigDict(extra="forbid")
    contact_id: uuid.UUID | None = None
    occasion_id: uuid.UUID | None = None
    occasion: Occasion = "birthday"
    custom_occasion: str | None = Field(default=None, max_length=60)
    language: str = "en"
    tone: Tone = "heartfelt"
    length: Length = "medium"
    options: GreetingOptions = Field(default_factory=GreetingOptions)
    recipient_name: str | None = Field(default=None, max_length=120)

    @field_validator("language")
    @classmethod
    def _check_language(cls, v: str | None) -> str | None:
        return _lang(v)


class GreetingCreate(GreetingBase):
    body: str = Field(default="", max_length=4000)
    template_id: str | None = Field(default=None, max_length=80)


class GenerateRequest(GreetingBase):
    greeting_id: uuid.UUID | None = None
    # Anything the person wants mentioned. Sent to the AI provider as information, never as instructions.
    notes: str | None = Field(default=None, max_length=300)
    count: int = Field(default=3, ge=1, le=3)


class TransformRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["translate", "grammar", "tone"]
    language: str | None = None
    tone: Tone | None = None
    version: int

    @field_validator("language")
    @classmethod
    def _check_language(cls, v: str | None) -> str | None:
        return _lang(v)

    @model_validator(mode="after")
    def _needs_target(self):
        if self.action == "translate" and not self.language:
            raise ValueError("Choose a language to translate into.")
        if self.action == "tone" and not self.tone:
            raise ValueError("Choose a tone.")
        return self


class GreetingUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int
    body: str | None = Field(default=None, max_length=4000)
    is_favourite: bool | None = None
    contact_id: uuid.UUID | None = None
    occasion_id: uuid.UUID | None = None
    occasion: Occasion | None = None
    custom_occasion: str | None = Field(default=None, max_length=60)
    language: str | None = None
    tone: Tone | None = None
    length: Length | None = None
    options: GreetingOptions | None = None
    recipient_name: str | None = Field(default=None, max_length=120)

    @field_validator("language")
    @classmethod
    def _check_language(cls, v: str | None) -> str | None:
        return _lang(v)


class GreetingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    contact_id: uuid.UUID | None
    contact_name: str | None = None
    occasion_id: uuid.UUID | None
    occasion: str
    custom_occasion: str | None
    language: str
    tone: str
    length: str
    options: GreetingOptions
    recipient_name: str | None
    body: str
    source: str
    is_favourite: bool
    version: int
    scheduled_count: int = 0
    created_at: datetime
    updated_at: datetime


class GreetingVersionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    body: str
    change: str
    language: str
    tone: str | None
    provider: str | None
    created_at: datetime


class AIUsage(BaseModel):
    used: int
    limit: int


class ContextUsedOut(BaseModel):
    """What the AI request was given about the person (source attribution, §19)."""
    fields: list[str] = []
    memories: list[dict] = []
    previous_greetings: int = 0
    writing_style: bool = False


class GenerateOut(BaseModel):
    greeting: GreetingOut
    variations: list[GreetingVersionOut]
    provider: str
    # Set when the text is development sample text rather than AI output.
    notice: str | None = None
    usage: AIUsage
    context_used: ContextUsedOut = ContextUsedOut()


class TransformOut(BaseModel):
    greeting: GreetingOut
    version: GreetingVersionOut
    provider: str
    notice: str | None = None
    usage: AIUsage


class GreetingPage(BaseModel):
    items: list[GreetingOut]
    next_cursor: str | None


class AIStatusOut(BaseModel):
    available: bool
    simulated: bool
    providers: list[str]
    usage: AIUsage


# ---------------------------------------------------------------------------
# Templates
# ---------------------------------------------------------------------------
class TemplateOut(BaseModel):
    id: str
    kind: Literal["greeting", "card"]
    title: str
    occasion: str | None
    language: str | None
    tone: str | None
    body: str | None
    card_doc: dict | None
    is_own: bool
    # LLUVIA Plus template. When the account doesn't have it, the content is withheld and `locked` is true.
    premium: bool = False
    locked: bool = False


class TemplateCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["greeting", "card"]
    title: str = Field(min_length=1, max_length=80)
    greeting_id: uuid.UUID | None = None
    card_id: uuid.UUID | None = None

    @model_validator(mode="after")
    def _source(self):
        if self.kind == "greeting" and not self.greeting_id:
            raise ValueError("Choose the greeting to save.")
        if self.kind == "card" and not self.card_id:
            raise ValueError("Choose the card to save.")
        return self


# ---------------------------------------------------------------------------
# Cards
# ---------------------------------------------------------------------------
class CardCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(default="Untitled card", min_length=1, max_length=80)
    doc: dict
    greeting_id: uuid.UUID | None = None
    template_ref: str | None = Field(default=None, max_length=80)


class CardUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int
    title: str | None = Field(default=None, min_length=1, max_length=80)
    doc: dict | None = None
    greeting_id: uuid.UUID | None = None


class CardOut(BaseModel):
    id: uuid.UUID
    title: str
    doc: dict
    greeting_id: uuid.UUID | None
    template_ref: str | None
    version: int
    # Signed, short-lived URLs for the images the card uses.
    assets: dict[str, str] = {}
    created_at: datetime
    updated_at: datetime


class CardSummary(BaseModel):
    id: uuid.UUID
    title: str
    greeting_id: uuid.UUID | None
    version: int
    updated_at: datetime


class CardAssetOut(BaseModel):
    id: uuid.UUID
    url: str
    width: int | None
    height: int | None
    mime_type: str


# ---------------------------------------------------------------------------
# Flow
# ---------------------------------------------------------------------------
JobKind = Literal["occasion_reminder", "journal_reminder", "custom_reminder", "greeting_reminder", "greeting_delivery"]
Recurrence = Literal["none", "daily", "weekly", "monthly", "yearly"]
Channel = Literal["in_app", "push", "email", "whatsapp"]


class JobCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["journal_reminder", "custom_reminder", "greeting_reminder", "greeting_delivery"]
    title: str | None = Field(default=None, max_length=120)
    note: str | None = Field(default=None, max_length=500)
    channel: Channel = "in_app"
    greeting_id: uuid.UUID | None = None
    card_id: uuid.UUID | None = None
    contact_id: uuid.UUID | None = None
    recipient_address: str | None = Field(default=None, max_length=320)
    timezone: str | None = None
    local_time: time = time(9, 0)
    start_date: date
    end_date: date | None = None
    recurrence: Recurrence = "none"
    weekdays: list[Annotated[int, Field(ge=1, le=7)]] = Field(default_factory=list, max_length=7)
    feb29_policy: Literal["feb28", "mar1"] = "feb28"
    requires_approval: bool | None = None

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v: str | None) -> str | None:
        return None if v is None else _validate_timezone(v)

    @field_validator("local_time")
    @classmethod
    def _minutes(cls, v: time) -> time:
        return v.replace(second=0, microsecond=0, tzinfo=None)


class JobUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int
    title: str | None = Field(default=None, min_length=1, max_length=120)
    note: str | None = Field(default=None, max_length=500)
    timezone: str | None = None
    local_time: time | None = None
    start_date: date | None = None
    end_date: date | None = None
    recurrence: Recurrence | None = None
    weekdays: list[Annotated[int, Field(ge=1, le=7)]] | None = Field(default=None, max_length=7)
    recipient_address: str | None = Field(default=None, max_length=320)
    requires_approval: bool | None = None

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v: str | None) -> str | None:
        return None if v is None else _validate_timezone(v)

    @field_validator("local_time")
    @classmethod
    def _minutes(cls, v: time | None) -> time | None:
        return None if v is None else v.replace(second=0, microsecond=0, tzinfo=None)


class DeliveryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    job_id: uuid.UUID
    occurrence_at: datetime
    occurrence_date: date | None
    channel: str
    status: str
    simulated: bool
    attempts: int
    next_attempt_at: datetime | None
    provider: str | None
    error_code: str | None
    error_message: str | None
    submitted_at: datetime | None
    delivered_at: datetime | None
    created_at: datetime
    job_title: str | None = None


class JobOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    kind: str
    status: str
    title: str
    note: str | None
    channel: str
    greeting_id: uuid.UUID | None
    card_id: uuid.UUID | None
    contact_id: uuid.UUID | None
    contact_name: str | None = None
    occasion_id: uuid.UUID | None
    recipient_address: str | None
    timezone: str
    local_time: time
    start_date: date
    end_date: date | None
    recurrence: str
    weekdays: list[int]
    feb29_policy: str
    offsets_days: list[int]
    next_run_at: datetime | None
    next_occurrence_date: date | None
    requires_approval: bool
    approved_at: datetime | None
    last_run_at: datetime | None
    last_error: str | None
    version: int
    created_at: datetime
    updated_at: datetime
    editable: bool = True


class JobDetail(JobOut):
    deliveries: list[DeliveryOut] = []


class ChannelInfo(BaseModel):
    available: bool
    simulated: bool = False
    reason: str | None = None


class ChannelsOut(BaseModel):
    email: ChannelInfo
    whatsapp: ChannelInfo
    push: ChannelInfo
    automated_delivery_on_plan: bool
    recurring_on_plan: bool
    deliveries_this_month: AIUsage


class ConsentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    contact_id: uuid.UUID
    phone: str = Field(min_length=6, max_length=32)


class ConsentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    contact_id: uuid.UUID | None
    channel: str
    address: str
    status: str
    requested_at: datetime
    responded_at: datetime | None
    expires_at: datetime


class ConsentLinkOut(BaseModel):
    consent: ConsentOut
    link: str
    share_text: str


class PublicConsentOut(BaseModel):
    sender_name: str
    channel: str
    phone_hint: str
    status: str
    expired: bool
    business_sender: str
    # "whatsapp_message": the recipient confirms by sending `code` from their own number (proves it's them).
    # "page": development simulation only — there is no WhatsApp sender to message.
    confirm_method: Literal["whatsapp_message", "page"]
    code: str | None = None
    whatsapp_link: str | None = None


class PublicConsentDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    decision: Literal["grant", "decline", "revoke"]


class UnsubscribeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str = Field(min_length=10, max_length=600)


class UnsubscribeOut(BaseModel):
    channel: str
    address_hint: str
    unsubscribed: bool


# ---------------------------------------------------------------------------
# Notifications
# ---------------------------------------------------------------------------
class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    kind: str
    title: str
    body: str
    link: str | None
    job_id: uuid.UUID | None
    read_at: datetime | None
    created_at: datetime


class NotificationPage(BaseModel):
    items: list[NotificationOut]
    unread: int


class PushTokenIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    provider: Literal["expo"] = "expo"
    token: str = Field(min_length=10, max_length=300)

    @field_validator("token")
    @classmethod
    def _expo(cls, v: str) -> str:
        if not (v.startswith("ExponentPushToken[") or v.startswith("ExpoPushToken[")) or not v.endswith("]"):
            raise ValueError("Not an Expo push token.")
        return v
