"""Voice greetings and the audio library used by surprise pages and gifts (spec §22.2). Plus feature."""

from __future__ import annotations

import uuid
from datetime import date

from fastapi import APIRouter, Depends, File, Form, Header, Query, Request, Response, UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile
from app.api.v1.moments import media_count
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import Greeting, MediaAsset, Profile, VoiceGreeting, utcnow
from app.schemas import UsageMeter
from app.schemas.celebrations import VoiceLanguage, VoiceOut, VoiceStatusOut, VoiceTTSIn, VoiceUpdate
from app.services import voice as tts
from app.services.circle import bump, conflict
from app.services.media import AUDIO_TYPES, get_media_store
from app.services.memories import check_contact
from app.services.moments import CELEBRATION_BUCKET
from app.services.usage import charge, has_feature, meter_usage, refund

router = APIRouter(tags=["voice"])
_AUDIO_MAGIC = (b"\x1a\x45\xdf\xa3", b"OggS", b"RIFF", b"ID3", b"\xff\xfb", b"\xff\xf3", b"\xff\xf2", b"\xff\xf1",
                b"\xff\xf9")


async def _require_plan(session: AsyncSession, owner_id: uuid.UUID) -> None:
    if not await has_feature(session, owner_id, "voice_greetings"):
        raise ApiError(403, "plan_required", "Voice greetings are part of LLUVIA Plus.")


async def _check_greeting(session: AsyncSession, owner_id: uuid.UUID, greeting_id: uuid.UUID | None) -> None:
    if greeting_id is None:
        return
    g = await session.get(Greeting, greeting_id)
    if g is None or g.owner_id != owner_id or getattr(g, "deleted_at", None):
        raise ApiError(404, "not_found", "That greeting doesn't exist.")


async def _owned(session: AsyncSession, owner_id: uuid.UUID, clip_id: uuid.UUID) -> VoiceGreeting:
    clip = await session.get(VoiceGreeting, clip_id)
    if clip is None or clip.owner_id != owner_id or clip.deleted_at is not None:
        raise ApiError(404, "not_found", "That recording doesn't exist.")
    return clip


async def _out(session: AsyncSession, clip: VoiceGreeting, request: Request) -> VoiceOut:
    url = mime = None
    if clip.asset_id:
        asset = await session.get(MediaAsset, clip.asset_id)
        if asset and asset.deleted_at is None:
            url = await get_media_store(CELEBRATION_BUCKET).signed_url(asset.storage_path, str(request.base_url))
            mime = asset.mime_type
    return VoiceOut(id=clip.id, kind=clip.kind, source=clip.source, title=clip.title, text=clip.text,
                    language=clip.language, voice=clip.voice,
                    speaking_rate=float(clip.speaking_rate) if clip.speaking_rate is not None else None,
                    duration_ms=clip.duration_ms, contact_id=clip.contact_id, greeting_id=clip.greeting_id,
                    provider=clip.provider, url=url, mime_type=mime, version=clip.version, created_at=clip.created_at)


async def _store_audio(session: AsyncSession, owner_id: uuid.UUID, data: bytes, mime: str,
                       duration_ms: int | None) -> MediaAsset:
    used, limit = await media_count(session, owner_id)
    if used >= limit:
        raise ApiError(409, "media_limit_reached",
                       f"Your plan includes {limit} photos and recordings for celebrations. Delete some to add more.")
    asset_id = uuid.uuid4()
    path = f"{owner_id}/celebrations/{asset_id}"
    await get_media_store(CELEBRATION_BUCKET).put(path, data, mime)
    asset = MediaAsset(id=asset_id, owner_id=owner_id, kind="audio", mime_type=mime, size_bytes=len(data),
                       storage_path=path, duration_ms=duration_ms, created_at=utcnow())
    session.add(asset)
    await session.flush()
    return asset


@router.get("/voice/status", response_model=VoiceStatusOut)
async def voice_status(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    used, limit = await meter_usage(session, profile.id, "voice_tts", date.today())
    m_used, m_limit = await media_count(session, profile.id)
    available = tts.tts_available()
    return VoiceStatusOut(on_plan=await has_feature(session, profile.id, "voice_greetings"),
                          tts_available=available, tts_provider="google" if available else None,
                          languages=[VoiceLanguage(code=k, label=v[1]) for k, v in tts.TTS_LANGUAGES.items()],
                          voices=["female", "male"], usage=UsageMeter(used=used, limit=limit),
                          media_used=m_used, media_limit=m_limit)


@router.get("/voice", response_model=list[VoiceOut])
async def list_voice(request: Request, kind: str | None = Query(default=None, pattern="^(voice|music)$"),
                     contact_id: uuid.UUID | None = None, profile: Profile = Depends(current_profile),
                     session: AsyncSession = Depends(get_session)):
    q = select(VoiceGreeting).where(VoiceGreeting.owner_id == profile.id, VoiceGreeting.deleted_at.is_(None))
    if kind:
        q = q.where(VoiceGreeting.kind == kind)
    if contact_id:
        q = q.where(VoiceGreeting.contact_id == contact_id)
    clips = (await session.scalars(q.order_by(VoiceGreeting.created_at.desc()).limit(200))).all()
    return [await _out(session, c, request) for c in clips]


@router.post("/voice/tts", response_model=VoiceOut, status_code=201)
async def create_tts(body: VoiceTTSIn, request: Request, profile: Profile = Depends(current_profile),
                     idempotency_key: str | None = Header(default=None, alias="Idempotency-Key", max_length=100),
                     session: AsyncSession = Depends(get_session)):
    owner_id = profile.id
    await _require_plan(session, owner_id)
    if not tts.tts_available():
        raise ApiError(503, "tts_unavailable", "Text-to-speech isn't set up on this server yet. You can record or "
                                               "upload a voice message instead.")
    if body.language not in tts.TTS_LANGUAGES:
        raise ApiError(422, "validation_failed", "That language isn't available for text-to-speech.")
    await check_contact(session, owner_id, body.contact_id)
    await _check_greeting(session, owner_id, body.greeting_id)
    today = date.today()
    key = f"tts:{owner_id}:{idempotency_key or uuid.uuid4()}"
    await charge(session, owner_id, "voice_tts", key, "text-to-speech", today,
                 limit_message="You've used this month's text-to-speech allowance.")
    await session.commit()
    try:
        audio = await tts.synthesize(body.text.strip(), body.language, body.voice, body.speaking_rate)
        asset = await _store_audio(session, owner_id, audio, "audio/mpeg",
                                   tts.estimate_ms(body.text, body.speaking_rate))
    except tts.TTSError:
        await session.rollback()
        await refund(session, owner_id, "voice_tts", key, today)
        await session.commit()
        raise ApiError(502, "tts_failed", "The voice couldn't be made just now. You haven't been charged — try again.")
    except ApiError:
        await session.rollback()
        await refund(session, owner_id, "voice_tts", key, today)
        await session.commit()
        raise
    clip = VoiceGreeting(owner_id=owner_id, kind="voice", source="tts", title=body.title.strip(),
                         text=body.text.strip(), language=body.language, voice=body.voice,
                         speaking_rate=body.speaking_rate, asset_id=asset.id, duration_ms=asset.duration_ms,
                         provider="google", contact_id=body.contact_id, greeting_id=body.greeting_id,
                         rights_confirmed=True)
    session.add(clip)
    await session.commit()
    return await _out(session, clip, request)


@router.post("/voice/upload", response_model=VoiceOut, status_code=201)
async def upload_audio(request: Request, file: UploadFile = File(...), title: str = Form(min_length=1, max_length=80),
                       kind: str = Form(default="voice", pattern="^(voice|music)$"),
                       source: str = Form(default="upload", pattern="^(upload|recording)$"),
                       duration_ms: int | None = Form(default=None, ge=0, le=tts.MAX_AUDIO_MS),
                       rights_confirmed: bool = Form(default=False),
                       contact_id: uuid.UUID | None = Form(default=None),
                       greeting_id: uuid.UUID | None = Form(default=None),
                       profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    """A recording made in the app, or an audio file. Music needs the owner to confirm they may share it."""
    owner_id = profile.id
    await _require_plan(session, owner_id)
    if kind == "music" and not rights_confirmed:
        raise ApiError(422, "rights_required", "Confirm that you have the right to share this music.")
    mime = (file.content_type or "").split(";")[0].strip()
    if mime not in AUDIO_TYPES:
        raise ApiError(422, "unsupported_file", "Use an MP3, M4A, AAC, WAV, OGG or WebM audio file.")
    raw = await file.read(tts.MAX_AUDIO_BYTES + 1)
    if len(raw) > tts.MAX_AUDIO_BYTES:
        raise ApiError(413, "file_too_large", "Audio files can be up to 10 MB.")
    if not (raw[4:8] == b"ftyp" or any(raw.startswith(m) for m in _AUDIO_MAGIC)):
        raise ApiError(422, "unsupported_file", "That file doesn't look like audio.")
    await check_contact(session, owner_id, contact_id)
    await _check_greeting(session, owner_id, greeting_id)
    asset = await _store_audio(session, owner_id, raw, mime, duration_ms)
    clip = VoiceGreeting(owner_id=owner_id, kind=kind, source=source, title=title.strip(), asset_id=asset.id,
                         duration_ms=duration_ms, contact_id=contact_id, greeting_id=greeting_id,
                         rights_confirmed=rights_confirmed or kind == "voice")
    session.add(clip)
    await session.commit()
    return await _out(session, clip, request)


@router.get("/voice/{clip_id}", response_model=VoiceOut)
async def get_voice(clip_id: uuid.UUID, request: Request, profile: Profile = Depends(current_profile),
                    session: AsyncSession = Depends(get_session)):
    return await _out(session, await _owned(session, profile.id, clip_id), request)


@router.patch("/voice/{clip_id}", response_model=VoiceOut)
async def update_voice(clip_id: uuid.UUID, body: VoiceUpdate, request: Request,
                       profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    clip = await _owned(session, profile.id, clip_id)
    if body.version != clip.version:
        raise conflict("recording", (await _out(session, clip, request)).model_dump(mode="json"))
    if body.title is not None:
        clip.title = body.title.strip()
    if "contact_id" in body.model_fields_set:
        await check_contact(session, profile.id, body.contact_id)
        clip.contact_id = body.contact_id
    if "greeting_id" in body.model_fields_set:
        await _check_greeting(session, profile.id, body.greeting_id)
        clip.greeting_id = body.greeting_id
    bump(clip)
    await session.commit()
    return await _out(session, clip, request)


@router.delete("/voice/{clip_id}", status_code=204)
async def delete_voice(clip_id: uuid.UUID, profile: Profile = Depends(current_profile),
                       session: AsyncSession = Depends(get_session)):
    """Deletes the audio file too. Pages and gifts that used it show that the recording is no longer available."""
    clip = await _owned(session, profile.id, clip_id)
    now = utcnow()
    clip.deleted_at = now
    if clip.asset_id:
        asset = await session.get(MediaAsset, clip.asset_id)
        if asset and asset.deleted_at is None:
            asset.deleted_at = now
            await get_media_store(CELEBRATION_BUCKET).delete([asset.storage_path])
    await session.commit()
    return Response(status_code=204)
