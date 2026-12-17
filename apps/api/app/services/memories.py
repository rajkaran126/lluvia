"""LLUVIA Memories (spec §18): storage helpers, duplicate detection, keyword and semantic search.

Every memory in the table was written or approved by its owner. Inferred suggestions (from Muse or a
diary excerpt) live as proposals until the person approves them; they never enter this table on their own.
"""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass

from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.models import Contact, Memory, MemoryEmbedding, MemorySource
from app.services import embeddings
from app.services.usage import plan_for

DUPLICATE_SIMILARITY = 0.93
BACKFILL_LIMIT = 200


def memory_text(m: Memory) -> str:
    return f"{m.title}\n{m.body}".strip()


def _norm(text: str) -> str:
    return re.sub(r"[\W_]+", " ", text.lower()).strip()


async def get_owned_memory(session: AsyncSession, owner_id: uuid.UUID, memory_id: uuid.UUID) -> Memory:
    m = await session.get(Memory, memory_id)
    if m is None or m.owner_id != owner_id:
        raise ApiError(404, "not_found", "Memory not found.")
    return m


async def check_contact(session: AsyncSession, owner_id: uuid.UUID, contact_id: uuid.UUID | None) -> Contact | None:
    if contact_id is None:
        return None
    c = await session.get(Contact, contact_id)
    if c is None or c.owner_id != owner_id or c.deleted_at is not None:
        raise ApiError(404, "not_found", "That person isn't in your Circle.")
    return c


async def check_limit(session: AsyncSession, owner_id: uuid.UUID) -> None:
    plan = await plan_for(session, owner_id)
    limit = int(plan.limits.get("memories", 100))
    count = await session.scalar(select(func.count()).select_from(Memory).where(Memory.owner_id == owner_id))
    if (count or 0) >= limit:
        raise ApiError(409, "memory_limit_reached",
                       f"You can keep up to {limit} memories on your plan. Delete some to add more.",
                       {"used": count, "limit": limit})


async def index_memory(session: AsyncSession, m: Memory) -> None:
    """Best effort: a memory is saved even if the embedding service is down; the worker backfills."""
    text = memory_text(m)
    h = embeddings.content_hash(text)
    existing = await session.get(MemoryEmbedding, m.id)
    e = embeddings.get_embedder()
    if e is None or (existing and existing.content_hash == h and existing.model == e.model):
        return
    got = await embeddings.embed_or_none([text], "document")
    if got is None:
        return
    embedder, [vector] = got
    if existing is None:
        session.add(MemoryEmbedding(memory_id=m.id, owner_id=m.owner_id, model=embedder.model, content_hash=h,
                                    embedding=vector))
    else:
        existing.model, existing.content_hash, existing.embedding = embedder.model, h, vector


async def backfill(session: AsyncSession, owner_id: uuid.UUID | None = None, limit: int = BACKFILL_LIMIT) -> int:
    """Embed memories that have no (or an out-of-date) vector. Returns how many were indexed."""
    e = embeddings.get_embedder()
    if e is None:
        return 0
    stmt = (select(Memory).outerjoin(MemoryEmbedding, MemoryEmbedding.memory_id == Memory.id)
            .where(or_(MemoryEmbedding.memory_id.is_(None), MemoryEmbedding.model != e.model)).limit(limit))
    if owner_id is not None:
        stmt = stmt.where(Memory.owner_id == owner_id)
    rows = (await session.scalars(stmt)).all()
    if not rows:
        return 0
    got = await embeddings.embed_or_none([memory_text(m) for m in rows], "document")
    if got is None:
        return 0
    embedder, vectors = got
    for m, v in zip(rows, vectors, strict=True):
        await session.execute(delete(MemoryEmbedding).where(MemoryEmbedding.memory_id == m.id))
        session.add(MemoryEmbedding(memory_id=m.id, owner_id=m.owner_id, model=embedder.model,
                                    content_hash=embeddings.content_hash(memory_text(m)), embedding=v))
    await session.flush()
    return len(rows)


async def find_duplicate(session: AsyncSession, owner_id: uuid.UUID, contact_id: uuid.UUID | None, title: str,
                         body: str, exclude_id: uuid.UUID | None = None) -> Memory | None:
    """Same person and the same words, or (with an embedder) nearly the same meaning."""
    stmt = select(Memory).where(Memory.owner_id == owner_id)
    stmt = stmt.where(Memory.contact_id == contact_id) if contact_id else stmt.where(Memory.contact_id.is_(None))
    if exclude_id:
        stmt = stmt.where(Memory.id != exclude_id)
    candidates = (await session.scalars(stmt.limit(2000))).all()
    target = _norm(f"{title} {body}")
    for m in candidates:
        if _norm(f"{m.title} {m.body}") == target:
            return m
    if not candidates:
        return None
    got = await embeddings.embed_or_none([f"{title}\n{body}".strip()], "document")
    if got is None:
        return None
    embedder, [q] = got
    vecs = dict((await session.execute(select(MemoryEmbedding.memory_id, MemoryEmbedding.embedding).where(
        MemoryEmbedding.memory_id.in_([m.id for m in candidates]), MemoryEmbedding.model == embedder.model))).all())
    best = max(candidates, key=lambda m: embeddings.cosine(q, vecs.get(m.id, [])))
    return best if embeddings.cosine(q, vecs.get(best.id, [])) >= DUPLICATE_SIMILARITY else None


@dataclass
class Hit:
    memory: Memory
    score: float


async def semantic_search(session: AsyncSession, owner_id: uuid.UUID, query: str, *,
                          contact_id: uuid.UUID | None = None, ai_only: bool = False, limit: int = 20) -> list[Hit] | None:
    """Ranks the owner's memories by meaning. None when no embedder is available."""
    e = embeddings.get_embedder()
    if e is None:
        return None
    await backfill(session, owner_id)
    got = await embeddings.embed_or_none([query], "query")
    if got is None:
        return None
    _, [q] = got
    stmt = (select(Memory, MemoryEmbedding.embedding).join(MemoryEmbedding, MemoryEmbedding.memory_id == Memory.id)
            .where(Memory.owner_id == owner_id, MemoryEmbedding.model == e.model))
    if contact_id:
        stmt = stmt.where(Memory.contact_id == contact_id)
    if ai_only:
        stmt = stmt.where(Memory.ai_allowed.is_(True))
    hits = [Hit(m, embeddings.cosine(q, v)) for m, v in (await session.execute(stmt)).all()]
    hits.sort(key=lambda h: (h.score, h.memory.is_pinned), reverse=True)
    return [h for h in hits if h.score > 0.05][:limit]


def keyword_filter(stmt, q: str):
    like = f"%{q.strip()[:100]}%"
    return stmt.where(or_(Memory.title.ilike(like), Memory.body.ilike(like)))


async def mark_source_deleted(session: AsyncSession, owner_id: uuid.UUID, entry_id: uuid.UUID, *, delete_memories: bool,
                              now) -> int:
    """A diary entry was deleted: keep its approved memories (recording that the source is gone) or delete them."""
    sources = (await session.scalars(select(MemorySource).where(
        MemorySource.owner_id == owner_id, MemorySource.source_type == "journal_entry",
        MemorySource.source_id == entry_id))).all()
    for s in sources:
        if delete_memories:
            m = await session.get(Memory, s.memory_id)
            if m is not None:
                await session.delete(m)
        else:
            s.source_deleted_at = now
    return len(sources)
