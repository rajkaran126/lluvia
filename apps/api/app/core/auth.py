import uuid
from dataclasses import dataclass
from functools import lru_cache

import jwt
from fastapi import Depends, Header
from starlette.concurrency import run_in_threadpool

from app.core.config import Settings, get_settings
from app.core.errors import ApiError

DEV_TOKEN_PREFIX = "dev-"


@dataclass(frozen=True)
class CurrentUser:
    id: uuid.UUID
    email: str | None
    display_name_hint: str | None
    is_dev_session: bool = False


@lru_cache
def _jwks_client(supabase_url: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(f"{supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json", cache_keys=True)


async def _decode_supabase_jwt(token: str, settings: Settings) -> dict:
    options = {"require": ["sub", "exp"]}
    if settings.supabase_jwt_secret:
        return jwt.decode(
            token, settings.supabase_jwt_secret, algorithms=["HS256"],
            audience=settings.supabase_jwt_audience, options=options,
        )
    if settings.supabase_url:
        client = _jwks_client(settings.supabase_url)
        signing_key = await run_in_threadpool(client.get_signing_key_from_jwt, token)
        return jwt.decode(
            token, signing_key.key, algorithms=["ES256", "RS256"],
            audience=settings.supabase_jwt_audience, options=options,
        )
    raise ApiError(503, "auth_not_configured", "Authentication is not configured on this server.")


async def get_current_user(
    authorization: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> CurrentUser:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise ApiError(401, "unauthenticated", "Sign in to continue.")
    token = authorization.split(" ", 1)[1].strip()

    if token.startswith(DEV_TOKEN_PREFIX):
        # Config validation guarantees this is never reachable in staging/production.
        if not settings.auth_dev_bypass:
            raise ApiError(401, "unauthenticated", "Development tokens are disabled.")
        try:
            user_id = uuid.UUID(token[len(DEV_TOKEN_PREFIX):])
        except ValueError:
            raise ApiError(401, "unauthenticated", "Malformed development token.")
        return CurrentUser(id=user_id, email=None, display_name_hint=None, is_dev_session=True)

    try:
        claims = await _decode_supabase_jwt(token, settings)
        user_id = uuid.UUID(claims["sub"])
    except ApiError:
        raise
    except (jwt.PyJWTError, ValueError, KeyError):
        raise ApiError(401, "unauthenticated", "Your session has expired. Please sign in again.")

    meta = claims.get("user_metadata") or {}
    return CurrentUser(
        id=user_id,
        email=claims.get("email"),
        display_name_hint=meta.get("display_name") or meta.get("full_name"),
    )
