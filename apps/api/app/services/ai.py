"""
AI provider adapters (spec §30.5): Gemini is primary, Groq is the configurable fallback.

* Providers are called over their documented REST APIs with keys that never leave the server.
* Every call asks for JSON and the reply is validated before anything reaches the person.
* A provider that times out, rate-limits or errors (5xx) falls through to the next one.
* With no provider configured, development and test use ``DevGenerator``: deterministic sample text
  composed from fixed phrases. It is labelled as such in every response and is never presented as AI.
  Outside development, no provider means AI features report themselves unavailable (503).
"""

from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass, field
from typing import Protocol

import httpx

from app.core.config import Settings, get_settings
from app.core.errors import ApiError

log = logging.getLogger("lluvia.ai")


class ProviderError(Exception):
    def __init__(self, code: str, message: str, retryable: bool):
        super().__init__(message)
        self.code = code
        self.retryable = retryable


@dataclass
class AIRequest:
    """A task for a provider. ``task`` lets the dev generator answer without understanding prose."""
    task: str                      # "generate" | "translate" | "grammar" | "tone"
    system: str
    prompt: str
    context: dict = field(default_factory=dict)


@dataclass
class AIResponse:
    data: dict
    provider: str                  # "gemini" | "groq" | "dev"
    model: str


class Provider(Protocol):
    name: str
    model: str

    async def complete(self, req: AIRequest) -> dict: ...


def _parse_json(text: str) -> dict:
    text = text.strip()
    fence = re.match(r"^```(?:json)?\s*(.*?)\s*```$", text, re.S)
    if fence:
        text = fence.group(1)
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        raise ProviderError("ai_bad_output", "The AI reply wasn't in the expected format.", retryable=True) from None
    if not isinstance(data, dict):
        raise ProviderError("ai_bad_output", "The AI reply wasn't in the expected format.", retryable=True)
    return data


def _http_error(provider: str, r: httpx.Response) -> ProviderError:
    retryable = r.status_code == 429 or r.status_code >= 500
    log.warning("ai provider=%s status=%s", provider, r.status_code)  # never log prompts or replies
    return ProviderError(f"{provider}_http_{r.status_code}", "The AI service didn't respond properly.", retryable)


class GeminiProvider:
    name = "gemini"

    def __init__(self, settings: Settings):
        self.key = settings.gemini_api_key
        self.model = settings.gemini_model
        self.timeout = settings.ai_timeout_seconds

    async def complete(self, req: AIRequest) -> dict:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:generateContent"
        body = {
            "systemInstruction": {"parts": [{"text": req.system}]},
            "contents": [{"role": "user", "parts": [{"text": req.prompt}]}],
            "generationConfig": {"temperature": 0.9, "responseMimeType": "application/json",
                                 "maxOutputTokens": 2048},
        }
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as c:
                r = await c.post(url, json=body, headers={"x-goog-api-key": self.key})
        except httpx.HTTPError:
            raise ProviderError("gemini_unreachable", "The AI service couldn't be reached.", retryable=True) from None
        if r.status_code >= 300:
            raise _http_error(self.name, r)
        payload = r.json()
        candidates = payload.get("candidates") or []
        if not candidates:
            raise ProviderError("ai_blocked", "The AI service declined this request.", retryable=False)
        parts = (candidates[0].get("content") or {}).get("parts") or []
        text = "".join(p.get("text", "") for p in parts)
        if not text:
            raise ProviderError("ai_blocked", "The AI service declined this request.", retryable=False)
        return _parse_json(text)


class GroqProvider:
    name = "groq"

    def __init__(self, settings: Settings):
        self.key = settings.groq_api_key
        self.model = settings.groq_model
        self.timeout = settings.ai_timeout_seconds

    async def complete(self, req: AIRequest) -> dict:
        body = {
            "model": self.model,
            "messages": [{"role": "system", "content": req.system}, {"role": "user", "content": req.prompt}],
            "temperature": 0.9,
            "response_format": {"type": "json_object"},
        }
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as c:
                r = await c.post("https://api.groq.com/openai/v1/chat/completions", json=body,
                                 headers={"Authorization": f"Bearer {self.key}"})
        except httpx.HTTPError:
            raise ProviderError("groq_unreachable", "The AI service couldn't be reached.", retryable=True) from None
        if r.status_code >= 300:
            raise _http_error(self.name, r)
        try:
            text = r.json()["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError, ValueError):
            raise ProviderError("ai_bad_output", "The AI reply wasn't in the expected format.", retryable=True) from None
        return _parse_json(text or "")


def configured_providers(settings: Settings | None = None) -> list[Provider]:
    settings = settings or get_settings()
    providers: list[Provider] = []
    if settings.gemini_api_key:
        providers.append(GeminiProvider(settings))
    if settings.groq_api_key:
        providers.append(GroqProvider(settings))
    if not providers and settings.is_dev:
        from app.services.dev_generator import DevGenerator
        providers.append(DevGenerator())
    return providers


def ai_status(settings: Settings | None = None) -> dict:
    providers = configured_providers(settings)
    names = [p.name for p in providers]
    return {
        "available": bool(providers),
        "providers": names,
        "simulated": names == ["dev"],
    }


async def run(req: AIRequest) -> AIResponse:
    providers = configured_providers()
    if not providers:
        raise ApiError(503, "ai_unavailable", "AI greetings aren't available on this server yet.")
    last: ProviderError | None = None
    for provider in providers:
        try:
            data = await provider.complete(req)
            return AIResponse(data=data, provider=provider.name, model=provider.model)
        except ProviderError as err:
            last = err
            if not err.retryable:
                break
    assert last is not None
    if last.code == "ai_blocked":
        raise ApiError(422, "ai_declined",
                       "The AI service wouldn't write this one. Try different wording or details.")
    if last.code == "dev_unsupported":
        raise ApiError(503, "ai_unavailable", str(last))
    raise ApiError(502, "ai_failed", "Couldn't write that just now. Nothing was used from your allowance — try again.")
