"""Public surprise pages and gifts (spec §23, §27): no account needed, nothing private exposed.

Every response is built from what the owner published. Password attempts, messages and RSVPs are rate
limited per (salted, hashed) client address. Counts are anonymous, opt-in by the owner, and skipped when
the browser sends Global Privacy Control or Do Not Track.
"""

from __future__ import annotations

import re
import uuid

from fastapi import APIRouter, Depends, File, Form, Header, Query, Request, Response, UploadFile
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.core.errors import ApiError
from app.models import DigitalGift, MediaAsset, Profile, SurpriseContribution, SurprisePage, VoiceGreeting, utcnow
from app.schemas.celebrations import (
    PublicContributionIn, PublicContributionOut, PublicEventIn, PublicGiftOut, PublicMomentMeta, PublicMomentOut,
    PublicTogetherOut, PublicUnlockIn, PublicUnlockOut,
)
from app.services import moments as svc
from app.services.media import get_media_store
from app.services.moments_doc import INTERACTIVE_INPUT, MomentDoc, validate_doc

router = APIRouter(prefix="/public", tags=["public"])
NO_INDEX = {"X-Robots-Tag": "noindex, nofollow", "Cache-Control": "private, no-store"}
_CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")


def _clean(text: str) -> str:
    return _CONTROL.sub("", text).strip()


def _headers(response: Response) -> None:
    response.headers.update(NO_INDEX)


async def _owner_active(session: AsyncSession, owner_id: uuid.UUID) -> bool:
    owner = await session.get(Profile, owner_id)
    return owner is not None and getattr(owner, "deleted_at", None) is None


async def _open_payload(session: AsyncSession, page: SurprisePage, request: Request, preview: bool) -> PublicMomentOut:
    doc_src = page.doc if preview else page.published_doc
    doc = validate_doc(doc_src)
    if preview:
        doc = MomentDoc(components=[c for c in doc.components if not c.hidden])
    return PublicMomentOut(
        state="open", title=page.title if preview else (page.share_title or "A surprise for you"), theme=page.theme,
        doc=doc.model_dump(mode="json"),
        media=await svc.media_urls(session, page.owner_id, doc, str(request.base_url)),
        wall=await svc.approved_wall(session, page.id, str(request.base_url)), analytics_notice=page.analytics_enabled and not preview,
        preview=preview)


@router.get("/s/{slug}", response_model=PublicMomentOut)
async def view_page(slug: str, request: Request, response: Response,
                    access: str | None = Header(default=None, alias="X-Moment-Access"),
                    session: AsyncSession = Depends(get_session)):
    _headers(response)
    page = await svc.find_public(session, slug)
    if not await _owner_active(session, page.owner_id):
        raise ApiError(404, "not_found", "This surprise isn't available.")
    title = page.share_title or "A surprise for you"
    state = svc.public_state(page, access)
    if state == "expired":
        raise ApiError(410, "expired", "This surprise has ended.")
    if state == "locked":
        return PublicMomentOut(state="locked", title=title, theme=page.theme, unlock_at=page.unlock_at)
    if state == "password":
        return PublicMomentOut(state="password", title=title, theme=page.theme)
    return await _open_payload(session, page, request, preview=False)


@router.get("/s/{slug}/meta", response_model=PublicMomentMeta)
async def page_meta(slug: str, response: Response, session: AsyncSession = Depends(get_session)):
    """For link previews: only the title and description the owner chose (defaults reveal nothing)."""
    _headers(response)
    try:
        page = await svc.find_public(session, slug)
    except ApiError:
        return PublicMomentMeta(title="LLUVIA", description="Let love rain.")
    return PublicMomentMeta(title=page.share_title or "A surprise for you",
                            description=page.share_description or "Someone made you something special on LLUVIA.")


@router.post("/s/{slug}/unlock", response_model=PublicUnlockOut)
async def unlock(slug: str, body: PublicUnlockIn, request: Request, response: Response,
                 session: AsyncSession = Depends(get_session)):
    _headers(response)
    page = await svc.find_public(session, slug)
    await svc.rate_limit(session, f"unlock:{page.id}:{svc.client_key(request)}", 8, 15 * 60,
                         "Too many tries. Wait a few minutes and try again.")
    await session.commit()  # count the attempt even if it fails
    if not page.password_hash or not svc.check_password(body.password, page.password_hash):
        raise ApiError(401, "wrong_password", "That password isn't right.")
    return PublicUnlockOut(access_token=svc.access_token(page))


@router.post("/s/{slug}/events", status_code=204)
async def record_event(slug: str, body: PublicEventIn, request: Request,
                       access: str | None = Header(default=None, alias="X-Moment-Access"),
                       session: AsyncSession = Depends(get_session)):
    page = await svc.find_public(session, slug)
    if page.analytics_enabled and not svc.tracking_refused(request) and svc.public_state(page, access) == "open":
        try:
            await svc.rate_limit(session, f"event:{page.id}:{svc.client_key(request)}", 60, 3600, "Slow down.")
        except ApiError:
            return Response(status_code=204, headers=NO_INDEX)
        await svc.count_event(session, page, body.kind)
        await session.commit()
    return Response(status_code=204, headers=NO_INDEX)


@router.post("/s/{slug}/contributions", response_model=PublicContributionOut, status_code=201)
async def contribute(slug: str, body: PublicContributionIn, request: Request, response: Response,
                     access: str | None = Header(default=None, alias="X-Moment-Access"),
                     session: AsyncSession = Depends(get_session)):
    _headers(response)
    page = await svc.find_public(session, slug)
    if svc.public_state(page, access) != "open":
        raise ApiError(403, "not_open", "This surprise isn't open.")
    doc = validate_doc(page.published_doc)
    comp = next((c for c in doc.components if c.id == body.component_id and c.type in INTERACTIVE_INPUT), None)
    if comp is None:
        raise ApiError(404, "not_found", "That section doesn't accept messages.")
    if body.website:  # honeypot filled in: accept quietly, store nothing
        return PublicContributionOut(status="pending", message="Thank you!")
    kind = INTERACTIVE_INPUT[comp.type]
    name, message = _clean(body.name), _clean(body.message)
    if not name:
        raise ApiError(422, "validation_failed", "Add your name.")
    if kind == "wall" and not message:
        raise ApiError(422, "validation_failed", "Write a message.")
    if kind == "rsvp":
        if body.rsvp_response is None:
            raise ApiError(422, "validation_failed", "Choose yes, no or maybe.")
        if comp.deadline and utcnow().date() > comp.deadline:
            raise ApiError(409, "rsvp_closed", "RSVPs for this invitation have closed.")
        guests = body.guests if comp.ask_guests else None
        if guests is not None and guests > comp.max_guests:
            raise ApiError(422, "validation_failed", f"You can bring up to {comp.max_guests} guests.")
    await svc.rate_limit(session, f"contrib:{page.id}:{svc.client_key(request)}", 5, 3600,
                         "You've sent several messages already. Try again later.")
    total = await session.scalar(select(func.count()).select_from(SurpriseContribution).where(
        SurpriseContribution.page_id == page.id)) or 0
    if total >= svc.MAX_CONTRIBUTIONS_PER_PAGE:
        raise ApiError(409, "full", "This page isn't accepting more messages.")
    session.add(SurpriseContribution(
        page_id=page.id, owner_id=page.owner_id, component_id=comp.id, kind=kind, name=name[:60],
        message=message[:500], rsvp_response=body.rsvp_response if kind == "rsvp" else None,
        guests=(body.guests if comp.ask_guests else None) if kind == "rsvp" else None,
        status="received" if kind == "rsvp" else "pending"))
    await session.commit()
    if kind == "rsvp":
        return PublicContributionOut(status="received", message="Thanks — your reply was sent.")
    return PublicContributionOut(status="pending", message="Thanks! Your message will appear once it's approved.")


@router.get("/moments/preview", response_model=PublicMomentOut)
async def preview(request: Request, response: Response, t: str = Query(min_length=10, max_length=600),
                  session: AsyncSession = Depends(get_session)):
    """The owner's draft, through a 30-minute signed link (for previewing on another device)."""
    _headers(response)
    page_id = svc.preview_page_id(t)
    page = await session.get(SurprisePage, page_id) if page_id else None
    if page is None or page.deleted_at is not None:
        raise ApiError(404, "not_found", "This preview link has expired. Make a new one from the editor.")
    return await _open_payload(session, page, request, preview=True)


# ---------------------------------------------------------------------------
# Digital gifts
# ---------------------------------------------------------------------------
async def _public_gift(session: AsyncSession, slug: str) -> DigitalGift:
    gift = None
    if 16 <= len(slug) <= 40:
        gift = await session.scalar(select(DigitalGift).where(DigitalGift.public_slug == slug))
    if (gift is None or gift.deleted_at is not None or gift.taken_down_at is not None
            or not await _owner_active(session, gift.owner_id)):
        raise ApiError(404, "not_found", "This gift isn't available.")
    return gift


@router.get("/g/{slug}", response_model=PublicGiftOut)
async def view_gift(slug: str, request: Request, response: Response, session: AsyncSession = Depends(get_session)):
    _headers(response)
    gift = await _public_gift(session, slug)
    base = dict(kind=gift.kind, style=gift.style, recipient_name=gift.recipient_name, sender_name=gift.sender_name)
    if gift.reveal_at and gift.reveal_at > utcnow():
        return PublicGiftOut(state="locked", reveal_at=gift.reveal_at, **base)
    store = None
    photo_url = audio_url = None
    if gift.photo_asset_id:
        asset = await session.get(MediaAsset, gift.photo_asset_id)
        if asset and asset.deleted_at is None and asset.owner_id == gift.owner_id:
            store = get_media_store(svc.CELEBRATION_BUCKET)
            photo_url = await store.signed_url(asset.storage_path, str(request.base_url))
    if gift.voice_greeting_id:
        clip = await session.get(VoiceGreeting, gift.voice_greeting_id)
        asset = await session.get(MediaAsset, clip.asset_id) if clip and clip.asset_id and not clip.deleted_at else None
        if asset and asset.deleted_at is None and asset.owner_id == gift.owner_id:
            store = store or get_media_store(svc.CELEBRATION_BUCKET)
            audio_url = await store.signed_url(asset.storage_path, str(request.base_url))
    return PublicGiftOut(state="open", message=gift.message, photo_url=photo_url, audio_url=audio_url, **base)


@router.post("/g/{slug}/opened", status_code=204)
async def gift_opened(slug: str, request: Request, session: AsyncSession = Depends(get_session)):
    """Lets the sender see that the gift was opened (the page tells the recipient). Skipped under GPC/DNT."""
    gift = await _public_gift(session, slug)
    if gift.opened_at is None and not svc.tracking_refused(request) and not (gift.reveal_at and gift.reveal_at > utcnow()):
        gift.opened_at = utcnow()
        await session.commit()
    return Response(status_code=204, headers=NO_INDEX)


# ---------------------------------------------------------------------------
# Together (Phase 8): people the owner invited add messages and photos. Nothing appears until the owner
# approves it. Works while the page is still a draft, so a group surprise can be built before it's shared.
# ---------------------------------------------------------------------------
async def _invite(session: AsyncSession, token: str):
    from app.models import CollaborationInvite
    inv = None
    if 20 <= len(token) <= 80:
        inv = await session.scalar(select(CollaborationInvite).where(CollaborationInvite.token_hash == svc.invite_hash(token)))
    if inv is None or inv.revoked_at is not None or inv.expires_at <= utcnow() or inv.uses >= inv.max_uses:
        raise ApiError(404, "not_found", "This invitation isn't valid any more. Ask the person who sent it for a new link.")
    page = await session.get(SurprisePage, inv.page_id)
    if (page is None or page.deleted_at is not None or page.taken_down_at is not None
            or not await _owner_active(session, page.owner_id)):
        raise ApiError(404, "not_found", "This invitation isn't valid any more.")
    return inv, page


def _together_section(page: SurprisePage):
    doc = validate_doc(page.doc)
    return next((c for c in doc.components if c.type == "together"), None)


@router.get("/together/{token}", response_model=PublicTogetherOut)
async def together_info(token: str, response: Response, session: AsyncSession = Depends(get_session)):
    _headers(response)
    inv, page = await _invite(session, token)
    owner = await session.get(Profile, page.owner_id)
    sec = _together_section(page)
    return PublicTogetherOut(page_title=page.share_title or "A surprise", section_title=sec.title if sec else "From all of us",
                             prompt=sec.prompt if sec else "", from_name=(owner.display_name or "").split(" ")[0] if owner else "")


@router.post("/together/{token}", response_model=PublicContributionOut, status_code=201)
async def together_contribute(token: str, request: Request, response: Response,
                              name: str = Form(min_length=1, max_length=60), message: str = Form(default="", max_length=500),
                              website: str = Form(default="", max_length=200), file: UploadFile | None = File(default=None),
                              session: AsyncSession = Depends(get_session)):
    from app.api.v1.moments import MAX_PHOTO_BYTES, media_count
    from app.services.media import PHOTO_TYPES, process_photo
    _headers(response)
    inv, page = await _invite(session, token)
    if website:  # honeypot
        return PublicContributionOut(status="pending", message="Thank you!")
    name, message = _clean(name), _clean(message)
    if not name or (not message and file is None):
        raise ApiError(422, "validation_failed", "Add your name and a message or a photo.")
    await svc.rate_limit(session, f"together:{page.id}:{svc.client_key(request)}", 6, 3600,
                         "You've added several things already. Try again later.")
    total = await session.scalar(select(func.count()).select_from(SurpriseContribution).where(
        SurpriseContribution.page_id == page.id)) or 0
    if total >= svc.MAX_CONTRIBUTIONS_PER_PAGE:
        raise ApiError(409, "full", "This page isn't accepting more.")
    asset_id = None
    if file is not None:
        if (file.content_type or "") not in PHOTO_TYPES:
            raise ApiError(422, "unsupported_file", "Use a JPEG, PNG, WebP or HEIC photo.")
        raw = await file.read(MAX_PHOTO_BYTES + 1)
        if len(raw) > MAX_PHOTO_BYTES:
            raise ApiError(413, "file_too_large", "Photos can be up to 15 MB.")
        used, limit = await media_count(session, page.owner_id)
        if used >= limit:
            raise ApiError(409, "media_limit_reached", "This page can't take more photos right now. You can still send a message.")
        photo = process_photo(raw)  # re-encoded: location and camera details removed
        asset_id = uuid.uuid4()
        path = f"{page.owner_id}/celebrations/{asset_id}"
        await get_media_store(svc.CELEBRATION_BUCKET).put(path, photo.data, photo.mime_type)
        session.add(MediaAsset(id=asset_id, owner_id=page.owner_id, kind="celebration_image", mime_type=photo.mime_type,
                               size_bytes=len(photo.data), storage_path=path, width=photo.width, height=photo.height,
                               created_at=utcnow()))
    sec = _together_section(page)
    session.add(SurpriseContribution(page_id=page.id, owner_id=page.owner_id, component_id=sec.id if sec else "together",
                                     kind="together", name=name[:60], message=message[:500], status="pending",
                                     asset_id=asset_id, invite_id=inv.id))
    inv.uses += 1
    await session.commit()
    return PublicContributionOut(status="pending", message="Thank you! It'll appear once it's approved.")



# ---------------------------------------------------------------------------
# Abuse reports (Phase 9): anyone with a public link can report it. Reports go to LLUVIA's staff, not the owner.
# ---------------------------------------------------------------------------
from pydantic import BaseModel as _BM, Field as _F  # noqa: E402


class ReportIn(_BM):
    target_type: str = _F(pattern="^(surprise_page|gift|capsule|together)$")
    ref: str = _F(min_length=10, max_length=80)  # the link's slug (or the Together invite token)
    reason: str = _F(pattern="^(harassment|hate|sexual|violence|spam|impersonation|privacy|illegal|other)$")
    details: str = _F(default="", max_length=1000)
    contact: str = _F(default="", max_length=200)
    website: str = _F(default="", max_length=200)  # honeypot


@router.post("/reports", status_code=201)
async def report(body: ReportIn, request: Request, response: Response, session: AsyncSession = Depends(get_session)):
    from app.models import AbuseReport, CollaborationInvite, FeatureFlag, TimeCapsule
    _headers(response)
    flag = await session.get(FeatureFlag, "public_reports")
    if flag is not None and not flag.enabled:
        raise ApiError(503, "reports_unavailable", "Reporting is temporarily unavailable. Please try again later.")
    if body.website:
        return {"ok": True}
    await svc.rate_limit(session, f"report:{svc.client_key(request)}", 5, 3600, "You've sent several reports. Try again later.")
    target = None
    if body.target_type == "surprise_page":
        target = await session.scalar(select(SurprisePage).where(SurprisePage.public_slug == body.ref))
    elif body.target_type == "gift":
        target = await session.scalar(select(DigitalGift).where(DigitalGift.public_slug == body.ref))
    elif body.target_type == "capsule":
        target = await session.scalar(select(TimeCapsule).where(TimeCapsule.public_slug == body.ref))
    else:
        inv = await session.scalar(select(CollaborationInvite).where(CollaborationInvite.token_hash == svc.invite_hash(body.ref)))
        target = await session.get(SurprisePage, inv.page_id) if inv else None
    if target is None:
        raise ApiError(404, "not_found", "We couldn't find that link.")
    session.add(AbuseReport(target_type=body.target_type, target_id=target.id, owner_id=target.owner_id, reason=body.reason,
                            details=_clean(body.details)[:1000], contact=_clean(body.contact)[:200] or None))
    await session.commit()
    return {"ok": True, "message": "Thank you. LLUVIA's team will review this. The person who made it isn't told who reported it."}
