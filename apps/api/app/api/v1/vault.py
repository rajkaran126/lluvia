"""Private Vault key material (spec §17.2).

The server stores only the Vault key *wrapped* (encrypted) on the device under the person's passphrase
and, separately, under their recovery code. It never receives the passphrase, the recovery code or the
unwrapped key, so it cannot read Vault entries — and cannot help recover them if both are lost.
"""

from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import AuditLog, JournalEntry, Profile, VaultKey
from app.schemas.journal import VaultKeyIn, VaultKeyOut, VaultReset, VaultRewrap
from app.services.circle import bump
from app.services.journal import aware, wipe_entry

router = APIRouter(prefix="/journal/vault", tags=["journal"])


async def _out(session: AsyncSession, key: VaultKey | None, owner_id) -> VaultKeyOut:
    n = await session.scalar(select(func.count()).select_from(JournalEntry).where(
        JournalEntry.owner_id == owner_id, JournalEntry.is_vault.is_(True), JournalEntry.deleted_at.is_(None))) or 0
    if key is None:
        return VaultKeyOut(configured=False, entry_count=n)
    return VaultKeyOut(
        configured=True, key_id=key.key_id, algorithm=key.algorithm, passphrase_kdf=key.passphrase_kdf,
        wrapped_key_passphrase=key.wrapped_key_passphrase,
        wrapped_key_passphrase_nonce=key.wrapped_key_passphrase_nonce, recovery_kdf=key.recovery_kdf,
        wrapped_key_recovery=key.wrapped_key_recovery, wrapped_key_recovery_nonce=key.wrapped_key_recovery_nonce,
        version=key.version, entry_count=n, updated_at=aware(key.updated_at))


@router.get("", response_model=VaultKeyOut)
async def get_vault(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    return await _out(session, await session.get(VaultKey, profile.id), profile.id)


@router.post("", response_model=VaultKeyOut, status_code=201)
async def set_up_vault(body: VaultKeyIn, profile: Profile = Depends(current_profile),
                       session: AsyncSession = Depends(get_session)):
    if await session.get(VaultKey, profile.id) is not None:
        raise ApiError(409, "vault_exists", "Your Private Vault is already set up.")
    key = VaultKey(owner_id=profile.id, **body.model_dump(mode="json", exclude_none=True))
    key.key_id = body.key_id
    session.add(key)
    session.add(AuditLog(actor_id=profile.id, action="vault.created", target_type="vault", target_id=str(profile.id)))
    await session.commit()
    return await _out(session, key, profile.id)


@router.put("", response_model=VaultKeyOut)
async def rewrap_vault(body: VaultRewrap, profile: Profile = Depends(current_profile),
                       session: AsyncSession = Depends(get_session)):
    """Change the passphrase or issue a new recovery code. Entries are untouched — the key inside is the same."""
    key = await session.get(VaultKey, profile.id)
    if key is None:
        raise ApiError(404, "vault_not_set_up", "Set up your Private Vault first.")
    if body.version != key.version:
        raise ApiError(409, "version_conflict", "Your Vault settings changed on another device. Unlock again and retry.",
                       {"current": (await _out(session, key, profile.id)).model_dump(mode="json")})
    if body.key_id != key.key_id:
        raise ApiError(409, "vault_key_mismatch", "That isn't the key for this Vault.")
    changed = []
    if body.passphrase_kdf:
        key.passphrase_kdf = body.passphrase_kdf.model_dump(mode="json", exclude_none=True)
        key.wrapped_key_passphrase = body.wrapped_key_passphrase
        key.wrapped_key_passphrase_nonce = body.wrapped_key_passphrase_nonce
        changed.append("passphrase")
    if body.recovery_kdf:
        key.recovery_kdf = body.recovery_kdf.model_dump(mode="json", exclude_none=True)
        key.wrapped_key_recovery = body.wrapped_key_recovery
        key.wrapped_key_recovery_nonce = body.wrapped_key_recovery_nonce
        changed.append("recovery_code")
    bump(key)
    session.add(AuditLog(actor_id=profile.id, action="vault.rewrapped", target_type="vault",
                         target_id=str(profile.id), metadata_={"changed": changed}))
    await session.commit()
    return await _out(session, key, profile.id)


@router.post("/reset", status_code=204)
async def reset_vault(body: VaultReset, profile: Profile = Depends(current_profile),
                      session: AsyncSession = Depends(get_session)):
    """For someone who has lost both their passphrase and recovery code: permanently erases every Vault entry
    and attachment and the key, so a new Vault can be created. Nothing in it can be recovered."""
    entries = (await session.scalars(select(JournalEntry).where(
        JournalEntry.owner_id == profile.id, JournalEntry.is_vault.is_(True), JournalEntry.deleted_at.is_(None)))).all()
    for e in entries:
        await wipe_entry(session, e)
    key = await session.get(VaultKey, profile.id)
    if key is not None:
        await session.delete(key)
    session.add(AuditLog(actor_id=profile.id, action="vault.reset", target_type="vault", target_id=str(profile.id),
                         metadata_={"entries_erased": len(entries)}))
    await session.commit()
    return Response(status_code=204)
