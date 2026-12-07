import uuid

from fastapi import APIRouter, Depends, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import AuditLog, Profile, UserDevice, utcnow
from app.schemas import DeviceOut, DeviceRegistration

router = APIRouter(prefix="/devices", tags=["devices"])


@router.get("", response_model=list[DeviceOut])
async def list_devices(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    result = await session.scalars(
        select(UserDevice)
        .where(UserDevice.user_id == profile.id, UserDevice.revoked_at.is_(None))
        .order_by(UserDevice.last_seen_at.desc())
    )
    return result.all()


@router.post("", response_model=DeviceOut, status_code=201)
async def register_device(
    body: DeviceRegistration,
    profile: Profile = Depends(current_profile),
    session: AsyncSession = Depends(get_session),
):
    device = UserDevice(user_id=profile.id, **body.model_dump())
    session.add(device)
    await session.commit()
    await session.refresh(device)
    return device


@router.delete("/{device_id}", status_code=204)
async def revoke_device(
    device_id: uuid.UUID,
    profile: Profile = Depends(current_profile),
    session: AsyncSession = Depends(get_session),
):
    device = await session.get(UserDevice, device_id)
    # Same 404 for "not yours" and "doesn't exist" — never confirm other users' ids.
    if device is None or device.user_id != profile.id or device.revoked_at is not None:
        raise ApiError(404, "not_found", "Device not found.")
    device.revoked_at = utcnow()
    session.add(AuditLog(actor_id=profile.id, action="device.revoked", target_type="device", target_id=str(device_id)))
    await session.commit()
    return Response(status_code=204)
