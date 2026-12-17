"""Voice greetings (spec §22.2).

Text-to-speech uses Google Cloud Text-to-Speech (REST, `text:synthesize`) with a server-side API key.
The person chooses a language, a female or male voice and a speaking speed; Google picks a standard voice
that matches. There is no voice cloning or impersonation of real people, and no development stand-in: with
no key, text-to-speech is reported as unavailable, and recording or uploading still work.
"""

from __future__ import annotations

import base64

import httpx

from app.core.config import Settings, get_settings
from app.core.errors import ApiError

# LLUVIA's greeting languages → Google Cloud TTS language codes (Indian English and Indian languages).
TTS_LANGUAGES: dict[str, tuple[str, str]] = {
    "en": ("en-IN", "English (India)"), "hi": ("hi-IN", "Hindi"), "bn": ("bn-IN", "Bengali"),
    "gu": ("gu-IN", "Gujarati"), "kn": ("kn-IN", "Kannada"), "ml": ("ml-IN", "Malayalam"),
    "mr": ("mr-IN", "Marathi"), "pa": ("pa-IN", "Punjabi"), "ta": ("ta-IN", "Tamil"), "te": ("te-IN", "Telugu"),
    "es": ("es-ES", "Spanish"),
}
ENDPOINT = "https://texttospeech.googleapis.com/v1/text:synthesize"
MAX_AUDIO_BYTES = 10 * 1024 * 1024
MAX_AUDIO_MS = 10 * 60 * 1000


class TTSError(Exception):
    pass


def tts_available(settings: Settings | None = None) -> bool:
    return bool((settings or get_settings()).google_tts_api_key)


async def synthesize(text: str, language: str, voice: str, speaking_rate: float,
                     settings: Settings | None = None) -> bytes:
    """MP3 bytes. Raises TTSError on provider failure (the caller refunds the allowance)."""
    settings = settings or get_settings()
    if not settings.google_tts_api_key:
        raise ApiError(503, "tts_unavailable", "Text-to-speech isn't set up on this server yet.")
    if language not in TTS_LANGUAGES:
        raise ApiError(422, "validation_failed", "That language isn't available for text-to-speech.")
    body = {
        "input": {"text": text},
        "voice": {"languageCode": TTS_LANGUAGES[language][0], "ssmlGender": "MALE" if voice == "male" else "FEMALE"},
        "audioConfig": {"audioEncoding": "MP3", "speakingRate": speaking_rate},
    }
    try:
        async with httpx.AsyncClient(timeout=settings.tts_timeout_seconds) as client:
            r = await client.post(ENDPOINT, json=body, headers={"X-Goog-Api-Key": settings.google_tts_api_key})
    except httpx.HTTPError as e:
        raise TTSError(f"network: {type(e).__name__}") from None
    if r.status_code != 200:
        raise TTSError(f"status {r.status_code}")
    try:
        audio = base64.b64decode(r.json()["audioContent"])
    except (KeyError, ValueError, TypeError):
        raise TTSError("bad response") from None
    if not audio or len(audio) > MAX_AUDIO_BYTES:
        raise TTSError("empty or oversized audio")
    return audio


def estimate_ms(text: str, speaking_rate: float) -> int:
    """Rough length for display (about 14 characters a second at normal speed)."""
    return int(len(text) / 14 / max(speaking_rate, 0.25) * 1000)
