import uuid

import httpx

from app.core.config import Settings
from app.core.errors import ApiError


async def delete_supabase_auth_user(settings: Settings, user_id: uuid.UUID) -> None:
    """Delete the auth user via the Supabase Admin API (service role, server-side only)."""
    url = f"{settings.supabase_url.rstrip('/')}/auth/v1/admin/users/{user_id}"
    headers = {
        "apikey": settings.supabase_service_role_key,
        "Authorization": f"Bearer {settings.supabase_service_role_key}",
    }
    async with httpx.AsyncClient(timeout=10) as client:
        res = await client.delete(url, headers=headers)
    if res.status_code not in (200, 204, 404):
        raise ApiError(502, "account_deletion_failed", "We couldn't delete your account right now. Please try again.")
