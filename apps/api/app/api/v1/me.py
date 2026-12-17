from datetime import date

from fastapi import APIRouter, Depends, Response
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile, local_today
from app.core.config import Settings, get_settings
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import AuditLog, JournalEntryEmbedding, Profile, UserPreferences, utcnow
from app.schemas import (
    AccountDeletionRequest, EntitlementsOut, NotificationPreferences, PreferencesOut, PreferencesUpdate,
    ProfileOut, ProfileUpdate,
)
from app.services.entitlements import compute_entitlements
from app.services.flow import resync_owner_reminders
from app.services.media import CARD_BUCKET, LocalMediaStore, get_media_store
from app.services.moments import CELEBRATION_BUCKET
from app.services.supabase_admin import delete_supabase_auth_user

router = APIRouter(prefix="/me", tags=["profile"])


@router.get("", response_model=ProfileOut)
async def get_me(profile: Profile = Depends(current_profile)):
    return profile


@router.patch("", response_model=ProfileOut)
async def update_me(
    patch: ProfileUpdate,
    profile: Profile = Depends(current_profile),
    session: AsyncSession = Depends(get_session),
):
    changes = patch.model_dump(exclude_unset=True)
    for field, value in changes.items():
        setattr(profile, field, value)
    if changes:
        profile.version += 1
        profile.updated_at = utcnow()
        session.add(AuditLog(actor_id=profile.id, action="profile.updated", target_type="profile",
                             target_id=str(profile.id), metadata_={"fields": sorted(changes)}))
        if "timezone" in changes:  # reminders to yourself follow your timezone
            await resync_owner_reminders(session, profile.id)
        await session.commit()
        await session.refresh(profile)
    return profile


def _prefs_out(prefs: UserPreferences) -> PreferencesOut:
    return PreferencesOut(
        notifications=NotificationPreferences(**prefs.notifications),
        hide_journal_previews=prefs.hide_journal_previews,
        reduce_motion=prefs.reduce_motion,
        journal_ai_enabled=prefs.journal_ai_enabled,
        memory_ai_enabled=prefs.memory_ai_enabled,
        on_this_day_enabled=prefs.on_this_day_enabled,
        on_this_day_excluded_dates=sorted(date.fromisoformat(d) for d in prefs.on_this_day_excluded_dates or []),
        vault_auto_lock_minutes=prefs.vault_auto_lock_minutes,
    )


@router.get("/preferences", response_model=PreferencesOut)
async def get_preferences(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    prefs = await session.get(UserPreferences, profile.id)
    return _prefs_out(prefs)


@router.patch("/preferences", response_model=PreferencesOut)
async def update_preferences(
    patch: PreferencesUpdate,
    profile: Profile = Depends(current_profile),
    session: AsyncSession = Depends(get_session),
):
    prefs = await session.get(UserPreferences, profile.id)
    changes = patch.model_dump(exclude_unset=True)
    if "on_this_day_excluded_dates" in changes:
        changes["on_this_day_excluded_dates"] = sorted({d.isoformat() for d in changes["on_this_day_excluded_dates"] or []})
    for field, value in changes.items():
        if value is None:
            raise ApiError(422, "validation_failed", f"{field} can't be empty.")
        setattr(prefs, field, value)
    if changes:
        prefs.version += 1
        prefs.updated_at = utcnow()
        if "notifications" in changes:  # the reminder time may have changed
            await session.flush()
            await resync_owner_reminders(session, profile.id)
        if changes.get("journal_ai_enabled") is False:  # turning Journal AI off removes its search index
            await session.execute(delete(JournalEntryEmbedding).where(JournalEntryEmbedding.owner_id == profile.id))
        await session.commit()
        await session.refresh(prefs)
    return _prefs_out(prefs)


@router.delete("", status_code=204)
async def delete_me(
    body: AccountDeletionRequest,
    profile: Profile = Depends(current_profile),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    """Permanently delete the caller's account and everything it owns.

    In Supabase, deleting the auth user cascades to profiles and every owned
    table. Without a service-role key (local SQLite dev) the profile row is
    deleted directly, which cascades the same way.
    """
    user_id = profile.id
    # Diary photos and voice notes live outside the database; remove them first.
    try:
        store = get_media_store()
    except ApiError:  # media storage not configured on this server, so no files were ever stored
        store = None
    if store is not None:
        await store.delete_owner(user_id)
        if not isinstance(store, LocalMediaStore):  # the local store keeps card images in the same folder
            await get_media_store(CARD_BUCKET).delete_owner(user_id)
            await get_media_store(CELEBRATION_BUCKET).delete_owner(user_id)
    if settings.supabase_url and settings.supabase_service_role_key:
        await delete_supabase_auth_user(settings, user_id)
    else:
        await session.delete(profile)
    # Audit row survives deletion (actor_id is nulled by FK) and holds no content.
    session.add(AuditLog(actor_id=None, action="account.deleted", target_type="profile", target_id=str(user_id)))
    await session.commit()
    return Response(status_code=204)


@router.get("/entitlements", response_model=EntitlementsOut)
async def get_entitlements(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    return await compute_entitlements(session, profile.id, local_today(profile))
