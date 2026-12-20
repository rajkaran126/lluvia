"""Wishes — greetings studio (spec §21). Every AI result is saved as an editable draft and a version;
nothing is ever sent from here."""

import base64
import json
import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Header, Query, Response
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import current_profile, local_today
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import Card, Greeting, GreetingVersion, Profile, ScheduledJob, Template, utcnow
from app.schemas.wishes import (
    AIStatusOut, AIUsage, ContextUsedOut, GenerateOut, GenerateRequest, GreetingCreate, GreetingOut, GreetingPage, GreetingUpdate,
    GreetingVersionOut, TemplateCreate, TemplateOut, TransformOut, TransformRequest,
)
from app.services import ai, idempotency
from app.services import template_catalog as catalog
from app.services.circle import bump, conflict
from app.services.greetings import (
    SYSTEM_PROMPT, add_version, clean_text, dev_notice, generation_prompt, get_owned_greeting,
    greetings_out, recipient_for, transform_prompt, validate_links,
)
from app.services.intelligence import contact_context, style_block, writing_style
from app.services.usage import charge, meter_usage, refund, has_feature

router = APIRouter(tags=["wishes"])
LIMIT_MESSAGE = "You've used this month's AI greetings. Your allowance resets on the 1st; you can still write your own."


async def _out(session: AsyncSession, g: Greeting) -> GreetingOut:
    return (await greetings_out(session, [g]))[0]


@router.get("/wishes/ai", response_model=AIStatusOut)
async def ai_availability(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    used, limit = await meter_usage(session, profile.id, "ai_greetings", local_today(profile))
    return AIStatusOut(**ai.ai_status(), usage=AIUsage(used=used, limit=limit))


# ---------------------------------------------------------------------------
# Greetings
# ---------------------------------------------------------------------------
def _cursor(g: Greeting) -> str:
    return base64.urlsafe_b64encode(json.dumps([g.updated_at.isoformat(), str(g.id)]).encode()).decode()


@router.get("/greetings", response_model=GreetingPage)
async def list_greetings(
    q: str | None = Query(default=None, max_length=100),
    favourite: bool | None = None,
    contact_id: uuid.UUID | None = None,
    occasion: str | None = Query(default=None, max_length=30),
    limit: int = Query(default=30, ge=1, le=100),
    cursor: str | None = Query(default=None, max_length=200),
    profile: Profile = Depends(current_profile),
    session: AsyncSession = Depends(get_session),
):
    stmt = select(Greeting).where(Greeting.owner_id == profile.id, Greeting.deleted_at.is_(None))
    if q:
        like = f"%{q.strip().lower()}%"
        from sqlalchemy import func
        stmt = stmt.where(or_(func.lower(Greeting.body).like(like), func.lower(Greeting.recipient_name).like(like)))
    if favourite is not None:
        stmt = stmt.where(Greeting.is_favourite.is_(favourite))
    if contact_id:
        stmt = stmt.where(Greeting.contact_id == contact_id)
    if occasion:
        stmt = stmt.where(Greeting.occasion == occasion)
    if cursor:
        try:
            ts, gid = json.loads(base64.urlsafe_b64decode(cursor.encode()))
            ts_dt, gid_u = datetime.fromisoformat(ts), uuid.UUID(gid)
        except (ValueError, TypeError):
            raise ApiError(422, "validation_failed", "Invalid cursor.")
        stmt = stmt.where(or_(Greeting.updated_at < ts_dt, and_(Greeting.updated_at == ts_dt, Greeting.id > gid_u)))
    rows = (await session.scalars(stmt.order_by(Greeting.updated_at.desc(), Greeting.id).limit(limit + 1))).all()
    items = await greetings_out(session, list(rows[:limit]))
    return GreetingPage(items=items, next_cursor=_cursor(rows[limit - 1]) if len(rows) > limit else None)


@router.post("/greetings", response_model=GreetingOut, status_code=201)
async def create_greeting(body: GreetingCreate, profile: Profile = Depends(current_profile),
                          session: AsyncSession = Depends(get_session)):
    await validate_links(session, profile.id, body.contact_id, body.occasion_id)
    text, source = body.body.strip(), "manual"
    fields = body.model_dump(exclude={"body", "template_id", "options"})
    if body.template_id:
        tpl = await _template(session, profile.id, body.template_id)
        if tpl["kind"] != "greeting":
            raise ApiError(422, "validation_failed", "That's a card template.")
        contact, _, _ = await contact_context(session, profile.id, body.contact_id, False)
        fields["recipient_name"] = recipient_for(contact, body.recipient_name)
        text = catalog.fill_name(tpl["body"], fields["recipient_name"])
        source = "template"
        fields.update({k: tpl[k] for k in ("occasion", "tone", "language") if tpl.get(k)})
    g = Greeting(owner_id=profile.id, body=text, source=source, options=body.options.model_dump(), **fields)
    session.add(g)
    await session.flush()
    if text:
        await add_version(session, g, text, "template" if source == "template" else "manual", None)
    await session.commit()
    return await _out(session, g)


@router.get("/greetings/{greeting_id}", response_model=GreetingOut)
async def get_greeting(greeting_id: uuid.UUID, profile: Profile = Depends(current_profile),
                       session: AsyncSession = Depends(get_session)):
    return await _out(session, await get_owned_greeting(session, profile.id, greeting_id))


@router.patch("/greetings/{greeting_id}", response_model=GreetingOut)
async def update_greeting(greeting_id: uuid.UUID, body: GreetingUpdate, profile: Profile = Depends(current_profile),
                          session: AsyncSession = Depends(get_session)):
    g = await get_owned_greeting(session, profile.id, greeting_id, lock=True)
    if body.version != g.version:
        raise conflict("greeting", (await _out(session, g)).model_dump(mode="json"))
    changes = {k: getattr(body, k) for k in body.model_fields_set if k != "version"}
    if "contact_id" in changes or "occasion_id" in changes:
        await validate_links(session, profile.id, changes.get("contact_id"), changes.get("occasion_id"))
    for nullable_not in ("occasion", "tone", "length", "language", "is_favourite", "options"):
        if nullable_not in changes and changes[nullable_not] is None:
            raise ApiError(422, "validation_failed", f"{nullable_not} can't be empty.")
    new_body = changes.pop("body", None)
    if "options" in changes:
        changes["options"] = body.options.model_dump()
    for k, v in changes.items():
        setattr(g, k, v)
    if new_body is not None and new_body != g.body:
        g.body = new_body
        # Autosave coalesces: consecutive manual edits within 10 minutes update one version.
        last = await session.scalar(select(GreetingVersion).where(GreetingVersion.greeting_id == g.id)
                                    .order_by(GreetingVersion.created_at.desc()).limit(1))
        if last is not None and last.change == "manual" and (utcnow() - _aware(last.created_at)).total_seconds() < 600:
            last.body = new_body
        elif new_body.strip():
            await add_version(session, g, new_body, "manual", None)
    bump(g)
    await session.commit()
    return await _out(session, g)


def _aware(dt: datetime) -> datetime:
    from datetime import UTC
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


@router.delete("/greetings/{greeting_id}", status_code=204)
async def delete_greeting(greeting_id: uuid.UUID, profile: Profile = Depends(current_profile),
                          session: AsyncSession = Depends(get_session)):
    g = await get_owned_greeting(session, profile.id, greeting_id, lock=True)
    active = await session.scalar(select(ScheduledJob.id).where(
        ScheduledJob.greeting_id == g.id, ScheduledJob.status.in_(("scheduled", "approval_required", "queued",
                                                                   "processing"))).limit(1))
    if active:
        raise ApiError(409, "greeting_scheduled", "This greeting is scheduled. Cancel the schedule in Flow first.")
    await session.delete(g)
    await session.commit()
    return Response(status_code=204)


@router.get("/greetings/{greeting_id}/versions", response_model=list[GreetingVersionOut])
async def list_versions(greeting_id: uuid.UUID, profile: Profile = Depends(current_profile),
                        session: AsyncSession = Depends(get_session)):
    g = await get_owned_greeting(session, profile.id, greeting_id)
    return (await session.scalars(select(GreetingVersion).where(GreetingVersion.greeting_id == g.id)
                                  .order_by(GreetingVersion.created_at.desc()))).all()


@router.post("/greetings/{greeting_id}/versions/{version_id}/restore", response_model=GreetingOut)
async def restore_version(greeting_id: uuid.UUID, version_id: uuid.UUID, profile: Profile = Depends(current_profile),
                          session: AsyncSession = Depends(get_session)):
    g = await get_owned_greeting(session, profile.id, greeting_id, lock=True)
    v = await session.get(GreetingVersion, version_id)
    if v is None or v.greeting_id != g.id:
        raise ApiError(404, "not_found", "Version not found.")
    g.body, g.language = v.body, v.language
    if v.tone:
        g.tone = v.tone
    bump(g)
    await session.commit()
    return await _out(session, g)


# ---------------------------------------------------------------------------
# AI
# ---------------------------------------------------------------------------
@router.post("/greetings/generate", response_model=GenerateOut)
async def generate(body: GenerateRequest, profile: Profile = Depends(current_profile),
                   session: AsyncSession = Depends(get_session),
                   idempotency_key: str | None = Header(default=None)):
    key = idempotency.check_key(idempotency_key)
    if (cached := await idempotency.replay(session, profile.id, key, "greetings.generate")) is not None:
        return cached
    today = local_today(profile)
    existing = await get_owned_greeting(session, profile.id, body.greeting_id) if body.greeting_id else None
    await validate_links(session, profile.id, body.contact_id, body.occasion_id)
    query = " ".join(x for x in (body.occasion.replace("_", " "), body.custom_occasion, body.notes) if x)
    contact, ctx, used = await contact_context(session, profile.id, body.contact_id, body.options.use_contact_details,
                                               query=query, exclude_greeting=body.greeting_id)
    recipient = recipient_for(contact, body.recipient_name)
    examples = await writing_style(session, profile.id) if body.options.use_writing_style else []
    used.writing_style = bool(examples)

    charge_key = f"ai:{key or uuid.uuid4()}"
    await charge(session, profile.id, "ai_greetings", charge_key, "greeting generation", today,
                 limit_message=LIMIT_MESSAGE)
    await session.commit()  # the charge counts before the (slow) provider call

    req = ai.AIRequest(
        task="generate", system=SYSTEM_PROMPT,
        prompt=generation_prompt(occasion=body.occasion, custom_occasion=body.custom_occasion, language=body.language,
                                 tone=body.tone, length=body.length, options=body.options.model_dump(),
                                 recipient=recipient, contact_ctx=ctx, notes=body.notes, count=body.count,
                                 style=style_block(examples)),
        context={"occasion": body.occasion, "custom_occasion": body.custom_occasion, "tone": body.tone,
                 "length": body.length, "recipient_name": recipient, "emoji": body.options.emoji,
                 "count": body.count, "nonce": charge_key,
                 "memory_titles": [m["title"] for m in used.memories]})
    try:
        result = await ai.run(req)
        texts = [t for t in (clean_text(x) for x in (result.data.get("greetings") or [])) if t][: body.count]
        if not texts:
            raise ApiError(502, "ai_failed", "Couldn't write that just now. Nothing was used from your allowance — try again.")
    except ApiError:
        await refund(session, profile.id, "ai_greetings", charge_key, today)
        await session.commit()
        raise

    g = existing
    if g is None:
        g = Greeting(owner_id=profile.id, source="ai", body=texts[0], options=body.options.model_dump(),
                     **body.model_dump(exclude={"greeting_id", "notes", "count", "options", "recipient_name"}),
                     recipient_name=recipient)
        session.add(g)
        await session.flush()
        change = "generated"
    else:
        for k in ("contact_id", "occasion_id", "occasion", "custom_occasion", "language", "tone", "length"):
            setattr(g, k, getattr(body, k))
        g.options, g.recipient_name, g.body, g.source = body.options.model_dump(), recipient, texts[0], "ai"
        bump(g)
        change = "regenerated"
    versions = [await add_version(session, g, t, change, result.provider) for t in texts]
    used_n, limit = await meter_usage(session, profile.id, "ai_greetings", today)
    out = GenerateOut(greeting=await _out(session, g), variations=[GreetingVersionOut.model_validate(v) for v in versions],
                      provider=result.provider, notice=dev_notice(result.provider, body.language),
                      usage=AIUsage(used=used_n, limit=limit), context_used=ContextUsedOut(**used.as_dict()))
    idempotency.remember(session, profile.id, key, "greetings.generate", 200, out.model_dump(mode="json"))
    await session.commit()
    return out


@router.post("/greetings/{greeting_id}/transform", response_model=TransformOut)
async def transform(greeting_id: uuid.UUID, body: TransformRequest, profile: Profile = Depends(current_profile),
                    session: AsyncSession = Depends(get_session)):
    g = await get_owned_greeting(session, profile.id, greeting_id)
    if body.version != g.version:
        raise conflict("greeting", (await _out(session, g)).model_dump(mode="json"))
    if not g.body.strip():
        raise ApiError(422, "validation_failed", "Write or generate a greeting first.")
    today = local_today(profile)
    charge_key = f"ai:{uuid.uuid4()}"
    await charge(session, profile.id, "ai_greetings", charge_key, f"greeting {body.action}", today,
                 limit_message=LIMIT_MESSAGE)
    await session.commit()
    req = ai.AIRequest(task=body.action, system=SYSTEM_PROMPT,
                       prompt=transform_prompt(body.action, g.body, body.language, body.tone, g.language),
                       context={"text": g.body})
    try:
        result = await ai.run(req)
        text = clean_text(result.data.get("text"))
        if not text:
            raise ApiError(502, "ai_failed", "Couldn't do that just now. Nothing was used from your allowance — try again.")
    except ApiError:
        await refund(session, profile.id, "ai_greetings", charge_key, today)
        await session.commit()
        raise
    g = await get_owned_greeting(session, profile.id, greeting_id, lock=True)
    if body.version != g.version:  # edited on another device while the AI was working
        await refund(session, profile.id, "ai_greetings", charge_key, today)
        await session.commit()
        raise conflict("greeting", (await _out(session, g)).model_dump(mode="json"))
    if body.action == "translate":
        g.language = body.language
    if body.action == "tone":
        g.tone = body.tone
    g.body = text
    bump(g)
    v = await add_version(session, g, text, {"translate": "translated", "grammar": "grammar", "tone": "tone"}[body.action],
                          result.provider)
    used, limit = await meter_usage(session, profile.id, "ai_greetings", today)
    await session.commit()
    return TransformOut(greeting=await _out(session, g), version=GreetingVersionOut.model_validate(v),
                        provider=result.provider, notice=dev_notice(result.provider, g.language),
                        usage=AIUsage(used=used, limit=limit))


# ---------------------------------------------------------------------------
# Templates
# ---------------------------------------------------------------------------
async def _template(session: AsyncSession, owner_id: uuid.UUID, template_id: str) -> dict:
    if template_id in catalog.BY_ID:
        if template_id in catalog.PREMIUM_IDS and not await has_feature(session, owner_id, "premium_templates"):
            raise ApiError(403, "plan_required", "This template is part of LLUVIA Plus.")
        return catalog.BY_ID[template_id]
    try:
        tid = uuid.UUID(template_id)
    except ValueError:
        raise ApiError(404, "not_found", "Template not found.")
    t = await session.get(Template, tid)
    if t is None or t.owner_id != owner_id or t.deleted_at is not None:
        raise ApiError(404, "not_found", "Template not found.")
    return _own(t).model_dump()


def _own(t: Template) -> TemplateOut:
    return TemplateOut(id=str(t.id), kind=t.kind, title=t.title, occasion=t.occasion, language=t.language, tone=t.tone,
                       body=t.body, card_doc=t.card_doc, is_own=True)


@router.get("/templates", response_model=list[TemplateOut])
async def list_templates(kind: str | None = Query(default=None, pattern="^(greeting|card)$"),
                         occasion: str | None = Query(default=None, max_length=30),
                         profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)):
    stmt = select(Template).where(Template.owner_id == profile.id, Template.deleted_at.is_(None))
    if kind:
        stmt = stmt.where(Template.kind == kind)
    own = [_own(t) for t in (await session.scalars(stmt.order_by(Template.created_at.desc()))).all()]
    premium_ok = await has_feature(session, profile.id, "premium_templates")
    built_in = [TemplateOut(**t) if premium_ok or not t["premium"]
                else TemplateOut(**{**t, "body": None, "card_doc": None, "locked": True})
                for t in catalog.CARD_TEMPLATES + catalog.GREETING_TEMPLATES if (not kind or t["kind"] == kind)]
    items = own + built_in
    if occasion:
        items = [t for t in items if t.occasion in (occasion, None)]
    return items


@router.post("/templates", response_model=TemplateOut, status_code=201)
async def save_template(body: TemplateCreate, profile: Profile = Depends(current_profile),
                        session: AsyncSession = Depends(get_session)):
    count = len((await session.scalars(select(Template.id).where(Template.owner_id == profile.id,
                                                                 Template.deleted_at.is_(None)))).all())
    if count >= 200:
        raise ApiError(409, "template_limit_reached", "You can keep up to 200 templates. Delete some to add more.")
    if body.kind == "greeting":
        g = await get_owned_greeting(session, profile.id, body.greeting_id)
        if not g.body.strip():
            raise ApiError(422, "validation_failed", "The greeting is empty.")
        text = g.body
        name = (g.recipient_name or "").strip()
        if name:  # store a reusable template rather than one person's name
            text = text.replace(name, "{name}")
        t = Template(owner_id=profile.id, kind="greeting", title=body.title, occasion=g.occasion, language=g.language,
                     tone=g.tone, body=text)
    else:
        card = await session.get(Card, body.card_id)
        if card is None or card.owner_id != profile.id or card.deleted_at is not None:
            raise ApiError(404, "not_found", "Card not found.")
        t = Template(owner_id=profile.id, kind="card", title=body.title, card_doc=card.doc)
    session.add(t)
    await session.commit()
    return _own(t)


@router.delete("/templates/{template_id}", status_code=204)
async def delete_template(template_id: uuid.UUID, profile: Profile = Depends(current_profile),
                          session: AsyncSession = Depends(get_session)):
    t = await session.get(Template, template_id)
    if t is None or t.owner_id != profile.id or t.deleted_at is not None:
        raise ApiError(404, "not_found", "Template not found.")
    await session.delete(t)
    await session.commit()
    return Response(status_code=204)
