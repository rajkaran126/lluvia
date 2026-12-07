"""Schemas for LLUVIA Circle: contacts, groups, imports, merging, occasions and calendar."""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

RelationshipType = Literal["family", "friend", "partner", "colleague", "mentor", "classmate", "professional", "custom"]
ImportSource = Literal["android_contacts", "ios_contacts", "browser_contact_picker", "csv", "vcard"]
OccasionKind = Literal["birthday", "anniversary", "custom"]
PreferenceField = Literal["languages", "channels", "interests", "hobbies", "favourite_colours", "favourite_foods",
                          "gift_preferences"]
AiField = Literal["languages", "channels", "interests", "hobbies", "favourite_colours", "favourite_foods",
                  "gift_preferences", "nickname", "notes", "occasions"]
ImportField = Literal["phones", "emails", "birthday", "organisation", "job_title", "nickname"]

Name = Field(default="", max_length=120)
OptionalText = Field(default=None, max_length=120)
Tag = Field(min_length=1, max_length=60)


class PartialDate(BaseModel):
    """A calendar date whose year may be unknown (e.g. a birthday without a birth year)."""
    model_config = ConfigDict(extra="forbid")
    year: int | None = Field(default=None, ge=1900, le=2100)
    month: int = Field(ge=1, le=12)
    day: int = Field(ge=1, le=31)

    @model_validator(mode="after")
    def _real_date(self):
        try:
            date(self.year or 2000, self.month, self.day)
        except ValueError:
            raise ValueError("That date doesn't exist.")
        return self


class ContactPreferencesIO(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)
    languages: list[str] = Field(default_factory=list, max_length=20)
    channels: list[str] = Field(default_factory=list, max_length=20)
    interests: list[str] = Field(default_factory=list, max_length=30)
    hobbies: list[str] = Field(default_factory=list, max_length=30)
    favourite_colours: list[str] = Field(default_factory=list, max_length=20)
    favourite_foods: list[str] = Field(default_factory=list, max_length=30)
    gift_preferences: list[str] = Field(default_factory=list, max_length=30)
    # Which details LLUVIA Muse may use (spec §12). Empty = none. Enforced when AI ships (Phase 4/5).
    ai_allowed_fields: list[AiField] = Field(default_factory=list)

    @field_validator("languages", "channels", "interests", "hobbies", "favourite_colours", "favourite_foods",
                     "gift_preferences")
    @classmethod
    def _tags(cls, values: list[str]) -> list[str]:
        out: list[str] = []
        for v in values:
            v = " ".join(v.split())[:60]
            if v and v.lower() not in {o.lower() for o in out}:
                out.append(v)
        return out


class _ContactFields(BaseModel):
    model_config = ConfigDict(extra="forbid")
    first_name: str = Name
    last_name: str = Name
    nickname: str | None = OptionalText
    relationship_type: RelationshipType = "friend"
    relationship_label: str | None = Field(default=None, max_length=60)
    phones: list[str] = Field(default_factory=list, max_length=10)
    emails: list[str] = Field(default_factory=list, max_length=10)
    organisation: str | None = OptionalText
    job_title: str | None = OptionalText
    notes: str | None = Field(default=None, max_length=5000)
    is_favourite: bool = False
    ai_context_allowed: bool = True


class ContactCreate(_ContactFields):
    display_name: str | None = Field(default=None, max_length=120)
    preferences: ContactPreferencesIO | None = None
    group_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)
    birthday: PartialDate | None = None
    anniversary: PartialDate | None = None

    @model_validator(mode="after")
    def _has_name(self):
        if not (self.display_name or "").strip() and not (self.first_name.strip() or self.last_name.strip()):
            raise ValueError("Add a name.")
        return self


class ContactUpdate(BaseModel):
    """Partial update. `version` must match the server copy, or the API returns 409 with the latest copy."""
    model_config = ConfigDict(extra="forbid")
    version: int
    display_name: str | None = Field(default=None, min_length=1, max_length=120)
    first_name: str | None = Field(default=None, max_length=120)
    last_name: str | None = Field(default=None, max_length=120)
    nickname: str | None = OptionalText
    relationship_type: RelationshipType | None = None
    relationship_label: str | None = Field(default=None, max_length=60)
    phones: list[str] | None = Field(default=None, max_length=10)
    emails: list[str] | None = Field(default=None, max_length=10)
    organisation: str | None = OptionalText
    job_title: str | None = OptionalText
    notes: str | None = Field(default=None, max_length=5000)
    is_favourite: bool | None = None
    ai_context_allowed: bool | None = None
    archived: bool | None = None
    preferences: ContactPreferencesIO | None = None
    group_ids: list[uuid.UUID] | None = Field(default=None, max_length=50)


class OccasionOut(BaseModel):
    id: uuid.UUID
    contact_id: uuid.UUID | None
    kind: OccasionKind
    title: str
    month: int
    day: int
    year: int | None
    recurrence: Literal["yearly", "none"]
    feb29_policy: Literal["feb28", "mar1"]
    reminder_offsets_days: list[int]
    notes: str | None
    next_date: date | None
    days_until: int | None
    version: int


class ContactOut(BaseModel):
    id: uuid.UUID
    display_name: str
    first_name: str
    last_name: str
    nickname: str | None
    relationship_type: RelationshipType
    relationship_label: str | None
    phones: list[str]
    emails: list[str]
    organisation: str | None
    job_title: str | None
    is_favourite: bool
    ai_context_allowed: bool
    archived: bool
    group_ids: list[uuid.UUID]
    sources: list[str]
    next_occasion: OccasionOut | None
    version: int
    created_at: datetime
    updated_at: datetime


class ContactDetailOut(ContactOut):
    notes: str | None
    preferences: ContactPreferencesIO
    occasions: list[OccasionOut]


class ContactListOut(BaseModel):
    items: list[ContactOut]
    total: int
    limit: int
    offset: int
    contacts_used: int
    contacts_limit: int


class BulkAction(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["archive", "unarchive", "delete", "favourite", "unfavourite", "add_to_group",
                    "remove_from_group"]
    contact_ids: list[uuid.UUID] = Field(min_length=1, max_length=200)
    group_id: uuid.UUID | None = None


class BulkResult(BaseModel):
    affected: int


# ---------------------------------------------------------------------------
# Groups
# ---------------------------------------------------------------------------
class GroupOut(BaseModel):
    id: uuid.UUID
    name: str
    member_count: int
    version: int


class GroupCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=60)


class GroupUpdate(GroupCreate):
    version: int


class GroupMembers(BaseModel):
    model_config = ConfigDict(extra="forbid")
    contact_ids: list[uuid.UUID] = Field(min_length=1, max_length=200)


# ---------------------------------------------------------------------------
# Duplicates and merging
# ---------------------------------------------------------------------------
class DuplicateSuggestion(BaseModel):
    contacts: list[ContactOut]
    strength: Literal["strong", "possible"]
    reasons: list[str]


class DismissDuplicate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    contact_ids: list[uuid.UUID] = Field(min_length=2, max_length=2)


MergeField = Literal["display_name", "first_name", "last_name", "nickname", "relationship_type", "organisation",
                     "job_title"]


class MergeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    primary_id: uuid.UUID
    merge_ids: list[uuid.UUID] = Field(min_length=1, max_length=10)
    # Which contact's value to keep for a field. Unlisted fields keep the primary's value, or take the
    # first non-empty value from the others when the primary's is empty. Phones, emails, groups,
    # occasions, preferences and notes are always combined, never dropped.
    field_sources: dict[MergeField, uuid.UUID] = Field(default_factory=dict)


# ---------------------------------------------------------------------------
# Imports
# ---------------------------------------------------------------------------
class ImportCandidate(BaseModel):
    model_config = ConfigDict(extra="ignore")
    external_id: str | None = Field(default=None, max_length=200)
    first_name: str = Field(default="", max_length=200)
    last_name: str = Field(default="", max_length=200)
    display_name: str = Field(default="", max_length=200)
    nickname: str | None = Field(default=None, max_length=200)
    phones: list[str] = Field(default_factory=list, max_length=20)
    emails: list[str] = Field(default_factory=list, max_length=20)
    birthday: PartialDate | None = None
    organisation: str | None = Field(default=None, max_length=200)
    job_title: str | None = Field(default=None, max_length=200)


class ParsedFile(BaseModel):
    source: Literal["csv", "vcard"]
    candidates: list[ImportCandidate]
    warnings: list[str]


class ImportPreviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source: ImportSource
    candidates: list[ImportCandidate] = Field(min_length=1, max_length=2000)


class ImportMatch(BaseModel):
    contact_id: uuid.UUID
    display_name: str
    reasons: list[str]


class ImportPreviewItem(BaseModel):
    index: int
    candidate: ImportCandidate          # normalised (E.164 phones, lower-case emails)
    unrecognised_phones: list[str]      # kept as typed; shown so the user can fix them
    status: Literal["new", "duplicate", "possible_duplicate", "already_in_import"]
    match: ImportMatch | None
    new_fields: list[ImportField]       # what a merge would add to the matched contact


class ImportPreviewOut(BaseModel):
    items: list[ImportPreviewItem]
    contacts_used: int
    contacts_limit: int
    remaining: int


class ImportCommitItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    candidate: ImportCandidate
    action: Literal["create", "merge", "skip"]
    merge_into_id: uuid.UUID | None = None
    fields: list[ImportField] = Field(default_factory=lambda: ["phones", "emails", "birthday", "organisation",
                                                               "job_title", "nickname"])

    @model_validator(mode="after")
    def _merge_target(self):
        if self.action == "merge" and self.merge_into_id is None:
            raise ValueError("merge needs merge_into_id")
        return self


class ImportCommitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source: ImportSource
    items: list[ImportCommitItem] = Field(min_length=1, max_length=2000)


class ImportCommitOut(BaseModel):
    batch_id: uuid.UUID
    created: int
    merged: int
    skipped: int
    created_ids: list[uuid.UUID]
    merged_ids: list[uuid.UUID]


class ImportBatchOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    source: str
    status: str
    selected_count: int
    imported_count: int
    duplicate_count: int
    skipped_count: int
    created_at: datetime
    completed_at: datetime | None


# ---------------------------------------------------------------------------
# Occasions and calendar
# ---------------------------------------------------------------------------
class OccasionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    contact_id: uuid.UUID | None = None
    kind: OccasionKind
    title: str | None = Field(default=None, max_length=120)
    date: PartialDate
    recurrence: Literal["yearly", "none"] = "yearly"
    feb29_policy: Literal["feb28", "mar1"] = "feb28"
    reminder_offsets_days: list[int] = Field(default_factory=lambda: [7, 1, 0], max_length=5)
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("reminder_offsets_days")
    @classmethod
    def _offsets(cls, values: list[int]) -> list[int]:
        if any(v < 0 or v > 60 for v in values):
            raise ValueError("Reminders can be 0–60 days before.")
        return sorted(set(values), reverse=True)

    @model_validator(mode="after")
    def _one_time_needs_year(self):
        if self.recurrence == "none" and self.date.year is None:
            raise ValueError("A one-time occasion needs a year.")
        if self.kind == "custom" and not (self.title or "").strip():
            raise ValueError("Give this occasion a name.")
        return self


class OccasionUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: int
    kind: OccasionKind | None = None
    title: str | None = Field(default=None, min_length=1, max_length=120)
    date: PartialDate | None = None
    recurrence: Literal["yearly", "none"] | None = None
    feb29_policy: Literal["feb28", "mar1"] | None = None
    reminder_offsets_days: list[int] | None = Field(default=None, max_length=5)
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("reminder_offsets_days")
    @classmethod
    def _offsets(cls, values: list[int] | None) -> list[int] | None:
        return None if values is None else OccasionCreate._offsets(values)


class CalendarItem(BaseModel):
    occasion_id: uuid.UUID
    contact_id: uuid.UUID | None
    contact_name: str | None
    kind: OccasionKind
    title: str
    date: date
    years: int | None   # age / years together, when the original year is known


class CalendarOut(BaseModel):
    start: date
    end: date
    items: list[CalendarItem]
