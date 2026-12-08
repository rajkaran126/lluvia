"""Unauthenticated endpoints for message recipients (spec §26): unsubscribe and WhatsApp consent.

They reveal as little as possible — the sender's first name and a masked address — and every token is
unguessable (consent) or HMAC-signed (unsubscribe). Nothing here exposes diary or account data.
"""

import hashlib
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import Profile, RecipientConsent, ScheduledJob, utcnow
from app.schemas.wishes import PublicConsentDecision, PublicConsentOut, UnsubscribeIn, UnsubscribeOut
from app.services import channels

router = APIRouter(prefix="/public", tags=["public"])


@router.get("/unsubscribe", response_model=UnsubscribeOut)
async def unsubscribe_info(t: str = Query(min_length=10, max_length=600), session: AsyncSession = Depends(get_session)):
    parsed = channels.verify_unsubscribe(t)
    if parsed is None:
        raise ApiError(404, "invalid_link", "This link isn't valid.")
    channel, address = parsed
    return UnsubscribeOut(channel=channel, address_hint=channels.mask_address(channel, address),
                          unsubscribed=await channels.is_opted_out(session, channel, address))


async def _unsubscribe(session: AsyncSession, token: str) -> UnsubscribeOut:
    parsed = channels.verify_unsubscribe(token)
    if parsed is None:
        raise ApiError(404, "invalid_link", "This link isn't valid.")
    channel, address = parsed
    await channels.opt_out(session, channel, address, "unsubscribe_link")
    await session.commit()
    return UnsubscribeOut(channel=channel, address_hint=channels.mask_address(channel, address), unsubscribed=True)


@router.post("/unsubscribe", response_model=UnsubscribeOut)
async def unsubscribe(body: UnsubscribeIn | None = None, t: str | None = Query(default=None, max_length=600),
                      session: AsyncSession = Depends(get_session)):
    """Body {token} from the web page, or ?t= for RFC 8058 one-click (List-Unsubscribe-Post)."""
    token = (body.token if body else None) or t
    if not token:
        raise ApiError(422, "validation_failed", "Missing link token.")
    return await _unsubscribe(session, token)


async def _consent(session: AsyncSession, token: str) -> RecipientConsent:
    consent = await session.scalar(select(RecipientConsent).where(
        RecipientConsent.token_hash == hashlib.sha256(token.encode()).hexdigest()))
    if consent is None:
        raise ApiError(404, "invalid_link", "This link isn't valid any more. Ask for a new one.")
    return consent


def consent_code(consent: RecipientConsent) -> str:
    return consent.token_hash[:8].upper()


def _confirm_by_message() -> bool:
    """With a real WhatsApp sender, consent must come from the recipient's own number. Clicking a link proves
    nothing (the sender could click it), so the page only works in the development simulation."""
    settings = get_settings()
    return settings.whatsapp_configured or not settings.is_dev


async def _public_out(session: AsyncSession, consent: RecipientConsent) -> PublicConsentOut:
    owner = await session.get(Profile, consent.owner_id)
    first = ((owner.display_name if owner else "") or "Someone").split()[0]
    expired = consent.status == "pending" and _aware(consent.expires_at) < utcnow()
    by_message = _confirm_by_message()
    settings = get_settings()
    code = consent_code(consent) if by_message and consent.status != "granted" else None
    link = (f"https://wa.me/{settings.whatsapp_business_number}?text={quote(f'JOIN {code}')}"
            if code and settings.whatsapp_business_number else None)
    return PublicConsentOut(sender_name=first, channel=consent.channel,
                            phone_hint=channels.mask_address("whatsapp", consent.address), status=consent.status,
                            expired=expired, business_sender="LLUVIA",
                            confirm_method="whatsapp_message" if by_message else "page", code=code,
                            whatsapp_link=link)


def _aware(dt):
    from datetime import UTC
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


@router.get("/consents/{token}", response_model=PublicConsentOut)
async def consent_info(token: str, session: AsyncSession = Depends(get_session)):
    return await _public_out(session, await _consent(session, token))


@router.post("/consents/{token}", response_model=PublicConsentOut)
async def consent_decide(token: str, body: PublicConsentDecision, session: AsyncSession = Depends(get_session)):
    consent = await _consent(session, token)
    now = utcnow()
    if body.decision == "grant":
        if consent.status == "pending" and _aware(consent.expires_at) < now:
            raise ApiError(410, "link_expired", "This link has expired. Ask them to send a new one.")
        if _confirm_by_message():
            raise ApiError(409, "confirm_on_whatsapp",
                           "To agree, send the code shown on this page to LLUVIA on WhatsApp from your own number.")
        consent.status = "granted"  # development simulation
    else:
        consent.status = "declined" if body.decision == "decline" and consent.status == "pending" else "revoked"
        # Stop anything already scheduled from this sender to this number.
        await session.execute(update(ScheduledJob).where(
            ScheduledJob.owner_id == consent.owner_id, ScheduledJob.channel == "whatsapp",
            ScheduledJob.recipient_address == consent.address,
            ScheduledJob.status.in_(("scheduled", "approval_required", "queued")))
            .values(status="cancelled", next_run_at=None, cancelled_at=now))
    consent.responded_at, consent.updated_at = now, now
    await session.commit()
    return await _public_out(session, consent)


@router.get("/ping", include_in_schema=False)
async def ping():
    return Response(status_code=204)
