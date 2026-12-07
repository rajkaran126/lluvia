import uuid

from fastapi import APIRouter, Depends, Response
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import Contact, ContactGroup, ContactGroupMember, Profile
from app.schemas.circle import GroupCreate, GroupMembers, GroupOut, GroupUpdate
from app.services import circle

router = APIRouter(prefix="/groups", tags=["contact groups"])
MAX_GROUPS = 50


async def _owned_group(session: AsyncSession, owner_id: uuid.UUID, group_id: uuid.UUID) -> ContactGroup:
    group = await session.get(ContactGroup, group_id)
    if group is None or group.owner_id != owner_id:
        raise ApiError(404, "not_found", "Group not found.")
    return group


async def _member_count(session: AsyncSession, group_id: uuid.UUID) -> int:
    return await session.scalar(
        select(func.count()).select_from(ContactGroupMember)
        .join(Contact, Contact.id == ContactGroupMember.contact_id)
        .where(ContactGroupMember.group_id == group_id, Contact.deleted_at.is_(None))
    ) or 0


async def _name_taken(session: AsyncSession, owner_id: uuid.UUID, name: str, exclude: uuid.UUID | None = None) -> bool:
    groups = (await session.scalars(select(ContactGroup).where(ContactGroup.owner_id == owner_id))).all()
    return any(g.name.casefold() == name.casefold() and g.id != exclude for g in groups)


@router.get("", response_model=list[GroupOut])
async def list_groups(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    groups = (await session.scalars(select(ContactGroup).where(ContactGroup.owner_id == profile.id)
                                    .order_by(ContactGroup.name))).all()
    return [GroupOut(id=g.id, name=g.name, member_count=await _member_count(session, g.id), version=g.version)
            for g in groups]


@router.post("", response_model=GroupOut, status_code=201)
async def create_group(body: GroupCreate, profile: Profile = Depends(current_profile),
                       session: AsyncSession = Depends(get_session)):
    name = " ".join(body.name.split())
    count = await session.scalar(select(func.count()).select_from(ContactGroup)
                                 .where(ContactGroup.owner_id == profile.id)) or 0
    if count >= MAX_GROUPS:
        raise ApiError(409, "group_limit_reached", f"You can have up to {MAX_GROUPS} groups.")
    if await _name_taken(session, profile.id, name):
        raise ApiError(409, "group_exists", "You already have a group with that name.")
    group = ContactGroup(owner_id=profile.id, name=name)
    session.add(group)
    await session.commit()
    return GroupOut(id=group.id, name=group.name, member_count=0, version=group.version)


@router.patch("/{group_id}", response_model=GroupOut)
async def rename_group(group_id: uuid.UUID, body: GroupUpdate, profile: Profile = Depends(current_profile),
                       session: AsyncSession = Depends(get_session)):
    group = await _owned_group(session, profile.id, group_id)
    if body.version != group.version:
        raise circle.conflict("group", {"id": str(group.id), "name": group.name, "version": group.version})
    name = " ".join(body.name.split())
    if await _name_taken(session, profile.id, name, exclude=group.id):
        raise ApiError(409, "group_exists", "You already have a group with that name.")
    group.name = name
    circle.bump(group)
    await session.commit()
    return GroupOut(id=group.id, name=group.name, member_count=await _member_count(session, group.id),
                    version=group.version)


@router.delete("/{group_id}", status_code=204)
async def delete_group(group_id: uuid.UUID, profile: Profile = Depends(current_profile),
                       session: AsyncSession = Depends(get_session)):
    """Deletes the group only. The people in it stay in your Circle."""
    group = await _owned_group(session, profile.id, group_id)
    await session.execute(delete(ContactGroupMember).where(ContactGroupMember.group_id == group.id))
    await session.delete(group)
    await session.commit()
    return Response(status_code=204)


@router.post("/{group_id}/members", response_model=GroupOut)
async def add_members(group_id: uuid.UUID, body: GroupMembers, profile: Profile = Depends(current_profile),
                      session: AsyncSession = Depends(get_session)):
    group = await _owned_group(session, profile.id, group_id)
    ids = list(dict.fromkeys(body.contact_ids))
    owned = set((await session.scalars(select(Contact.id).where(
        Contact.owner_id == profile.id, Contact.id.in_(ids), Contact.deleted_at.is_(None)))).all())
    if len(owned) != len(ids):
        raise ApiError(404, "not_found", "Some contacts were not found.")
    existing = set((await session.scalars(select(ContactGroupMember.contact_id).where(
        ContactGroupMember.group_id == group.id))).all())
    for cid in ids:
        if cid not in existing:
            session.add(ContactGroupMember(group_id=group.id, contact_id=cid))
    await session.commit()
    return GroupOut(id=group.id, name=group.name, member_count=await _member_count(session, group.id),
                    version=group.version)


@router.delete("/{group_id}/members/{contact_id}", status_code=204)
async def remove_member(group_id: uuid.UUID, contact_id: uuid.UUID, profile: Profile = Depends(current_profile),
                        session: AsyncSession = Depends(get_session)):
    group = await _owned_group(session, profile.id, group_id)
    await session.execute(delete(ContactGroupMember).where(
        ContactGroupMember.group_id == group.id, ContactGroupMember.contact_id == contact_id))
    await session.commit()
    return Response(status_code=204)
