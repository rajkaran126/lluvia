"""Moments: surprise websites (spec §23) — the owner's side. Public viewing lives in public_moments.py."""

from __future__ import annotations

import secrets
import uuid
from datetime import date, timedelta

from fastapi import APIRouter, Depends, File, Query, Request, Response, UploadFile
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile
from app.core.config import get_settings
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import (
    AuditLog, CollaborationInvite, Contact, MediaAsset, Profile, SurpriseContribution, SurpriseEvent, SurprisePage, utcnow,
)
from app.schemas import UsageMeter
from app.schemas.celebrations import (
    ContributionOut, ContributionUpdate, InviteIn, InviteOut, MomentAssetOut, MomentCreate, MomentLinkOut, MomentOut, MomentPassword,
    MomentPublishOut, MomentStatsOut, MomentsStatusOut, MomentSummary, MomentTemplateOut, MomentUpdate,
)
from app.services import moments as svc
from app.services.circle import bump, conflict
from app.services.media import PHOTO_TYPES, get_media_store, process_photo
from app.services.memories import check_contact
from app.services.moment_templates import BY_KEY, TEMPLATES, instantiate
from app.services.moments_doc import publish_problems, published, validate_doc
from app.services.usage import charge, has_feature, meter_usage, plan_for

router = APIRouter(tags=["moments"])
MAX_PAGES = 200
MAX_PHOTO_BYTES = 15 * 1024 * 1024


async def _owned(session: AsyncSession, owner_id: uuid.UUID, page_id: uuid.UUID) -> SurprisePage:
    page = await session.get(SurprisePage, page_id)
    if page is None or page.owner_id != owner_id or page.deleted_at is not None:
        raise ApiError(404, "not_found", "That surprise page doesn't exist.")
    return page


async def media_count(session: AsyncSession, owner_id: uuid.UUID) -> tuple[int, int]:
    plan = await plan_for(session, owner_id)
    used = await session.scalar(select(func.count()).select_from(MediaAsset).where(
        MediaAsset.owner_id == owner_id, MediaAsset.kind.in_(("celebration_image", "audio", "video")),
        MediaAsset.deleted_at.is_(None))) or 0
    return int(used), int(plan.limits.get("celebration_media", 30))


async def _summary_bits(session: AsyncSession, page: SurprisePage) -> dict:
    contact_name = None
    if page.contact_id:
        c = await session.get(Contact, page.contact_id)
        contact_name = c.display_name if c and c.deleted_at is None else None
    counts = dict((await session.execute(
        select(SurpriseContribution.status, func.count()).where(SurpriseContribution.page_id == page.id)
        .group_by(SurpriseContribution.status))).all())
    return dict(id=page.id, title=page.title, template_key=page.template_key, theme=page.theme, status=page.status,
                contact_id=page.contact_id, contact_name=contact_name,
                public_url=svc.public_url(page.public_slug) if page.status == "published" else None,
                has_password=bool(page.password_hash), unlock_at=page.unlock_at, expires_at=page.expires_at,
                pending_messages=int(counts.get("pending", 0)), rsvps=int(counts.get("received", 0)),
                section_count=len(page.doc.get("components", [])), updated_at=page.updated_at,
                published_at=page.published_at)


async def _out(session: AsyncSession, page: SurprisePage, request: Request) -> MomentOut:
    doc = validate_doc(page.doc)
    return MomentOut(
        **await _summary_bits(session, page), version=page.version, doc=page.doc, published_doc=page.published_doc,
        has_unpublished_changes=page.status == "published"
        and published(doc).model_dump(mode="json") != page.published_doc,
        share_title=page.share_title, share_description=page.share_description,
        analytics_enabled=page.analytics_enabled,
        media=await svc.media_urls(session, page.owner_id, doc, str(request.base_url)),
        publish_problems=publish_problems(doc))


def _template_out(t, premium_ok: bool) -> MomentTemplateOut:
    return MomentTemplateOut(key=t.key, name=t.name, category=t.category, description=t.description, theme=t.theme,
                             premium=t.premium, available=premium_ok or not t.premium,
                             sections=[c["type"] for c in t.components])


@router.get("/moments/status", response_model=MomentsStatusOut)
async def moments_status(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    used, limit = await meter_usage(session, profile.id, "surprise_pages", date.today())
    m_used, m_limit = await media_count(session, profile.id)
    return MomentsStatusOut(usage=UsageMeter(used=used, limit=limit),
                            premium_templates=await has_feature(session, profile.id, "premium_templates"),
                            media_used=m_used, media_limit=m_limit)


@router.get("/moments/templates", response_model=list[MomentTemplateOut])
async def list_templates(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    premium_ok = await has_feature(session, profile.id, "premium_templates")
    return [_template_out(t, premium_ok) for t in TEMPLATES]


@router.get("/moments", response_model=list[MomentSummary])
async def list_moments(contact_id: uuid.UUID | None = None, profile: Profile = Depends(current_profile),
                       session: AsyncSession = Depends(get_session)):
    q = select(SurprisePage).where(SurprisePage.owner_id == profile.id, SurprisePage.deleted_at.is_(None))
    if contact_id:
        q = q.where(SurprisePage.contact_id == contact_id)
    pages = (await session.scalars(q.order_by(SurprisePage.updated_at.desc()).limit(MAX_PAGES))).all()
    return [MomentSummary(**await _summary_bits(session, p)) for p in pages]


@router.post("/moments", response_model=MomentOut, status_code=201)
async def create_moment(body: MomentCreate, request: Request, profile: Profile = Depends(current_profile),
                        session: AsyncSession = Depends(get_session)):
    template = BY_KEY.get(body.template_key)
    if template is None:
        raise ApiError(404, "not_found", "That template doesn't exist.")
    if template.premium and not await has_feature(session, profile.id, "premium_templates"):
        raise ApiError(403, "plan_required", "This template is part of LLUVIA Plus.")
    contact = await check_contact(session, profile.id, body.contact_id)
    count = await session.scalar(select(func.count()).select_from(SurprisePage).where(
        SurprisePage.owner_id == profile.id, SurprisePage.deleted_at.is_(None))) or 0
    if count >= MAX_PAGES:
        raise ApiError(409, "moment_limit_reached", f"You can keep up to {MAX_PAGES} surprise pages.")
    recipient = (body.recipient_name or (contact.first_name or contact.display_name if contact else "")).strip()[:60]
    sender = (profile.display_name or "").split(" ")[0][:60]
    doc = validate_doc(instantiate(template, recipient, sender))
    title = (body.title or "").strip() or (f"{template.name} for {recipient}" if recipient else template.name)
    page = SurprisePage(owner_id=profile.id, contact_id=contact.id if contact else None, title=title[:80],
                        template_key=template.key, theme=template.theme, doc=doc.model_dump(mode="json"))
    session.add(page)
    await session.commit()
    return await _out(session, page, request)


@router.get("/moments/photos", response_model=list[MomentAssetOut])
async def list_photos(request: Request, profile: Profile = Depends(current_profile),
                      session: AsyncSession = Depends(get_session)):
    """Your celebration photos (newest first), for reusing in pages, capsules and slideshows."""
    rows = (await session.scalars(select(MediaAsset).where(
        MediaAsset.owner_id == profile.id, MediaAsset.kind == "celebration_image", MediaAsset.deleted_at.is_(None))
        .order_by(MediaAsset.created_at.desc()).limit(200))).all()
    store = get_media_store(svc.CELEBRATION_BUCKET)
    return [MomentAssetOut(id=a.id, url=await store.signed_url(a.storage_path, str(request.base_url)), width=a.width,
                           height=a.height) for a in rows]


@router.get("/moments/{page_id}", response_model=MomentOut)
async def get_moment(page_id: uuid.UUID, request: Request, profile: Profile = Depends(current_profile),
                     session: AsyncSession = Depends(get_session)):
    return await _out(session, await _owned(session, profile.id, page_id), request)


@router.patch("/moments/{page_id}", response_model=MomentOut)
async def update_moment(page_id: uuid.UUID, body: MomentUpdate, request: Request,
                        profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    page = await _owned(session, profile.id, page_id)
    if body.version != page.version:
        raise conflict("surprise page", (await _out(session, page, request)).model_dump(mode="json"))
    fields = body.model_fields_set
    if body.doc is not None:
        doc = validate_doc(body.doc)
        await svc.check_media(session, profile.id, doc)
        page.doc = doc.model_dump(mode="json")
    if body.title is not None:
        page.title = body.title.strip()
    if body.theme is not None:
        page.theme = body.theme
    if "contact_id" in fields:
        page.contact_id = (await check_contact(session, profile.id, body.contact_id)).id if body.contact_id else None
    for f in ("share_title", "share_description"):
        if f in fields:
            setattr(page, f, (getattr(body, f) or "").strip() or None)
    if body.analytics_enabled is not None:
        page.analytics_enabled = body.analytics_enabled
    if "unlock_at" in fields:
        page.unlock_at = body.unlock_at
    if "expires_at" in fields:
        page.expires_at = body.expires_at
    if page.expires_at and page.expires_at <= utcnow() and "expires_at" in fields:
        raise ApiError(422, "validation_failed", "Choose an expiry time in the future.")
    if page.unlock_at and page.expires_at and page.expires_at <= page.unlock_at:
        raise ApiError(422, "validation_failed", "The page must open before it expires.")
    bump(page)
    await session.commit()
    return await _out(session, page, request)


@router.post("/moments/{page_id}/password", response_model=MomentOut)
async def set_password(page_id: uuid.UUID, body: MomentPassword, request: Request,
                       profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    """Set, change or remove the page password. Any change signs out everyone who unlocked it."""
    page = await _owned(session, profile.id, page_id)
    page.password_hash = svc.hash_password(body.password) if body.password else None
    page.password_version += 1
    bump(page)
    await session.commit()
    return await _out(session, page, request)


@router.post("/moments/{page_id}/publish", response_model=MomentPublishOut)
async def publish(page_id: uuid.UUID, request: Request, profile: Profile = Depends(current_profile),
                  session: AsyncSession = Depends(get_session)):
    """Publish the current draft. The month's allowance is used the first time a page is published only."""
    owner_id = profile.id
    page = await _owned(session, owner_id, page_id)
    if page.taken_down_at is not None:
        raise ApiError(403, "taken_down", "This page was taken down after a report and can't be published. "
                                          "Contact LLUVIA support if you think this is a mistake.")
    doc = validate_doc(page.doc)
    problems = publish_problems(doc)
    if problems:
        raise ApiError(422, "not_ready", problems[0], {"problems": problems})
    await svc.check_media(session, owner_id, doc)
    today = date.today()
    if page.quota_counted_at is None:
        await charge(session, owner_id, "surprise_pages", f"surprise:{page.id}", "surprise page published", today,
                     limit_message="You've published all the surprise pages your plan includes this month.")
        page.quota_counted_at = utcnow()
    page.published_doc = published(doc).model_dump(mode="json")
    page.public_slug = page.public_slug or svc.new_slug()
    page.status = "published"
    page.published_at = utcnow()
    bump(page)
    await session.commit()
    used, limit = await meter_usage(session, owner_id, "surprise_pages", today)
    return MomentPublishOut(moment=await _out(session, page, request), usage=UsageMeter(used=used, limit=limit))


@router.post("/moments/{page_id}/unpublish", response_model=MomentOut)
async def unpublish(page_id: uuid.UUID, request: Request, profile: Profile = Depends(current_profile),
                    session: AsyncSession = Depends(get_session)):
    page = await _owned(session, profile.id, page_id)
    if page.status == "published":
        page.status = "unpublished"
        bump(page)
        await session.commit()
    return await _out(session, page, request)


@router.post("/moments/{page_id}/revoke-link", response_model=MomentOut)
async def revoke_link(page_id: uuid.UUID, request: Request, profile: Profile = Depends(current_profile),
                      session: AsyncSession = Depends(get_session)):
    """Replace the link. The old one stops working at once; a published page is live at the new one."""
    page = await _owned(session, profile.id, page_id)
    page.public_slug = svc.new_slug() if page.published_doc is not None else None
    page.password_version += 1
    bump(page)
    session.add(AuditLog(actor_id=profile.id, action="moment.link_revoked", target_type="surprise_page",
                         target_id=str(page.id)))
    await session.commit()
    return await _out(session, page, request)


@router.post("/moments/{page_id}/preview-link", response_model=MomentLinkOut)
async def preview_link(page_id: uuid.UUID, profile: Profile = Depends(current_profile),
                       session: AsyncSession = Depends(get_session)):
    """A private 30-minute link to the draft, for previewing on another device."""
    page = await _owned(session, profile.id, page_id)
    token = svc.preview_token(page)
    return MomentLinkOut(url=f"{get_settings().public_web_url.rstrip('/')}/s/preview?t={token}",
                         expires_at=utcnow() + timedelta(seconds=svc.PREVIEW_TOKEN_SECONDS))


@router.delete("/moments/{page_id}", status_code=204)
async def delete_moment(page_id: uuid.UUID, profile: Profile = Depends(current_profile),
                        session: AsyncSession = Depends(get_session)):
    page = await _owned(session, profile.id, page_id)
    await session.delete(page)  # contributions and counts go with it
    await session.commit()
    return Response(status_code=204)


# --- Responses ----------------------------------------------------------------------------------
@router.get("/moments/{page_id}/contributions", response_model=list[ContributionOut])
async def list_contributions(page_id: uuid.UUID, request: Request,
                             kind: str | None = Query(default=None, pattern="^(wall|rsvp|together)$"),
                             profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    await _owned(session, profile.id, page_id)
    q = select(SurpriseContribution).where(SurpriseContribution.page_id == page_id)
    if kind:
        q = q.where(SurpriseContribution.kind == kind)
    rows = (await session.scalars(q.order_by(SurpriseContribution.created_at.desc()).limit(500))).all()
    out = []
    for r in rows:
        c = ContributionOut.model_validate(r, from_attributes=True)
        if r.asset_id:
            a = await session.get(MediaAsset, r.asset_id)
            if a is not None and a.deleted_at is None:
                c.photo_url = await get_media_store(svc.CELEBRATION_BUCKET).signed_url(a.storage_path, str(request.base_url))
        out.append(c)
    return out


async def _owned_contribution(session: AsyncSession, owner_id: uuid.UUID, cid: uuid.UUID) -> SurpriseContribution:
    row = await session.get(SurpriseContribution, cid)
    if row is None or row.owner_id != owner_id:
        raise ApiError(404, "not_found", "That message doesn't exist.")
    return row


@router.patch("/moments/contributions/{cid}", response_model=ContributionOut)
async def moderate(cid: uuid.UUID, body: ContributionUpdate, profile: Profile = Depends(current_profile),
                   session: AsyncSession = Depends(get_session)):
    row = await _owned_contribution(session, profile.id, cid)
    if row.kind not in ("wall", "together"):
        raise ApiError(422, "validation_failed", "RSVPs are private and are never shown on the page.")
    row.status = body.status
    await session.commit()
    return ContributionOut.model_validate(row, from_attributes=True)


@router.delete("/moments/contributions/{cid}", status_code=204)
async def delete_contribution(cid: uuid.UUID, profile: Profile = Depends(current_profile),
                              session: AsyncSession = Depends(get_session)):
    await session.delete(await _owned_contribution(session, profile.id, cid))
    await session.commit()
    return Response(status_code=204)


@router.get("/moments/{page_id}/stats", response_model=MomentStatsOut)
async def stats(page_id: uuid.UUID, profile: Profile = Depends(current_profile),
                session: AsyncSession = Depends(get_session)):
    page = await _owned(session, profile.id, page_id)
    since = date.today() - timedelta(days=30)
    rows = (await session.scalars(select(SurpriseEvent).where(
        SurpriseEvent.page_id == page.id, SurpriseEvent.day >= since).order_by(SurpriseEvent.day))).all()
    totals: dict[str, int] = {}
    days: dict[str, dict] = {}
    for r in rows:
        totals[r.kind] = totals.get(r.kind, 0) + r.count
        days.setdefault(r.day.isoformat(), {"day": r.day.isoformat()})[r.kind] = r.count
    return MomentStatsOut(enabled=page.analytics_enabled, totals=totals, days=list(days.values()))


# --- Photos for pages and gifts -----------------------------------------------------------------
@router.post("/moments/photos", response_model=MomentAssetOut, status_code=201)
async def upload_photo(request: Request, file: UploadFile = File(...), profile: Profile = Depends(current_profile),
                       session: AsyncSession = Depends(get_session)):
    """Photos are decoded and re-encoded on the server, which removes location and camera metadata."""
    if (file.content_type or "") not in PHOTO_TYPES:
        raise ApiError(422, "unsupported_file", "Use a JPEG, PNG, WebP or HEIC image.")
    raw = await file.read(MAX_PHOTO_BYTES + 1)
    if len(raw) > MAX_PHOTO_BYTES:
        raise ApiError(413, "file_too_large", "Photos can be up to 15 MB.")
    used, limit = await media_count(session, profile.id)
    if used >= limit:
        raise ApiError(409, "media_limit_reached",
                       f"Your plan includes {limit} photos and recordings for celebrations. Delete some to add more.")
    photo = process_photo(raw)
    asset_id = uuid.uuid4()
    path = f"{profile.id}/celebrations/{asset_id}"
    store = get_media_store(svc.CELEBRATION_BUCKET)
    await store.put(path, photo.data, photo.mime_type)
    session.add(MediaAsset(id=asset_id, owner_id=profile.id, kind="celebration_image", mime_type=photo.mime_type,
                           size_bytes=len(photo.data), storage_path=path, width=photo.width, height=photo.height,
                           created_at=utcnow()))
    await session.commit()
    return MomentAssetOut(id=asset_id, url=await store.signed_url(path, str(request.base_url)), width=photo.width,
                          height=photo.height)


@router.delete("/moments/photos/{asset_id}", status_code=204)
async def delete_photo(asset_id: uuid.UUID, profile: Profile = Depends(current_profile),
                       session: AsyncSession = Depends(get_session)):
    asset = await session.get(MediaAsset, asset_id)
    if asset is None or asset.owner_id != profile.id or asset.kind != "celebration_image" or asset.deleted_at:
        raise ApiError(404, "not_found", "That photo doesn't exist.")
    asset.deleted_at = utcnow()
    await get_media_store(svc.CELEBRATION_BUCKET).delete([asset.storage_path])
    await session.commit()
    return Response(status_code=204)



# --- Together: invite people to add messages and photos ----------------------------------------
@router.get("/moments/{page_id}/invites", response_model=list[InviteOut])
async def list_invites(page_id: uuid.UUID, profile: Profile = Depends(current_profile),
                       session: AsyncSession = Depends(get_session)):
    await _owned(session, profile.id, page_id)
    rows = (await session.scalars(select(CollaborationInvite).where(CollaborationInvite.page_id == page_id)
                                  .order_by(CollaborationInvite.created_at.desc()))).all()
    return [InviteOut(id=i.id, label=i.label, uses=i.uses, max_uses=i.max_uses, expires_at=i.expires_at,
                      revoked=i.revoked_at is not None) for i in rows]


@router.post("/moments/{page_id}/invites", response_model=InviteOut, status_code=201)
async def create_invite(page_id: uuid.UUID, body: InviteIn, profile: Profile = Depends(current_profile),
                        session: AsyncSession = Depends(get_session)):
    """A link for chosen people to add to the page. The link is shown once; only its hash is stored."""
    owner = profile.id
    if not await has_feature(session, owner, "together"):
        raise ApiError(403, "plan_required", "Inviting people to add to a page is part of LLUVIA Plus.")
    page = await _owned(session, owner, page_id)
    limit = int((await plan_for(session, owner)).limits.get("together_invites", 0))
    active = await session.scalar(select(func.count()).select_from(CollaborationInvite).where(
        CollaborationInvite.owner_id == owner, CollaborationInvite.revoked_at.is_(None),
        CollaborationInvite.expires_at > utcnow())) or 0
    if active >= limit:
        raise ApiError(409, "invite_limit_reached", f"You can have {limit} active invite links. Revoke one first.")
    token = secrets.token_urlsafe(24)
    inv = CollaborationInvite(page_id=page.id, owner_id=owner, token_hash=svc.invite_hash(token),
                              label=body.label.strip(), max_uses=body.max_uses,
                              expires_at=utcnow() + timedelta(days=body.days_valid))
    session.add(inv)
    await session.commit()
    return InviteOut(id=inv.id, label=inv.label, uses=0, max_uses=inv.max_uses, expires_at=inv.expires_at, revoked=False,
                     url=f"{get_settings().public_web_url.rstrip('/')}/together/{token}")


@router.delete("/moments/{page_id}/invites/{invite_id}", status_code=204)
async def revoke_invite(page_id: uuid.UUID, invite_id: uuid.UUID, profile: Profile = Depends(current_profile),
                        session: AsyncSession = Depends(get_session)):
    await _owned(session, profile.id, page_id)
    inv = await session.get(CollaborationInvite, invite_id)
    if inv is None or inv.page_id != page_id:
        raise ApiError(404, "not_found", "That invite doesn't exist.")
    inv.revoked_at = inv.revoked_at or utcnow()
    await session.commit()
    return Response(status_code=204)
