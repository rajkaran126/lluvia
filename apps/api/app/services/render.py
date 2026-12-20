"""Template-based video rendering (spec §22.4): photo slideshows with a title card and optional music.

Rendering runs in the worker, never in a request. It needs FFmpeg on the server (FFMPEG_PATH, or `ffmpeg` on
PATH); without it the feature is reported as unavailable and nothing is queued. Output is a 1080×1080 H.264 MP4
stored as a celebration video. Each render uses the monthly `video_renders` allowance, refunded if it fails.
"""

from __future__ import annotations

import asyncio
import shutil
import tempfile
import uuid
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models import MediaAsset, MediaRenderJob, VoiceGreeting, utcnow
from app.services.media import get_media_store

BUCKET = "celebration-media"
SIZE = 1080
TIMEOUT_SECONDS = 300


class RenderError(Exception):
    pass


def ffmpeg_path() -> str | None:
    configured = get_settings().ffmpeg_path
    return configured if configured and Path(configured).exists() else shutil.which(configured or "ffmpeg")


def available() -> bool:
    return ffmpeg_path() is not None


def build_command(ffmpeg: str, photos: list[Path], seconds: float, out: Path, audio: Path | None) -> list[str]:
    """One input per photo, each scaled/padded to a square, faded in and out, then concatenated."""
    cmd = [ffmpeg, "-y", "-hide_banner", "-loglevel", "error"]
    for p in photos:
        cmd += ["-loop", "1", "-t", f"{seconds:.2f}", "-i", str(p)]
    if audio is not None:
        cmd += ["-i", str(audio)]
    fade = min(0.5, seconds / 4)
    parts = []
    for i in range(len(photos)):
        parts.append(f"[{i}:v]scale={SIZE}:{SIZE}:force_original_aspect_ratio=decrease,pad={SIZE}:{SIZE}:(ow-iw)/2:"
                     f"(oh-ih)/2:color=#FFF5F7,setsar=1,format=yuv420p,fade=t=in:st=0:d={fade:.2f},"
                     f"fade=t=out:st={seconds - fade:.2f}:d={fade:.2f}[v{i}]")
    parts.append("".join(f"[v{i}]" for i in range(len(photos))) + f"concat=n={len(photos)}:v=1:a=0[vout]")
    cmd += ["-filter_complex", ";".join(parts), "-map", "[vout]"]
    if audio is not None:
        cmd += ["-map", f"{len(photos)}:a", "-shortest", "-c:a", "aac", "-b:a", "128k"]
    cmd += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-r", "30", "-movflags", "+faststart", str(out)]
    return cmd


async def run_ffmpeg(cmd: list[str]) -> None:
    proc = await asyncio.create_subprocess_exec(*cmd, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
    try:
        _, err = await asyncio.wait_for(proc.communicate(), timeout=TIMEOUT_SECONDS)
    except TimeoutError:
        proc.kill()
        raise RenderError("Rendering took too long.") from None
    if proc.returncode != 0:
        raise RenderError((err or b"").decode(errors="replace")[-200:] or "FFmpeg failed.")


async def render_job(session: AsyncSession, job: MediaRenderJob) -> None:
    """Render one queued slideshow. Raises RenderError on failure (the caller refunds and records it)."""
    ffmpeg = ffmpeg_path()
    if ffmpeg is None:
        raise RenderError("FFmpeg isn't available on this server.")
    store = get_media_store(BUCKET)
    with tempfile.TemporaryDirectory(prefix="lluvia-render-") as tmp:
        tmpdir = Path(tmp)
        photos: list[Path] = []
        for n, aid in enumerate(job.input.get("asset_ids", [])):
            a = await session.get(MediaAsset, uuid.UUID(aid))
            if a is None or a.owner_id != job.owner_id or a.deleted_at is not None:
                continue
            data = await store.get(a.storage_path)
            if data:
                p = tmpdir / f"p{n:02d}"
                p.write_bytes(data)
                photos.append(p)
        if len(photos) < 2:
            raise RenderError("At least two of the photos are needed and some are no longer available.")
        audio = None
        clip_id = job.input.get("clip_id")
        if clip_id:
            clip = await session.get(VoiceGreeting, uuid.UUID(clip_id))
            asset = await session.get(MediaAsset, clip.asset_id) if clip and clip.asset_id and clip.owner_id == job.owner_id else None
            data = await store.get(asset.storage_path) if asset and asset.deleted_at is None else None
            if data:
                audio = tmpdir / "audio"
                audio.write_bytes(data)
        out = tmpdir / "out.mp4"
        await run_ffmpeg(build_command(ffmpeg, photos, float(job.input.get("seconds", 3)), out, audio))
        if not out.exists() or out.stat().st_size == 0:
            raise RenderError("FFmpeg produced no video.")
        data = out.read_bytes()
        asset_id = uuid.uuid4()
        path = f"{job.owner_id}/celebrations/{asset_id}"
        await store.put(path, data, "video/mp4")
        session.add(MediaAsset(id=asset_id, owner_id=job.owner_id, kind="video", mime_type="video/mp4",
                               size_bytes=len(data), storage_path=path,
                               duration_ms=int(len(photos) * float(job.input.get("seconds", 3)) * 1000),
                               created_at=utcnow()))
        await session.flush()
        job.output_asset_id = asset_id


async def process_queue(session: AsyncSession, limit: int = 2) -> int:
    """Worker: render the oldest queued jobs. Failures are recorded and the allowance refunded."""
    from app.services.usage import refund
    if not available():
        return 0
    jobs = (await session.scalars(select(MediaRenderJob).where(MediaRenderJob.status == "queued")
                                  .order_by(MediaRenderJob.created_at).limit(limit))).all()
    for job in jobs:
        job.status, job.attempts = "rendering", job.attempts + 1
        await session.commit()
        try:
            await render_job(session, job)
            job.status, job.error = "done", None
        except RenderError as e:
            job.status, job.error = "failed", str(e)[:300]
            await refund(session, job.owner_id, "video_renders", f"render:{job.id}", job.created_at.date())
        job.updated_at = utcnow()
        await session.commit()
    return len(jobs)
