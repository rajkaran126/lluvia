"""Authorised Journal AI (spec §15): assistance, saved reflections and search by meaning."""

import json
import uuid

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile, local_today
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import JournalEntry, JournalReflection, Profile
from app.schemas.intelligence import (
    JournalAssistOut, JournalAssistRequest, JournalSearchOut, ReflectionCreate, ReflectionOut, ScopeEntry,
    SemanticStatus,
)
from app.services import ai, embeddings
from app.services import journal_ai as jai
from app.services.usage import charge, meter_usage, refund

router = APIRouter(prefix="/journal/ai", tags=["journal-ai"])
ASSIST_LIMIT = "You've used this month's AI assistance."
DEV_NOTICE = ("Development assistant (not AI): “recorded” points are copied sentences and the reflection is a "
              "template. Configure an AI provider for real reflections.")


@router.post("/assist", response_model=JournalAssistOut)
async def assist(body: JournalAssistRequest, profile: Profile = Depends(current_profile),
                 session: AsyncSession = Depends(get_session)):
    await jai.require_access(session, profile)
    today = local_today(profile)
    scope: list[ScopeEntry] = []
    skipped = {"not_allowed": 0, "vault": 0, "sealed": 0, "over_limit": 0}
    items: list[dict] = []
    if body.task in jai.TEXT_TASKS:
        if not (body.text or "").strip():
            raise ApiError(422, "validation_failed", "Add the text to work on.")
    else:
        if body.vault_items and not body.vault_confirmed:
            raise ApiError(409, "vault_confirmation_required",
                           "Confirm that you want to share these Vault entries with the AI service for this request.")
        vault = await jai.vault_entries(session, profile.id, body.vault_items, body.vault_confirmed)
        vault_ids = {uuid.UUID(v["id"]) for v in vault}
        entries: list[JournalEntry] = []
        ids = [i for i in body.entry_ids if i not in vault_ids]
        if ids or not vault:
            entries, skipped = await jai.select_entries(session, profile.id, ids, body.start, body.end)
        if vault:
            skipped["vault"] = max(0, skipped["vault"] - len(vault))
        items = jai.entry_payload(entries) + vault
        if not items:
            raise ApiError(409, "no_authorised_entries",
                           "None of these entries allow AI. Open an entry and turn on “AI may read this entry”.",
                           {"skipped": skipped})
        scope = [ScopeEntry(id=uuid.UUID(i["id"]), date=i["date"], title=i.get("title"), vault=bool(i.get("vault")))
                 for i in items]

    key = f"assist:{uuid.uuid4()}"
    await charge(session, profile.id, "ai_assist", key, f"journal {body.task}", today, limit_message=ASSIST_LIMIT)
    await session.commit()
    try:
        res = await ai.run(ai.AIRequest(task="journal", system=jai.SYSTEM_PROMPT,
                                        prompt=jai.build_prompt(body.task, items, body.text),
                                        context={"task": body.task, "entries": items, "text": body.text}))
        recorded, generated = jai.parse_output(body.task, res.data, {i["id"] for i in items})
    except ApiError:
        await refund(session, profile.id, "ai_assist", key, today)
        await session.commit()
        raise
    used, limit = await meter_usage(session, profile.id, "ai_assist", today)
    await session.commit()
    return JournalAssistOut(
        task=body.task, recorded=recorded, generated=generated, scope=scope, skipped=skipped, provider=res.provider,
        notice=DEV_NOTICE if res.provider == "dev" else None, usage={"used": used, "limit": limit},
        # Vault-derived output isn't stored on the server (§17.3); text tools return text to put back in the entry.
        can_save=body.task not in jai.TEXT_TASKS and not body.vault_items)


@router.get("/search", response_model=JournalSearchOut)
async def search(q: str = Query(min_length=1, max_length=200), profile: Profile = Depends(current_profile),
                 session: AsyncSession = Depends(get_session)):
    await jai.require_access(session, profile)
    status = SemanticStatus(**embeddings.search_status())
    if not status.available:
        raise ApiError(503, "search_unavailable", "Search by meaning isn't available on this server yet.")
    hits, searched = await jai.search(session, profile.id, q)
    await session.commit()  # keep vectors computed for this search
    return JournalSearchOut(items=hits, searched=searched, search=status)


@router.get("/reflections", response_model=list[ReflectionOut])
async def list_reflections(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    rows = (await session.scalars(select(JournalReflection).where(JournalReflection.owner_id == profile.id)
                                  .order_by(JournalReflection.created_at.desc()).limit(100))).all()
    return [ReflectionOut.model_validate(r) for r in rows]


@router.post("/reflections", response_model=ReflectionOut, status_code=201)
async def save_reflection(body: ReflectionCreate, profile: Profile = Depends(current_profile),
                          session: AsyncSession = Depends(get_session)):
    """Save a generated reflection (kept apart from the entries themselves). Never from Vault entries."""
    if body.entry_ids:
        rows = (await session.scalars(select(JournalEntry).where(JournalEntry.id.in_(body.entry_ids)))).all()
        if len(rows) != len(set(body.entry_ids)) or any(e.owner_id != profile.id for e in rows):
            raise ApiError(404, "not_found", "Diary entry not found.")
        if any(e.is_vault for e in rows):
            raise ApiError(422, "vault_not_saved", "Reflections that use Vault entries aren't saved on the server.")
    r = JournalReflection(owner_id=profile.id, kind=body.kind, title=body.title.strip(), period_start=body.period_start,
                          period_end=body.period_end, entry_ids=list(dict.fromkeys(body.entry_ids)),
                          recorded=json.loads(json.dumps([p.model_dump() for p in body.recorded])),
                          reflection=body.reflection, provider=body.provider)
    session.add(r)
    await session.commit()
    return ReflectionOut.model_validate(r)


@router.delete("/reflections/{reflection_id}", status_code=204)
async def delete_reflection(reflection_id: uuid.UUID, profile: Profile = Depends(current_profile),
                            session: AsyncSession = Depends(get_session)):
    r = await session.get(JournalReflection, reflection_id)
    if r is None or r.owner_id != profile.id:
        raise ApiError(404, "not_found", "Reflection not found.")
    await session.delete(r)
    await session.commit()
    return Response(status_code=204)
