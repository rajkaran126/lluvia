"""LLUVIA Muse (spec §20): conversations, turns and approval of proposed actions."""

import uuid

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile, local_today
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import AIAction, AIConversation, AIMessage, AuditLog, Profile, utcnow
from app.schemas.intelligence import (
    ActionOut, ConversationDetail, ConversationOut, MuseMessageIn, MuseMessageOut, MuseTurnOut,
)
from app.services import ai, muse
from app.services.usage import charge, has_feature, meter_usage, refund

router = APIRouter(prefix="/muse", tags=["muse"])
ASSIST_LIMIT = "You've used this month's AI assistance."
DEV_NOTICE = ("Development assistant (not AI): it recognises a few fixed phrasings. Configure an AI provider for "
              "the real Muse.")


async def _require(session, profile):
    if not await has_feature(session, profile.id, "muse"):
        raise ApiError(403, "plan_required", "Muse is part of LLUVIA Plus.")


async def _owned_conversation(session, owner_id, conversation_id) -> AIConversation:
    c = await session.get(AIConversation, conversation_id)
    if c is None or c.owner_id != owner_id:
        raise ApiError(404, "not_found", "Conversation not found.")
    return c


async def _owned_action(session, owner_id, action_id) -> AIAction:
    stmt = select(AIAction).where(AIAction.id == action_id).with_for_update().execution_options(populate_existing=True)
    a = await session.scalar(stmt)
    if a is None or a.owner_id != owner_id:
        raise ApiError(404, "not_found", "Suggestion not found.")
    return a


@router.get("/conversations", response_model=list[ConversationOut])
async def list_conversations(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    rows = (await session.scalars(select(AIConversation).where(AIConversation.owner_id == profile.id)
                                  .order_by(AIConversation.updated_at.desc()).limit(100))).all()
    return [ConversationOut.model_validate(c) for c in rows]


@router.post("/conversations", response_model=ConversationOut, status_code=201)
async def create_conversation(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    await _require(session, profile)
    c = AIConversation(owner_id=profile.id)
    session.add(c)
    await session.commit()
    return ConversationOut.model_validate(c)


@router.get("/conversations/{conversation_id}", response_model=ConversationDetail)
async def get_conversation(conversation_id: uuid.UUID, profile: Profile = Depends(current_profile),
                           session: AsyncSession = Depends(get_session)):
    c = await _owned_conversation(session, profile.id, conversation_id)
    msgs = (await session.scalars(select(AIMessage).where(AIMessage.conversation_id == c.id)
                                  .order_by(AIMessage.created_at).limit(500))).all()
    acts = (await session.scalars(select(AIAction).where(AIAction.conversation_id == c.id)
                                  .order_by(AIAction.created_at))).all()
    return ConversationDetail(**ConversationOut.model_validate(c).model_dump(),
                              messages=[MuseMessageOut.model_validate(m) for m in msgs],
                              actions=[ActionOut.model_validate(a) for a in acts])


@router.delete("/conversations/{conversation_id}", status_code=204)
async def delete_conversation(conversation_id: uuid.UUID, profile: Profile = Depends(current_profile),
                              session: AsyncSession = Depends(get_session)):
    c = await _owned_conversation(session, profile.id, conversation_id)
    await session.delete(c)
    await session.commit()
    return Response(status_code=204)


@router.post("/conversations/{conversation_id}/messages", response_model=MuseTurnOut)
async def send_message(conversation_id: uuid.UUID, body: MuseMessageIn, profile: Profile = Depends(current_profile),
                       session: AsyncSession = Depends(get_session)):
    await _require(session, profile)
    owner_id = profile.id  # attributes expire on rollback; keep the id
    conv = await _owned_conversation(session, owner_id, conversation_id)
    if not ai.ai_status()["available"]:
        raise ApiError(503, "ai_unavailable", "Muse isn't available on this server yet.")
    today = local_today(profile)
    key = f"assist:{uuid.uuid4()}"
    await charge(session, owner_id, "ai_assist", key, "Muse message", today, limit_message=ASSIST_LIMIT)
    await session.commit()
    try:
        msgs, actions, provider = await muse.run_turn(session, profile, conv, body.text, today)
    except ApiError:
        await session.rollback()
        await refund(session, owner_id, "ai_assist", key, today)
        await session.commit()
        raise
    await session.commit()
    used, limit = await meter_usage(session, profile.id, "ai_assist", today)
    return MuseTurnOut(conversation=ConversationOut.model_validate(conv),
                       messages=[MuseMessageOut.model_validate(m) for m in msgs],
                       actions=[ActionOut.model_validate(a) for a in actions], provider=provider,
                       notice=DEV_NOTICE if provider == "dev" else None, usage={"used": used, "limit": limit})


@router.get("/actions", response_model=list[ActionOut])
async def list_actions(status: str | None = Query(default="proposed", max_length=20),
                       profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    stmt = select(AIAction).where(AIAction.owner_id == profile.id)
    if status and status != "all":
        stmt = stmt.where(AIAction.status == status)
    rows = (await session.scalars(stmt.order_by(AIAction.created_at.desc()).limit(100))).all()
    return [ActionOut.model_validate(a) for a in rows]


@router.post("/actions/{action_id}/approve", response_model=ActionOut)
async def approve(action_id: uuid.UUID, profile: Profile = Depends(current_profile),
                  session: AsyncSession = Depends(get_session)):
    """Run a proposal the person approved. Everything is re-checked now; nothing is sent to anyone."""
    owner_id = profile.id  # attributes expire on rollback; keep the id
    a = await _owned_action(session, owner_id, action_id)
    if a.status != "proposed":
        raise ApiError(409, "action_decided", "This suggestion has already been handled.")
    now = utcnow()
    if muse.expired(a, now):
        a.status, a.decided_at = "expired", now
        await session.commit()
        raise ApiError(409, "action_expired", "This suggestion is more than a week old. Ask Muse again.")
    try:
        a.result = await muse.execute_action(session, profile, a, local_today(profile))
        a.status = "executed"
    except (muse.ToolError, ApiError) as err:
        message = (err.message if isinstance(err, ApiError) else str(err))[:300]
        await session.rollback()
        a = await _owned_action(session, owner_id, action_id)
        a.status, a.error = "failed", message
    a.decided_at = now
    session.add(AuditLog(actor_id=owner_id, action=f"muse.action.{a.status}", target_type="ai_action",
                         target_id=str(a.id), metadata_={"kind": a.kind}))
    await session.commit()
    return ActionOut.model_validate(a)


@router.post("/actions/{action_id}/reject", response_model=ActionOut)
async def reject(action_id: uuid.UUID, profile: Profile = Depends(current_profile),
                 session: AsyncSession = Depends(get_session)):
    a = await _owned_action(session, profile.id, action_id)
    if a.status != "proposed":
        raise ApiError(409, "action_decided", "This suggestion has already been handled.")
    a.status, a.decided_at = "rejected", utcnow()
    await session.commit()
    return ActionOut.model_validate(a)
