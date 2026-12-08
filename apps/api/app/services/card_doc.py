"""Greeting card document (spec §22.1).

Cards are stored as this small, versioned JSON format rather than an editor's native format, so the
web editor (Fabric.js) and the mobile editor (react-native-svg) open and save the same card. The API
validates every save: known element types only, bounded sizes, colours and fonts from fixed lists,
and images that belong to the card's owner. Mirrored in packages/contracts/src/cards.ts.
"""

from __future__ import annotations

import uuid
from typing import Annotated, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from app.core.errors import ApiError

GRADIENTS = ("metallicCrimson", "metallicRuby", "metallicRosePink", "metallicRoseGold", "metallicPearl")
STICKERS = ("heart", "star", "sparkle", "balloon", "cake", "flower", "gift", "ribbon", "confetti", "moon", "sun",
            "leaf")
Hex = Annotated[str, Field(pattern=r"^#[0-9A-Fa-f]{6}$")]
Paint = Annotated[str, Field(pattern=r"^(#[0-9A-Fa-f]{6}|gradient:(" + "|".join(GRADIENTS) + "))$")]
Coord = Annotated[float, Field(ge=-4000, le=8000)]
Size = Annotated[float, Field(gt=0, le=8000)]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Background(_Strict):
    kind: Literal["solid", "gradient", "image"]
    color: Hex = "#FFF5F7"
    gradient: Literal[GRADIENTS] | None = None  # type: ignore[valid-type]
    asset_id: uuid.UUID | None = None

    @model_validator(mode="after")
    def _complete(self):
        if self.kind == "gradient" and not self.gradient:
            raise ValueError("A gradient background needs a gradient.")
        if self.kind == "image" and not self.asset_id:
            raise ValueError("An image background needs an image.")
        return self


class _Element(_Strict):
    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,40}$")
    x: Coord
    y: Coord
    width: Size
    height: Size
    rotation: float = Field(default=0, ge=-360, le=360)
    opacity: float = Field(default=1, ge=0, le=1)
    hidden: bool = False
    locked: bool = False


class TextElement(_Element):
    type: Literal["text"]
    text: str = Field(max_length=600)
    font: Literal["playfair", "inter"] = "playfair"
    size: float = Field(default=64, ge=8, le=400)
    weight: Literal[400, 500, 600, 700] = 400
    italic: bool = False
    align: Literal["left", "center", "right"] = "center"
    fill: Paint = "#590D22"
    line_height: float = Field(default=1.2, ge=0.8, le=3)
    letter_spacing: float = Field(default=0, ge=-5, le=60)


class ImageElement(_Element):
    type: Literal["image"]
    asset_id: uuid.UUID
    fit: Literal["cover", "contain"] = "cover"
    radius: float = Field(default=0, ge=0, le=2000)


class ShapeElement(_Element):
    type: Literal["shape"]
    shape: Literal["rect", "ellipse", "heart", "star", "line"]
    fill: Paint | None = "#FFB3C6"
    stroke: Hex | None = None
    stroke_width: float = Field(default=0, ge=0, le=60)
    radius: float = Field(default=0, ge=0, le=2000)


class StickerElement(_Element):
    type: Literal["sticker"]
    sticker: Literal[STICKERS]  # type: ignore[valid-type]
    fill: Paint = "#C9184A"


Element = Annotated[Union[TextElement, ImageElement, ShapeElement, StickerElement], Field(discriminator="type")]


class CardDoc(_Strict):
    version: Literal[1] = 1
    width: int = Field(ge=320, le=2400)
    height: int = Field(ge=320, le=2400)
    background: Background
    elements: list[Element] = Field(default_factory=list, max_length=80)

    @model_validator(mode="after")
    def _unique_ids(self):
        ids = [e.id for e in self.elements]
        if len(ids) != len(set(ids)):
            raise ValueError("Each element needs its own id.")
        return self


def validate_doc(raw: dict) -> CardDoc:
    try:
        return CardDoc.model_validate(raw)
    except ValidationError as err:
        details = [{"loc": ["doc", *e["loc"]], "msg": e["msg"]} for e in err.errors()[:10]]
        raise ApiError(422, "invalid_card", "This card has something the editor can't save.", details) from None


def asset_ids(doc: CardDoc) -> set[uuid.UUID]:
    ids = {e.asset_id for e in doc.elements if isinstance(e, ImageElement)}
    if doc.background.asset_id:
        ids.add(doc.background.asset_id)
    return ids
