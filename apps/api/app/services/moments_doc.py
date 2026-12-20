"""Surprise page document (spec §23).

A page is a list of components of known types, each with bounded plain-text fields. There is no HTML,
markdown or script anywhere in the format: the renderers (web and the public page) display every field as
text. Photos and audio are referenced by ID and must belong to the page's owner; the public page gets
short-lived signed URLs for exactly the media the published document references.

Quiz answers and treasure-hunt answers are part of the published document, so anyone with the link could
read them in the page's data. They are for fun, not secrets, and the editor says so.

Mirrored in packages/contracts/src/moments.ts.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Annotated, Literal, Union
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator, model_validator

from app.core.errors import ApiError

MAX_COMPONENTS = 30
Id = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{1,40}$")]
Effect = Literal["confetti", "hearts", "petals", "sparkles"]


def _text(n: int, default: str = ""):
    return Field(default=default, max_length=n)


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=False)


class PhotoRef(_Strict):
    asset_id: uuid.UUID
    caption: str = _text(140)
    alt: str = _text(200)


class _Component(_Strict):
    id: Id
    hidden: bool = False


class Welcome(_Component):
    type: Literal["welcome"]
    title: str = _text(80)
    subtitle: str = _text(200)
    button_label: str = _text(30, "Open your surprise")


class GreetingBlock(_Component):
    type: Literal["greeting"]
    text: str = _text(2000)
    signature: str = _text(60)


class Cake(_Component):
    type: Literal["cake"]
    message: str = _text(120)
    candles: int = Field(default=5, ge=1, le=10)
    flavour: Literal["strawberry", "chocolate", "vanilla", "red_velvet"] = "strawberry"
    allow_microphone: bool = True   # optional "blow into the mic"; a button always works too


class GiftReveal(_Component):
    type: Literal["gift"]
    style: Literal["box", "bag", "envelope"] = "box"
    wrap: Literal["crimson", "rose", "gold", "pearl"] = "crimson"
    reveal_title: str = _text(80)
    reveal_text: str = _text(500)
    photo: PhotoRef | None = None


class TimelineItem(_Strict):
    date_label: str = _text(40)
    title: str = Field(min_length=1, max_length=80)
    text: str = _text(500)
    photo: PhotoRef | None = None


class Timeline(_Component):
    type: Literal["timeline"]
    title: str = _text(80)
    items: list[TimelineItem] = Field(default_factory=list, max_length=20)


class Gallery(_Component):
    type: Literal["gallery"]
    title: str = _text(80)
    layout: Literal["grid", "scrapbook", "slideshow"] = "grid"
    photos: list[PhotoRef] = Field(default_factory=list, max_length=30)


class Countdown(_Component):
    type: Literal["countdown"]
    title: str = _text(80)
    target: datetime | None = None
    done_text: str = _text(200, "It's time!")

    @field_validator("target")
    @classmethod
    def _aware(cls, v):
        if v is not None and v.tzinfo is None:
            raise ValueError("The countdown time needs a timezone.")
        return v


class Letter(_Component):
    type: Literal["letter"]
    title: str = _text(80)
    text: str = _text(5000)
    signature: str = _text(60)


class Audio(_Component):
    type: Literal["audio"]
    title: str = _text(80)
    clip_id: uuid.UUID | None = None   # a voice greeting or music clip from the owner's audio library


class Celebration(_Component):
    type: Literal["celebration"]
    effect: Effect = "confetti"
    text: str = _text(200)


class QuizQuestion(_Strict):
    question: str = Field(min_length=1, max_length=200)
    options: list[Annotated[str, Field(min_length=1, max_length=100)]] = Field(min_length=2, max_length=4)
    answer: int = Field(ge=0, le=3)
    explanation: str = _text(300)

    @model_validator(mode="after")
    def _answer_in_range(self):
        if self.answer >= len(self.options):
            raise ValueError("The right answer must be one of the options.")
        return self


class Quiz(_Component):
    type: Literal["quiz"]
    title: str = _text(80)
    questions: list[QuizQuestion] = Field(default_factory=list, max_length=10)


class HuntStep(_Strict):
    clue: str = Field(min_length=1, max_length=300)
    answer: str = Field(default="", max_length=60)   # required before publishing
    hint: str = _text(200)


class TreasureHunt(_Component):
    type: Literal["treasure_hunt"]
    title: str = _text(80)
    steps: list[HuntStep] = Field(default_factory=list, max_length=8)
    final_text: str = _text(500)


class HiddenItem(_Strict):
    label: str = Field(min_length=1, max_length=40)
    message: str = Field(min_length=1, max_length=500)


class HiddenMessages(_Component):
    type: Literal["hidden_messages"]
    title: str = _text(80)
    items: list[HiddenItem] = Field(default_factory=list, max_length=12)


class MessageWall(_Component):
    type: Literal["message_wall"]
    title: str = _text(80, "Leave a message")
    prompt: str = _text(200)


class Together(_Component):
    """Messages and photos from people the owner invited (Together). Shown only after the owner approves them."""
    type: Literal["together"]
    title: str = _text(80, "From all of us")
    prompt: str = _text(200)


class Invitation(_Component):
    type: Literal["invitation"]
    title: str = _text(80)
    # Local wall-clock time in `timezone` ("2027-01-31T19:30"), shown as written.
    starts_at: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$")
    timezone: str = _text(64, "Asia/Kolkata")
    venue: str = _text(200)
    details: str = _text(1000)
    dress_code: str = _text(80)
    map_url: str | None = Field(default=None, max_length=500, pattern=r"^https://[^\s<>\"']+$")

    @field_validator("starts_at")
    @classmethod
    def _real_time(cls, v):
        if v is not None:
            try:
                datetime.fromisoformat(v)
            except ValueError:
                raise ValueError("That date doesn't exist.") from None
        return v

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v):
        try:
            ZoneInfo(v)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError("Unknown timezone.") from None
        return v


class Rsvp(_Component):
    type: Literal["rsvp"]
    title: str = _text(80, "Will you join us?")
    question: str = _text(200)
    deadline: date | None = None
    ask_guests: bool = True
    max_guests: int = Field(default=4, ge=1, le=20)


class Finale(_Component):
    type: Literal["finale"]
    title: str = _text(80)
    text: str = _text(1000)
    effect: Effect = "confetti"


Component = Annotated[
    Union[Welcome, GreetingBlock, Cake, GiftReveal, Timeline, Gallery, Countdown, Letter, Audio, Celebration, Quiz,
          TreasureHunt, HiddenMessages, MessageWall, Together, Invitation, Rsvp, Finale],
    Field(discriminator="type"),
]
COMPONENT_TYPES = ("welcome", "greeting", "cake", "gift", "timeline", "gallery", "countdown", "letter", "audio",
                   "celebration", "quiz", "treasure_hunt", "hidden_messages", "message_wall", "together", "invitation",
                   "rsvp", "finale")
# Components that accept input from people who open the page.
INTERACTIVE_INPUT = {"message_wall": "wall", "rsvp": "rsvp"}


class MomentDoc(_Strict):
    version: Literal[1] = 1
    components: list[Component] = Field(default_factory=list, max_length=MAX_COMPONENTS)

    @model_validator(mode="after")
    def _unique_ids(self):
        ids = [c.id for c in self.components]
        if len(ids) != len(set(ids)):
            raise ValueError("Each section needs its own id.")
        return self


def validate_doc(raw: dict) -> MomentDoc:
    try:
        return MomentDoc.model_validate(raw)
    except ValidationError as e:
        first = e.errors()[0]
        where = ".".join(str(p) for p in first["loc"][:4])
        raise ApiError(422, "invalid_page", f"Part of this page isn't valid ({where}): {first['msg']}",
                       {"errors": [{"loc": [str(p) for p in x["loc"]], "msg": x["msg"]} for x in e.errors()[:10]]}
                       ) from None


def photo_ids(doc: MomentDoc) -> set[uuid.UUID]:
    out: set[uuid.UUID] = set()
    for c in doc.components:
        if isinstance(c, GiftReveal) and c.photo:
            out.add(c.photo.asset_id)
        elif isinstance(c, Timeline):
            out |= {i.photo.asset_id for i in c.items if i.photo}
        elif isinstance(c, Gallery):
            out |= {p.asset_id for p in c.photos}
    return out


def clip_ids(doc: MomentDoc) -> set[uuid.UUID]:
    return {c.clip_id for c in doc.components if isinstance(c, Audio) and c.clip_id}


def published(doc: MomentDoc) -> MomentDoc:
    """What recipients receive: hidden sections removed."""
    return MomentDoc(components=[c for c in doc.components if not c.hidden])


def publish_problems(doc: MomentDoc) -> list[str]:
    """Things that would make the live page look broken. Publishing is refused until they're fixed."""
    visible = [c for c in doc.components if not c.hidden]
    problems: list[str] = []
    if not visible:
        problems.append("Add at least one section before publishing.")
    for c in visible:
        if isinstance(c, Quiz) and not c.questions:
            problems.append("The quiz has no questions yet.")
        if isinstance(c, TreasureHunt) and not c.steps:
            problems.append("The treasure hunt has no clues yet.")
        if isinstance(c, TreasureHunt) and any(not s.answer.strip() for s in c.steps):
            problems.append("Every treasure-hunt clue needs an answer.")
        if isinstance(c, Gallery) and not c.photos:
            problems.append("A photo gallery has no photos yet.")
        if isinstance(c, Timeline) and not c.items:
            problems.append("The timeline has no moments yet.")
        if isinstance(c, HiddenMessages) and not c.items:
            problems.append("The hidden messages section is empty.")
        if isinstance(c, (Letter, GreetingBlock)) and not c.text.strip():
            problems.append("A message section is still empty.")
        if isinstance(c, Countdown) and c.target is None:
            problems.append("The countdown needs a date and time.")
        if isinstance(c, Invitation) and c.starts_at is None:
            problems.append("The invitation needs a date and time.")
        if isinstance(c, Audio) and c.clip_id is None:
            problems.append("An audio section has no recording chosen.")
    return list(dict.fromkeys(problems))
