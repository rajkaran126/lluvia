"""
Private diary media (spec §13.5, §17.1).

* Files are never public. Clients get short-lived signed URLs after an ownership check.
* Photos are decoded, re-oriented, resized and re-encoded on the server. Re-encoding drops
  EXIF/XMP/IPTC metadata (GPS location, camera serial numbers) — only pixels survive.
* Audio is stored as recorded: the server has no audio transcoder, so it is size/type checked
  but not re-encoded. Recordings made in the app carry no location metadata.
* Vault attachments arrive already encrypted on the device; the server stores opaque bytes and
  cannot generate thumbnails or inspect them.

Two storage back-ends share one interface:
  LocalMediaStore     development and tests: files on disk, HMAC-signed expiring URLs served
                      by /api/v1/media/... . Refuses to run outside development/test.
  SupabaseMediaStore  staging/production: the private "journal-media" bucket via the Storage
                      REST API with the service-role key (server-side only), and Supabase
                      signed URLs.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import io
import secrets
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol
from urllib.parse import quote

import httpx
from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import Settings, get_settings
from app.core.errors import ApiError

BUCKET = "journal-media"
CARD_BUCKET = "card-media"
SIGNED_URL_SECONDS = 30 * 60
MAX_PHOTO_BYTES = 25 * 1024 * 1024
MAX_AUDIO_BYTES = 50 * 1024 * 1024
MAX_AUDIO_MS = 30 * 60 * 1000
MAX_PHOTO_EDGE = 2560
THUMB_EDGE = 480
Image.MAX_IMAGE_PIXELS = 60_000_000  # refuse decompression bombs

PHOTO_TYPES = {"image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/gif"}
AUDIO_TYPES = {"audio/webm", "audio/ogg", "audio/mp4", "audio/m4a", "audio/x-m4a", "audio/aac", "audio/mpeg",
               "audio/wav", "audio/x-wav", "audio/3gpp"}


# ---------------------------------------------------------------------------
# Processing
# ---------------------------------------------------------------------------
@dataclass
class ProcessedPhoto:
    data: bytes
    mime_type: str
    width: int
    height: int
    thumbnail: bytes


def _encode(img: Image.Image, has_alpha: bool) -> tuple[bytes, str]:
    buf = io.BytesIO()
    if has_alpha:
        img.save(buf, "WEBP", quality=85, method=4)  # keeps transparency, no metadata written
        return buf.getvalue(), "image/webp"
    img.convert("RGB").save(buf, "JPEG", quality=85, optimize=True, progressive=True)
    return buf.getvalue(), "image/jpeg"


def process_photo(raw: bytes) -> ProcessedPhoto:
    if len(raw) > MAX_PHOTO_BYTES:
        raise ApiError(413, "file_too_large", "Photos can be up to 25 MB.")
    try:
        with Image.open(io.BytesIO(raw)) as probe:
            probe.verify()
        img = Image.open(io.BytesIO(raw))
        img.load()
    except Image.DecompressionBombError:
        raise ApiError(422, "unsupported_file", "That image is too large to process.") from None
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError):
        raise ApiError(422, "unsupported_file",
                       "That photo couldn't be read. Try a JPEG, PNG or WebP image.") from None
    img = ImageOps.exif_transpose(img)  # apply camera rotation before the EXIF is discarded
    if getattr(img, "is_animated", False):
        img.seek(0)
    has_alpha = img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info)
    img = img.convert("RGBA" if has_alpha else "RGB")
    img.thumbnail((MAX_PHOTO_EDGE, MAX_PHOTO_EDGE), Image.Resampling.LANCZOS)
    data, mime = _encode(img, has_alpha)
    thumb = img.copy()
    thumb.thumbnail((THUMB_EDGE, THUMB_EDGE), Image.Resampling.LANCZOS)
    thumb_data, _ = _encode(thumb, has_alpha)
    return ProcessedPhoto(data=data, mime_type=mime, width=img.width, height=img.height, thumbnail=thumb_data)


_AUDIO_MAGIC = (
    (b"\x1a\x45\xdf\xa3", "webm"), (b"OggS", "ogg"), (b"RIFF", "wav"), (b"ID3", "mp3"),
    (b"\xff\xfb", "mp3"), (b"\xff\xf3", "mp3"), (b"\xff\xf2", "mp3"), (b"\xff\xf1", "aac"), (b"\xff\xf9", "aac"),
)


def check_audio(raw: bytes, mime_type: str, duration_ms: int | None) -> None:
    if len(raw) > MAX_AUDIO_BYTES:
        raise ApiError(413, "file_too_large", "Voice notes can be up to 50 MB.")
    if mime_type not in AUDIO_TYPES:
        raise ApiError(422, "unsupported_file", "That audio format isn't supported.")
    looks_like_audio = raw[4:8] == b"ftyp" or any(raw.startswith(m) for m, _ in _AUDIO_MAGIC)
    if not looks_like_audio:
        raise ApiError(422, "unsupported_file", "That file doesn't look like an audio recording.")
    if duration_ms is not None and not 0 <= duration_ms <= MAX_AUDIO_MS:
        raise ApiError(422, "validation_failed", "Voice notes can be up to 30 minutes long.")


# ---------------------------------------------------------------------------
# Storage back-ends
# ---------------------------------------------------------------------------
class MediaStore(Protocol):
    async def put(self, path: str, data: bytes, content_type: str) -> None: ...
    async def get(self, path: str) -> bytes | None: ...
    async def delete(self, paths: list[str]) -> None: ...
    async def signed_url(self, path: str, base_url: str) -> str: ...


def object_path(owner_id: uuid.UUID, entry_id: uuid.UUID, attachment_id: uuid.UUID, thumb: bool = False) -> str:
    return f"{owner_id}/{entry_id}/{attachment_id}{'.thumb' if thumb else ''}"


class LocalMediaStore:
    """Development only. Signed URLs are HMAC tokens checked by the /media route."""

    def __init__(self, root: Path, secret: bytes):
        self.root = root
        self.secret = secret

    def _file(self, path: str) -> Path:
        target = (self.root / path).resolve()
        if self.root.resolve() not in target.parents:
            raise ApiError(400, "bad_request", "Invalid media path.")
        return target

    async def put(self, path: str, data: bytes, content_type: str) -> None:
        f = self._file(path)
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(data)

    async def delete(self, paths: list[str]) -> None:
        for p in paths:
            self._file(p).unlink(missing_ok=True)

    async def delete_owner(self, owner_id: uuid.UUID) -> None:
        folder = self._file(str(owner_id))
        if folder.exists():
            for f in sorted(folder.rglob("*"), reverse=True):
                f.unlink() if f.is_file() else f.rmdir()
            folder.rmdir()

    def sign(self, path: str, expires: int) -> str:
        mac = hmac.new(self.secret, f"{path}\n{expires}".encode(), hashlib.sha256).digest()
        return base64.urlsafe_b64encode(mac).decode().rstrip("=")

    def verify(self, path: str, expires: int, sig: str) -> bool:
        return expires >= int(time.time()) and hmac.compare_digest(self.sign(path, expires), sig)

    async def signed_url(self, path: str, base_url: str) -> str:
        expires = int(time.time()) + SIGNED_URL_SECONDS
        return f"{base_url.rstrip('/')}/api/v1/media/{quote(path)}?expires={expires}&sig={self.sign(path, expires)}"

    def read(self, path: str) -> bytes | None:
        f = self._file(path)
        return f.read_bytes() if f.is_file() else None

    async def get(self, path: str) -> bytes | None:
        return self.read(path)


class SupabaseMediaStore:
    """Private bucket via the Storage REST API. The service-role key never leaves the server."""

    def __init__(self, settings: Settings, bucket: str = BUCKET):
        self.bucket = bucket
        self.base = settings.supabase_url.rstrip("/") + "/storage/v1"
        self.headers = {"Authorization": f"Bearer {settings.supabase_service_role_key}",
                        "apikey": settings.supabase_service_role_key}

    async def put(self, path: str, data: bytes, content_type: str) -> None:
        async with httpx.AsyncClient(timeout=60) as c:
            r = await c.post(f"{self.base}/object/{self.bucket}/{quote(path)}", content=data,
                             headers={**self.headers, "Content-Type": content_type, "x-upsert": "false"})
        if r.status_code >= 300:
            raise ApiError(502, "media_upload_failed", "The file couldn't be stored. Please try again.")

    async def get(self, path: str) -> bytes | None:
        async with httpx.AsyncClient(timeout=60) as c:
            r = await c.get(f"{self.base}/object/authenticated/{self.bucket}/{quote(path)}", headers=self.headers)
        if r.status_code in (400, 404):
            return None
        if r.status_code >= 300:
            raise ApiError(502, "media_unavailable", "A stored file couldn't be read. Please try again.")
        return r.content

    async def delete(self, paths: list[str]) -> None:
        if not paths:
            return
        async with httpx.AsyncClient(timeout=30) as c:
            r = await c.request("DELETE", f"{self.base}/object/{self.bucket}", json={"prefixes": paths},
                                headers=self.headers)
        if r.status_code >= 300:
            raise ApiError(502, "media_delete_failed", "The file couldn't be removed. Please try again.")

    async def delete_owner(self, owner_id: uuid.UUID) -> None:
        async with httpx.AsyncClient(timeout=30) as c:
            while True:
                r = await c.post(f"{self.base}/object/list/{self.bucket}", headers=self.headers,
                                 json={"prefix": f"{owner_id}/", "limit": 1000})
                if r.status_code >= 300:
                    raise ApiError(502, "media_delete_failed", "Stored files couldn't be listed for deletion.")
                # Objects are nested one level (owner/entry/file).
                folders = [f"{owner_id}/{o['name']}" for o in r.json()]
                paths: list[str] = []
                for folder in folders:
                    rr = await c.post(f"{self.base}/object/list/{self.bucket}", headers=self.headers,
                                      json={"prefix": f"{folder}/", "limit": 1000})
                    paths += [f"{folder}/{o['name']}" for o in rr.json()] if rr.status_code < 300 else []
                if not paths:
                    return
                await self.delete(paths)

    async def signed_url(self, path: str, base_url: str) -> str:
        async with httpx.AsyncClient(timeout=15) as c:
            r = await c.post(f"{self.base}/object/sign/{self.bucket}/{quote(path)}", headers=self.headers,
                             json={"expiresIn": SIGNED_URL_SECONDS})
        if r.status_code >= 300:
            raise ApiError(502, "media_unavailable", "This file is temporarily unavailable.")
        return self.base + r.json()["signedURL"]


_local: LocalMediaStore | None = None


def get_media_store(bucket: str = BUCKET) -> LocalMediaStore | SupabaseMediaStore:
    """Diary media by default; card images use CARD_BUCKET. The local dev store keeps both under MEDIA_DIR
    (card files live under "<owner>/cards/")."""
    global _local
    settings = get_settings()
    if settings.supabase_url and settings.supabase_service_role_key and not settings.is_sqlite:
        return SupabaseMediaStore(settings, bucket)
    if settings.app_env not in ("development", "test"):
        raise ApiError(503, "media_storage_unavailable",
                       "Photo and voice storage isn't configured on this server yet.")
    if _local is None or _local.root != Path(settings.media_dir):
        secret = settings.media_signing_secret.encode() or secrets.token_bytes(32)
        _local = LocalMediaStore(Path(settings.media_dir), secret)
    return _local


def reset_media_store() -> None:
    global _local
    _local = None
