"""Moments: surprise websites (spec §23) — sharing, access control and public rendering data.

Public access rules, in order:
  1. Unknown slug, deleted, never published or unpublished page → 404 (no hint that it ever existed).
  2. Past `expires_at` → "expired".
  3. Before `unlock_at` → "locked" with the unlock time only (no content).
  4. Password set and no valid access token → "password" (no content). Tokens are HMAC-signed, carry the
     page ID and password version (changing the password signs everyone out) and last 24 hours.
  5. Otherwise the published document, signed URLs for the media it references and approved wall messages.

Nothing about the owner's contacts, diary or memories is reachable: the public payload is built only from
the published document, which holds what the owner typed or chose.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import Request
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ApiError
from app.models import (
    MediaAsset, RateLimitBucket, SurpriseContribution, SurpriseEvent, SurprisePage, VoiceGreeting, utcnow,
)
from app.services import channels
from app.services.media import get_media_store
from app.services.moments_doc import MomentDoc, clip_ids, photo_ids

CELEBRATION_BUCKET = "celebration-media"
ACCESS_TOKEN_SECONDS = 24 * 3600
PREVIEW_TOKEN_SECONDS = 30 * 60
MAX_CONTRIBUTIONS_PER_PAGE = 500


# ---------------------------------------------------------------------------
# Slugs, passwords and signed tokens
# ---------------------------------------------------------------------------
def new_slug() -> str:
    return secrets.token_urlsafe(16)  # 22 characters, ~128 bits


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return f"scrypt$16384$8$1${base64.b64encode(salt).decode()}${base64.b64encode(digest).decode()}"


def check_password(password: str, stored: str) -> bool:
    try:
        _, n, r, p, salt_b64, digest_b64 = stored.split("$")
        digest = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt_b64), n=int(n), r=int(r), p=int(p),
                                dklen=32)
        return hmac.compare_digest(digest, base64.b64decode(digest_b64))
    except (ValueError, TypeError):
        return False


def _secret() -> bytes:
    key = channels._link_secret(get_settings())  # noqa: SLF001 — one link-signing secret for the app
    if key is None:
        raise ApiError(503, "links_unavailable", "Private links aren't configured on this server yet.")
    return key


def _sign(payload: dict) -> str:
    body = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode()).decode().rstrip("=")
    sig = hmac.new(_secret(), body.encode(), hashlib.sha256).hexdigest()[:40]
    return f"{body}.{sig}"


def _verify(token: str | None, purpose: str) -> dict | None:
    if not token or "." not in token or len(token) > 600:
        return None
    body, sig = token.rsplit(".", 1)
    try:
        expected = hmac.new(_secret(), body.encode(), hashlib.sha256).hexdigest()[:40]
    except ApiError:
        return None
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        payload = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    except (ValueError, json.JSONDecodeError):
        return None
    if payload.get("p") != purpose or payload.get("exp", 0) < time.time():
        return None
    return payload


def access_token(page: SurprisePage) -> str:
    return _sign({"p": "access", "id": str(page.id), "pv": page.password_version,
                  "exp": int(time.time()) + ACCESS_TOKEN_SECONDS})


def access_ok(page: SurprisePage, token: str | None) -> bool:
    payload = _verify(token, "access")
    return bool(payload and payload.get("id") == str(page.id) and payload.get("pv") == page.password_version)


def preview_token(page: SurprisePage) -> str:
    return _sign({"p": "preview", "id": str(page.id), "exp": int(time.time()) + PREVIEW_TOKEN_SECONDS})


def preview_page_id(token: str | None) -> uuid.UUID | None:
    payload = _verify(token, "preview")
    try:
        return uuid.UUID(payload["id"]) if payload else None
    except (KeyError, ValueError):
        return None


def public_url(slug: str | None, kind: str = "s") -> str | None:
    return f"{get_settings().public_web_url.rstrip('/')}/{kind}/{slug}" if slug else None


# ---------------------------------------------------------------------------
# Rate limiting for public endpoints (salted hash of the client address; never stored raw)
# ---------------------------------------------------------------------------
_dev_salt = secrets.token_bytes(16)


def client_key(request: Request) -> str:
    from app.core.middleware import client_ip
    host = client_ip(request)
    settings = get_settings()
    salt = settings.link_signing_secret.encode() if settings.link_signing_secret else _dev_salt
    return hashlib.sha256(salt + host.encode()).hexdigest()[:32]


async def rate_limit(session: AsyncSession, key: str, limit: int, window_seconds: int, message: str) -> None:
    now = utcnow()
    epoch = int(now.timestamp())
    start = datetime.fromtimestamp(epoch - epoch % window_seconds, tz=timezone.utc)
    bucket = await session.get(RateLimitBucket, (key, start))
    if bucket is None:
        bucket = RateLimitBucket(key=key, window_start=start, count=0)
        session.add(bucket)
    if bucket.count >= limit:
        raise ApiError(429, "rate_limited", message)
    bucket.count += 1
    await session.flush()


async def prune_rate_limits(session: AsyncSession, now: datetime) -> int:
    result = await session.execute(delete(RateLimitBucket).where(RateLimitBucket.window_start < now - timedelta(days=1)))
    return result.rowcount or 0


# ---------------------------------------------------------------------------
# Media for a document
# ---------------------------------------------------------------------------
async def media_urls(session: AsyncSession, owner_id: uuid.UUID, doc: MomentDoc, base_url: str) -> dict[str, dict]:
    """Signed URLs for exactly the photos and audio clips the document references (owner's, not deleted)."""
    out: dict[str, dict] = {}
    store = None
    pids = photo_ids(doc)
    if pids:
        store = get_media_store(CELEBRATION_BUCKET)
        for a in (await session.scalars(select(MediaAsset).where(
                MediaAsset.id.in_(pids), MediaAsset.owner_id == owner_id, MediaAsset.deleted_at.is_(None)))).all():
            out[str(a.id)] = {"url": await store.signed_url(a.storage_path, base_url), "width": a.width,
                              "height": a.height}
    cids = clip_ids(doc)
    if cids:
        store = store or get_media_store(CELEBRATION_BUCKET)
        rows = (await session.execute(
            select(VoiceGreeting, MediaAsset).join(MediaAsset, MediaAsset.id == VoiceGreeting.asset_id).where(
                VoiceGreeting.id.in_(cids), VoiceGreeting.owner_id == owner_id, VoiceGreeting.deleted_at.is_(None),
                MediaAsset.deleted_at.is_(None)))).all()
        for clip, asset in rows:
            out[str(clip.id)] = {"url": await store.signed_url(asset.storage_path, base_url),
                                 "duration_ms": clip.duration_ms, "mime_type": asset.mime_type, "title": clip.title}
    return out


async def check_media(session: AsyncSession, owner_id: uuid.UUID, doc: MomentDoc) -> None:
    pids = photo_ids(doc)
    if pids:
        found = set((await session.scalars(select(MediaAsset.id).where(
            MediaAsset.id.in_(pids), MediaAsset.owner_id == owner_id, MediaAsset.kind == "celebration_image",
            MediaAsset.deleted_at.is_(None)))).all())
        if found != pids:
            raise ApiError(422, "invalid_page", "This page uses a photo that isn't available any more.")
    cids = clip_ids(doc)
    if cids:
        found = set((await session.scalars(select(VoiceGreeting.id).where(
            VoiceGreeting.id.in_(cids), VoiceGreeting.owner_id == owner_id,
            VoiceGreeting.deleted_at.is_(None)))).all())
        if found != cids:
            raise ApiError(422, "invalid_page", "This page uses a recording that isn't available any more.")


# ---------------------------------------------------------------------------
# Public state
# ---------------------------------------------------------------------------
async def find_public(session: AsyncSession, slug: str) -> SurprisePage:
    if not (16 <= len(slug) <= 40):
        raise ApiError(404, "not_found", "This surprise isn't available.")
    page = await session.scalar(select(SurprisePage).where(SurprisePage.public_slug == slug))
    if (page is None or page.deleted_at is not None or page.status != "published" or page.published_doc is None
            or page.taken_down_at is not None):
        raise ApiError(404, "not_found", "This surprise isn't available.")
    return page


def public_state(page: SurprisePage, token: str | None, now: datetime | None = None) -> str:
    now = now or utcnow()
    if page.expires_at and page.expires_at <= now:
        return "expired"
    if page.unlock_at and page.unlock_at > now:
        return "locked"
    if page.password_hash and not access_ok(page, token):
        return "password"
    return "open"


async def approved_wall(session: AsyncSession, page_id: uuid.UUID, base_url: str = "") -> list[dict]:
    """Approved message-wall posts and Together contributions (with signed photo URLs)."""
    rows = (await session.scalars(select(SurpriseContribution).where(
        SurpriseContribution.page_id == page_id, SurpriseContribution.kind.in_(("wall", "together")),
        SurpriseContribution.status == "approved").order_by(SurpriseContribution.created_at).limit(300))).all()
    out = []
    store = None
    for r in rows:
        photo = None
        if r.asset_id:
            a = await session.get(MediaAsset, r.asset_id)
            if a is not None and a.deleted_at is None:
                store = store or get_media_store(CELEBRATION_BUCKET)
                photo = await store.signed_url(a.storage_path, base_url)
        out.append({"id": str(r.id), "component_id": r.component_id, "kind": r.kind, "name": r.name,
                    "message": r.message, "photo_url": photo, "created_at": r.created_at.isoformat()})
    return out


def invite_hash(token: str) -> str:
    return hashlib.sha256(f"together:{token}".encode()).hexdigest()


def tracking_refused(request: Request) -> bool:
    """Respect Global Privacy Control and Do Not Track even though the counts are anonymous."""
    return request.headers.get("sec-gpc") == "1" or request.headers.get("dnt") == "1"


async def count_event(session: AsyncSession, page: SurprisePage, kind: str) -> None:
    day = utcnow().date()
    row = await session.get(SurpriseEvent, (page.id, day, kind))
    if row is None:
        session.add(SurpriseEvent(page_id=page.id, owner_id=page.owner_id, day=day, kind=kind, count=1))
    else:
        row.count += 1
    await session.flush()
