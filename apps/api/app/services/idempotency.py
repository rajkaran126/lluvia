"""Idempotency-Key support: a retried request returns the original response instead of repeating work."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.models import IdempotencyKey


def check_key(key: str | None) -> str | None:
    if key is None:
        return None
    key = key.strip()
    if not 8 <= len(key) <= 128:
        raise ApiError(422, "validation_failed", "Idempotency-Key must be 8–128 characters.")
    return key


async def replay(session: AsyncSession, owner_id: uuid.UUID, key: str | None, endpoint: str) -> JSONResponse | None:
    if not key:
        return None
    row = await session.get(IdempotencyKey, (owner_id, key))
    if row is None:
        return None
    if row.endpoint != endpoint:
        raise ApiError(409, "idempotency_key_reused", "This Idempotency-Key was already used for another request.")
    return JSONResponse(status_code=row.response_status, content=row.response_body)


def remember(session: AsyncSession, owner_id: uuid.UUID, key: str | None, endpoint: str, status: int,
             body: Any) -> None:
    """Store in the same transaction as the work, so both commit or neither does."""
    if key:
        session.add(IdempotencyKey(owner_id=owner_id, key=key, endpoint=endpoint, response_status=status,
                                   response_body=jsonable_encoder(body)))
