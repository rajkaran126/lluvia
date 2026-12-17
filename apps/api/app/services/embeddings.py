"""
Text embeddings for semantic search (spec §18, §30.5: configurable embedding provider).

* ``gemini``: Gemini embeddings over REST (key stays on the server), 768 dimensions, normalised.
* ``dev``: DEVELOPMENT ONLY. Hashes words and word pairs into a 768-dimension vector. It matches shared
  words, not meaning, and every response says so (``simulated``). Never selected outside development/test.

What gets embedded: saved memories, and diary entries only when the person allowed AI for that entry,
turned Journal AI on, and their plan includes it. Vault entries never are (§17.3). Vectors are stored
per person and compared in the API (cosine similarity) — at LLUVIA's per-person limits this is a few
thousand vectors at most. pgvector with an ANN index is the planned scale-up.
"""

from __future__ import annotations

import hashlib
import logging
import math
import re
from typing import Protocol

import httpx

from app.core.config import Settings, get_settings

log = logging.getLogger("lluvia.embeddings")
DIMS = 768
MAX_CHARS = 6000


class EmbeddingError(Exception):
    pass


class Embedder(Protocol):
    name: str
    model: str
    simulated: bool

    async def embed(self, texts: list[str], task: str) -> list[list[float]]: ...


def _normalise(v: list[float]) -> list[float]:
    n = math.sqrt(sum(x * x for x in v)) or 1.0
    return [x / n for x in v]


def cosine(a: list[float], b: list[float]) -> float:
    if len(a) != len(b) or not a:
        return 0.0
    return sum(x * y for x, y in zip(a, b, strict=False))  # inputs are normalised


def content_hash(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()[:32]


class GeminiEmbedder:
    name = "gemini"
    simulated = False

    def __init__(self, settings: Settings):
        self.key = settings.gemini_api_key
        self.model = settings.gemini_embedding_model
        self.timeout = settings.ai_timeout_seconds

    async def embed(self, texts: list[str], task: str) -> list[list[float]]:
        task_type = "RETRIEVAL_QUERY" if task == "query" else "RETRIEVAL_DOCUMENT"
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:batchEmbedContents"
        out: list[list[float]] = []
        for i in range(0, len(texts), 100):
            body = {"requests": [{"model": f"models/{self.model}", "content": {"parts": [{"text": t[:MAX_CHARS]}]},
                                  "taskType": task_type, "outputDimensionality": DIMS} for t in texts[i:i + 100]]}
            try:
                async with httpx.AsyncClient(timeout=self.timeout) as c:
                    r = await c.post(url, json=body, headers={"x-goog-api-key": self.key})
            except httpx.HTTPError:
                raise EmbeddingError("The embedding service couldn't be reached.") from None
            if r.status_code >= 300:
                log.warning("embeddings status=%s", r.status_code)  # never log text
                raise EmbeddingError("The embedding service didn't respond properly.")
            try:
                vectors = [e["values"] for e in r.json()["embeddings"]]
            except (KeyError, TypeError, ValueError):
                raise EmbeddingError("The embedding service replied in an unexpected format.") from None
            out.extend(_normalise([float(x) for x in v]) for v in vectors)
        return out


_WORD = re.compile(r"[\w']+", re.UNICODE)
_STOP = {"the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "at", "is", "was", "it", "my", "we",
         "i", "you", "our", "me", "that", "this", "be", "are", "were", "from", "by", "as", "so", "about"}


def _tokens(text: str) -> list[str]:
    words = [w.lower().strip("'") for w in _WORD.findall(text)]
    words = [w[:-1] if len(w) > 4 and w.endswith("s") else w for w in words if w and w not in _STOP]
    return words + [f"{a} {b}" for a, b in zip(words, words[1:], strict=False)]


class DevEmbedder:
    """DEVELOPMENT ONLY: word-hashing vectors. Matches shared words, not meaning."""
    name = "dev"
    model = "dev-hash-768"
    simulated = True

    async def embed(self, texts: list[str], task: str) -> list[list[float]]:
        out = []
        for text in texts:
            v = [0.0] * DIMS
            for tok in _tokens(text[:MAX_CHARS]):
                h = hashlib.blake2b(tok.encode(), digest_size=8).digest()
                v[int.from_bytes(h[:4], "little") % DIMS] += 1.0 if h[4] & 1 else -1.0
            out.append(_normalise(v))
        return out


def get_embedder(settings: Settings | None = None) -> Embedder | None:
    settings = settings or get_settings()
    choice = settings.embedding_provider
    if choice in ("auto", "gemini") and settings.gemini_api_key:
        return GeminiEmbedder(settings)
    if choice in ("auto", "dev") and settings.is_dev:
        return DevEmbedder()
    return None


def search_status(settings: Settings | None = None) -> dict:
    e = get_embedder(settings)
    return {"available": e is not None, "simulated": bool(e and e.simulated), "provider": e.name if e else None}


async def embed_or_none(texts: list[str], task: str) -> tuple[Embedder, list[list[float]]] | None:
    """Best effort: indexing must never block saving. Returns None if no embedder or it failed."""
    e = get_embedder()
    if e is None or not texts:
        return None
    try:
        return e, await e.embed(texts, task)
    except EmbeddingError:
        return None
