"""Greeting cards (spec §22.1): a structured document shared by the web and mobile editors, plus the
images placed on cards. PNG/JPEG export happens in the editors."""

import uuid

from fastapi import APIRouter, Depends, File, Query, Request, Response, UploadFile
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import Card, Greeting, MediaAsset, Profile, utcnow
from app.schemas.wishes import CardAssetOut, CardCreate, CardOut, CardSummary, CardUpdate
from app.services.card_doc import asset_ids, validate_doc
from app.services.circle import bump, conflict
from app.services.media import CARD_BUCKET, PHOTO_TYPES, get_media_store, process_photo
from app.services import template_catalog
from app.services.usage import has_feature, plan_for

router = APIRouter(tags=["cards"])
MAX_CARD_IMAGE_BYTES = 15 * 1024 * 1024


async def _owned_card(session: AsyncSession, owner_id: uuid.UUID, card_id: uuid.UUID, lock: bool = False) -> Card:
    stmt = select(Card).where(Card.id == card_id)
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    card = await session.scalar(stmt)
    if card is None or card.owner_id != owner_id or card.deleted_at is not None:
        raise ApiError(404, "not_found", "Card not found.")
    return card


async def _check_assets(session: AsyncSession, owner_id: uuid.UUID, ids: set[uuid.UUID]) -> None:
    if not ids:
        return
    found = set((await session.scalars(select(MediaAsset.id).where(
        MediaAsset.id.in_(ids), MediaAsset.owner_id == owner_id, MediaAsset.kind == "card_image",
        MediaAsset.deleted_at.is_(None)))).all())
    if found != ids:
        raise ApiError(422, "invalid_card", "This card uses an image that isn't available any more.")


async def _check_greeting(session: AsyncSession, owner_id: uuid.UUID, greeting_id: uuid.UUID | None) -> None:
    if greeting_id is None:
        return
    g = await session.get(Greeting, greeting_id)
    if g is None or g.owner_id != owner_id or g.deleted_at is not None:
        raise ApiError(404, "not_found", "Greeting not found.")


async def _card_out(session: AsyncSession, card: Card, request: Request) -> CardOut:
    ids = asset_ids(validate_doc(card.doc))
    urls: dict[str, str] = {}
    if ids:
        store = get_media_store(CARD_BUCKET)
        rows = (await session.scalars(select(MediaAsset).where(MediaAsset.id.in_(ids)))).all()
        for a in rows:
            urls[str(a.id)] = await store.signed_url(a.storage_path, str(request.base_url))
    return CardOut(id=card.id, title=card.title, doc=card.doc, greeting_id=card.greeting_id,
                   template_ref=card.template_ref, version=card.version, assets=urls, created_at=card.created_at,
                   updated_at=card.updated_at)


@router.get("/cards", response_model=list[CardSummary])
async def list_cards(greeting_id: uuid.UUID | None = None, limit: int = Query(default=50, ge=1, le=200),
                     profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    stmt = select(Card).where(Card.owner_id == profile.id, Card.deleted_at.is_(None))
    if greeting_id:
        stmt = stmt.where(Card.greeting_id == greeting_id)
    rows = (await session.scalars(stmt.order_by(Card.updated_at.desc()).limit(limit))).all()
    return [CardSummary(id=c.id, title=c.title, greeting_id=c.greeting_id, version=c.version, updated_at=c.updated_at)
            for c in rows]


@router.post("/cards", response_model=CardOut, status_code=201)
async def create_card(body: CardCreate, request: Request, profile: Profile = Depends(current_profile),
                      session: AsyncSession = Depends(get_session)):
    doc = validate_doc(body.doc)
    await _check_assets(session, profile.id, asset_ids(doc))
    await _check_greeting(session, profile.id, body.greeting_id)
    if body.template_ref in template_catalog.PREMIUM_IDS and not await has_feature(session, profile.id, "premium_templates"):
        raise ApiError(403, "plan_required", "This template is part of LLUVIA Plus.")
    count = await session.scalar(select(func.count()).select_from(Card).where(
        Card.owner_id == profile.id, Card.deleted_at.is_(None)))
    if (count or 0) >= 500:
        raise ApiError(409, "card_limit_reached", "You can keep up to 500 cards. Delete some to make more.")
    card = Card(owner_id=profile.id, title=body.title.strip(), doc=doc.model_dump(mode="json"),
                greeting_id=body.greeting_id, template_ref=body.template_ref)
    session.add(card)
    await session.commit()
    return await _card_out(session, card, request)


@router.get("/cards/{card_id}", response_model=CardOut)
async def get_card(card_id: uuid.UUID, request: Request, profile: Profile = Depends(current_profile),
                   session: AsyncSession = Depends(get_session)):
    return await _card_out(session, await _owned_card(session, profile.id, card_id), request)


@router.patch("/cards/{card_id}", response_model=CardOut)
async def update_card(card_id: uuid.UUID, body: CardUpdate, request: Request,
                      profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    card = await _owned_card(session, profile.id, card_id, lock=True)
    if body.version != card.version:
        raise conflict("card", (await _card_out(session, card, request)).model_dump(mode="json"))
    if body.doc is not None:
        doc = validate_doc(body.doc)
        await _check_assets(session, profile.id, asset_ids(doc))
        card.doc = doc.model_dump(mode="json")
    if body.title is not None:
        card.title = body.title.strip()
    if "greeting_id" in body.model_fields_set:
        await _check_greeting(session, profile.id, body.greeting_id)
        card.greeting_id = body.greeting_id
    bump(card)
    await session.commit()
    return await _card_out(session, card, request)


@router.delete("/cards/{card_id}", status_code=204)
async def delete_card(card_id: uuid.UUID, profile: Profile = Depends(current_profile),
                      session: AsyncSession = Depends(get_session)):
    card = await _owned_card(session, profile.id, card_id, lock=True)
    await session.delete(card)
    await session.commit()
    return Response(status_code=204)


@router.post("/cards/assets", response_model=CardAssetOut, status_code=201)
async def upload_card_image(request: Request, file: UploadFile = File(...), profile: Profile = Depends(current_profile),
                            session: AsyncSession = Depends(get_session)):
    """Images are decoded and re-encoded on the server, which drops EXIF/GPS metadata."""
    if (file.content_type or "") not in PHOTO_TYPES:
        raise ApiError(422, "unsupported_file", "Use a JPEG, PNG, WebP or HEIC image.")
    raw = await file.read(MAX_CARD_IMAGE_BYTES + 1)
    if len(raw) > MAX_CARD_IMAGE_BYTES:
        raise ApiError(413, "file_too_large", "Card images can be up to 15 MB.")
    plan = await plan_for(session, profile.id)
    limit = int(plan.limits.get("card_images", 50))
    used = await session.scalar(select(func.count()).select_from(MediaAsset).where(
        MediaAsset.owner_id == profile.id, MediaAsset.kind == "card_image", MediaAsset.deleted_at.is_(None))) or 0
    if used >= limit:
        raise ApiError(409, "card_image_limit_reached",
                       f"Your plan includes {limit} card images. Remove some from your cards to add more.")
    photo = process_photo(raw)
    asset_id = uuid.uuid4()
    path = f"{profile.id}/cards/{asset_id}"
    store = get_media_store(CARD_BUCKET)
    await store.put(path, photo.data, photo.mime_type)
    asset = MediaAsset(id=asset_id, owner_id=profile.id, kind="card_image", mime_type=photo.mime_type,
                       size_bytes=len(photo.data), storage_path=path, width=photo.width, height=photo.height,
                       created_at=utcnow())
    session.add(asset)
    await session.commit()
    return CardAssetOut(id=asset.id, url=await store.signed_url(path, str(request.base_url)), width=asset.width,
                        height=asset.height, mime_type=asset.mime_type)


@router.get("/cards/assets/{asset_id}", response_model=CardAssetOut)
async def get_card_image(asset_id: uuid.UUID, request: Request, profile: Profile = Depends(current_profile),
                         session: AsyncSession = Depends(get_session)):
    asset = await session.get(MediaAsset, asset_id)
    if asset is None or asset.owner_id != profile.id or asset.deleted_at is not None:
        raise ApiError(404, "not_found", "Image not found.")
    url = await get_media_store(CARD_BUCKET).signed_url(asset.storage_path, str(request.base_url))
    return CardAssetOut(id=asset.id, url=url, width=asset.width, height=asset.height, mime_type=asset.mime_type)
