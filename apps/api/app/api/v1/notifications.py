"""Notification centre (spec §26.4) and push-token registration."""

import uuid

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import DevicePushToken, Notification, Profile, UserDevice, utcnow
from app.schemas.wishes import NotificationOut, NotificationPage, PushTokenIn

router = APIRouter(tags=["notifications"])


@router.get("/notifications", response_model=NotificationPage)
async def list_notifications(unread_only: bool = False, limit: int = Query(default=50, ge=1, le=200),
                             profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    stmt = select(Notification).where(Notification.owner_id == profile.id)
    if unread_only:
        stmt = stmt.where(Notification.read_at.is_(None))
    items = (await session.scalars(stmt.order_by(Notification.created_at.desc()).limit(limit))).all()
    unread = await session.scalar(select(func.count()).select_from(Notification).where(
        Notification.owner_id == profile.id, Notification.read_at.is_(None))) or 0
    return NotificationPage(items=[NotificationOut.model_validate(n) for n in items], unread=unread)


@router.post("/notifications/{notification_id}/read", response_model=NotificationOut)
async def mark_read(notification_id: uuid.UUID, profile: Profile = Depends(current_profile),
                    session: AsyncSession = Depends(get_session)):
    n = await session.get(Notification, notification_id)
    if n is None or n.owner_id != profile.id:
        raise ApiError(404, "not_found", "Notification not found.")
    n.read_at = n.read_at or utcnow()
    await session.commit()
    return n


@router.post("/notifications/read-all", status_code=204)
async def mark_all_read(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    await session.execute(update(Notification).where(Notification.owner_id == profile.id,
                                                     Notification.read_at.is_(None)).values(read_at=utcnow()))
    await session.commit()
    return Response(status_code=204)


@router.delete("/notifications/{notification_id}", status_code=204)
async def delete_notification(notification_id: uuid.UUID, profile: Profile = Depends(current_profile),
                              session: AsyncSession = Depends(get_session)):
    n = await session.get(Notification, notification_id)
    if n is None or n.owner_id != profile.id:
        raise ApiError(404, "not_found", "Notification not found.")
    await session.delete(n)
    await session.commit()
    return Response(status_code=204)


async def _owned_device(session: AsyncSession, owner_id: uuid.UUID, device_id: uuid.UUID) -> UserDevice:
    d = await session.get(UserDevice, device_id)
    if d is None or d.user_id != owner_id or d.revoked_at is not None:
        raise ApiError(404, "not_found", "Device not found.")
    return d


@router.put("/devices/{device_id}/push-token", status_code=204)
async def set_push_token(device_id: uuid.UUID, body: PushTokenIn, profile: Profile = Depends(current_profile),
                         session: AsyncSession = Depends(get_session)):
    """One token per device. A token seen on another device (the phone changed accounts) moves here."""
    device = await _owned_device(session, profile.id, device_id)
    await session.execute(delete(DevicePushToken).where(
        (DevicePushToken.token == body.token) | (DevicePushToken.device_id == device.id)))
    session.add(DevicePushToken(device_id=device.id, provider=body.provider, token=body.token))
    await session.commit()
    return Response(status_code=204)


@router.delete("/devices/{device_id}/push-token", status_code=204)
async def remove_push_token(device_id: uuid.UUID, profile: Profile = Depends(current_profile),
                            session: AsyncSession = Depends(get_session)):
    device = await _owned_device(session, profile.id, device_id)
    await session.execute(delete(DevicePushToken).where(DevicePushToken.device_id == device.id))
    await session.commit()
    return Response(status_code=204)
