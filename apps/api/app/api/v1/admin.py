"""Administration (spec §38) — privacy-preserving by construction.

Staff (role `support` or `admin`, granted only from the command line) can see aggregates, account metadata,
subscriptions, job health, failed-delivery diagnostics, provider configuration, feature flags, templates, abuse
reports and the audit log. There is deliberately **no** endpoint here that returns diary entries, Vault data,
letters, moods, memories, private media, AI conversations, greeting text or recipient addresses — and tests
check that. Viewing an account and every change are written to the audit log.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import __version__
from app.api.v1.deps import current_profile
from app.core.config import get_settings
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import (
    AbuseReport, AuditLog, Card, Contact, CreditLedger, Delivery, DigitalGift, EntitlementGrant, FeatureFlag,
    JournalAttachment, JournalEntry, MediaAsset, Profile, ScheduledJob, StaffRole, Subscription, SurprisePage,
    TimeCapsule, UserDevice, WorkerHeartbeat, utcnow,
)
from app.services import ai, billing, embeddings, render, voice
from app.services.accounts import LIVE_STATUSES, get_live_subscription
from app.services.effective_plan import effective_plan
from app.services.template_catalog import CARD_TEMPLATES, GREETING_TEMPLATES
from app.services.moment_templates import TEMPLATES as MOMENT_TEMPLATES

router = APIRouter(prefix="/admin", tags=["admin"])
RANK = {"support": 1, "admin": 2}


def staff(min_role: str = "support"):
    async def dep(profile: Profile = Depends(current_profile), session: AsyncSession = Depends(get_session)) -> StaffRole:
        role = await session.get(StaffRole, profile.id)
        if role is None:
            # Same answer as an unknown route: the admin area isn't advertised to non-staff.
            raise ApiError(404, "not_found", "Not found.")
        if RANK.get(role.role, 0) < RANK[min_role]:
            raise ApiError(403, "forbidden", "This needs the admin role.")
        return role
    return dep


def _audit(session: AsyncSession, actor: StaffRole, action: str, target_type: str, target_id: str, **meta) -> None:
    session.add(AuditLog(actor_id=actor.user_id, action=f"admin.{action}", target_type=target_type,
                         target_id=target_id, metadata_=meta))


# ---------------------------------------------------------------------------
# Overview and monitoring
# ---------------------------------------------------------------------------
@router.get("/me")
async def me(role: StaffRole = Depends(staff())):
    return {"role": role.role}


@router.get("/overview")
async def overview(role: StaffRole = Depends(staff()), session: AsyncSession = Depends(get_session)):
    now = utcnow()
    month = now.date().replace(day=1)
    users = await session.scalar(select(func.count()).select_from(Profile)) or 0
    new7 = await session.scalar(select(func.count()).select_from(Profile).where(Profile.created_at >= now - timedelta(days=7))) or 0
    new30 = await session.scalar(select(func.count()).select_from(Profile).where(Profile.created_at >= now - timedelta(days=30))) or 0
    subs = (await session.execute(select(Subscription.plan_code, Subscription.provider, Subscription.status,
                                         Subscription.simulated, func.count()).where(Subscription.status.in_(LIVE_STATUSES))
                                  .group_by(Subscription.plan_code, Subscription.provider, Subscription.status,
                                            Subscription.simulated))).all()
    usage = dict((await session.execute(select(CreditLedger.meter, func.sum(CreditLedger.delta)).where(
        CreditLedger.period_start == month).group_by(CreditLedger.meter))).all())
    journal_bytes = await session.scalar(select(func.coalesce(func.sum(JournalAttachment.size_bytes), 0)).where(
        JournalAttachment.deleted_at.is_(None))) or 0
    media = dict((await session.execute(select(MediaAsset.kind, func.coalesce(func.sum(MediaAsset.size_bytes), 0)).where(
        MediaAsset.deleted_at.is_(None)).group_by(MediaAsset.kind))).all())
    jobs = dict((await session.execute(select(ScheduledJob.status, func.count()).group_by(ScheduledJob.status))).all())
    deliveries = (await session.execute(select(Delivery.channel, Delivery.status, func.count()).where(
        Delivery.created_at >= now - timedelta(days=7)).group_by(Delivery.channel, Delivery.status))).all()
    reports = await session.scalar(select(func.count()).select_from(AbuseReport).where(AbuseReport.status == "open")) or 0
    beats = (await session.scalars(select(WorkerHeartbeat))).all()
    return {
        "version": __version__, "environment": get_settings().app_env,
        "users": {"total": users, "new_7_days": new7, "new_30_days": new30},
        "subscriptions": [{"plan": p, "provider": pr, "status": st, "simulated": sim, "count": n} for p, pr, st, sim, n in subs],
        "ai_and_usage_this_month": {k: int(v or 0) for k, v in usage.items()},
        "storage_bytes": {"journal_files": int(journal_bytes), **{f"media_{k}": int(v) for k, v in media.items()}},
        "jobs_by_status": {k: int(v) for k, v in jobs.items()},
        "deliveries_last_7_days": [{"channel": c, "status": s, "count": n} for c, s, n in deliveries],
        "open_reports": reports,
        "workers": [{"worker": b.worker, "version": b.version, "last_beat_at": b.last_beat_at.isoformat(),
                     "seconds_ago": int((now - b.last_beat_at).total_seconds()), "last_job": b.last_job} for b in beats],
    }


@router.get("/providers")
async def providers(role: StaffRole = Depends(staff()), session: AsyncSession = Depends(get_session)):
    """Which providers are configured (never their keys) and recent delivery outcomes per channel."""
    s = get_settings()
    since = utcnow() - timedelta(hours=24)
    recent = (await session.execute(select(Delivery.channel, Delivery.status, func.count()).where(
        Delivery.created_at >= since).group_by(Delivery.channel, Delivery.status))).all()
    st = ai.ai_status()
    return {
        "ai": {"configured": st.get("providers", []), "simulated": st.get("simulated")},
        "embeddings": embeddings.search_status(),
        "text_to_speech": {"google": voice.tts_available()},
        "email": {"resend": bool(s.resend_api_key)},
        "whatsapp": {"meta": s.whatsapp_configured},
        "push": {"expo": bool(s.push_enabled)},
        "payments": {"razorpay": billing.razorpay_ready(), "google_play": billing.google_play_ready(),
                     "app_store": billing.app_store_ready(), "dev_simulation": billing.dev_checkout_ready()},
        "video_rendering": {"ffmpeg": render.available()},
        "media_storage": {"supabase": bool(s.supabase_url and s.supabase_service_role_key and not s.is_sqlite)},
        "deliveries_last_24h": [{"channel": c, "status": x, "count": n} for c, x, n in recent],
    }


@router.get("/jobs")
async def jobs(role: StaffRole = Depends(staff()), session: AsyncSession = Depends(get_session),
               limit: int = Query(default=50, ge=1, le=200)):
    """Failed deliveries for investigation: when, channel, error code and message. No recipient addresses
    and no greeting text."""
    by_kind = (await session.execute(select(ScheduledJob.kind, ScheduledJob.status, func.count())
                                     .group_by(ScheduledJob.kind, ScheduledJob.status))).all()
    failed = (await session.scalars(select(Delivery).where(Delivery.status == "failed")
                                    .order_by(Delivery.created_at.desc()).limit(limit))).all()
    return {
        "jobs": [{"kind": k, "status": s, "count": n} for k, s, n in by_kind],
        "failed_deliveries": [{"id": str(d.id), "job_id": str(d.job_id), "owner_id": str(d.owner_id), "channel": d.channel,
                               "created_at": d.created_at.isoformat(), "error_code": getattr(d, "error_code", None),
                               "error": (getattr(d, "error_message", None) or "")[:200], "attempts": getattr(d, "attempts", None)}
                              for d in failed],
    }


# ---------------------------------------------------------------------------
# Accounts (metadata only)
# ---------------------------------------------------------------------------
@router.get("/users")
async def users(q: str = Query(default="", max_length=80), role: StaffRole = Depends(staff()),
                session: AsyncSession = Depends(get_session), limit: int = Query(default=50, ge=1, le=200)):
    stmt = select(Profile).order_by(Profile.created_at.desc()).limit(limit)
    term = q.strip()
    if term:
        try:
            stmt = stmt.where(Profile.id == uuid.UUID(term))
        except ValueError:
            stmt = stmt.where(func.lower(Profile.display_name).like(f"%{term.lower()}%"))
    out = []
    for p in (await session.scalars(stmt)).all():
        sub = await get_live_subscription(session, p.id)
        out.append({"id": str(p.id), "display_name": p.display_name, "created_at": p.created_at.isoformat(),
                    "plan": sub.plan_code if sub else "free", "subscription_status": sub.status if sub else None})
    return out


@router.get("/users/{user_id}")
async def user_detail(user_id: uuid.UUID, role: StaffRole = Depends(staff()), session: AsyncSession = Depends(get_session)):
    """Account metadata, plan, usage and counts — never content. Each view is audited."""
    p = await session.get(Profile, user_id)
    if p is None:
        raise ApiError(404, "not_found", "No such account.")
    plan = await effective_plan(session, user_id)
    sub = await get_live_subscription(session, user_id)
    month = utcnow().date().replace(day=1)
    usage = dict((await session.execute(select(CreditLedger.meter, func.sum(CreditLedger.delta)).where(
        CreditLedger.user_id == user_id, CreditLedger.period_start == month).group_by(CreditLedger.meter))).all())

    async def count(model, *where):
        return int(await session.scalar(select(func.count()).select_from(model).where(*where)) or 0)

    grants = (await session.scalars(select(EntitlementGrant).where(EntitlementGrant.user_id == user_id))).all()
    _audit(session, role, "viewed_account", "profile", str(user_id))
    await session.commit()
    return {
        "id": str(p.id), "display_name": p.display_name, "timezone": p.timezone, "created_at": p.created_at.isoformat(),
        "plan": plan.code, "subscription": None if sub is None else {
            "provider": sub.provider, "status": sub.status, "interval": sub.billing_interval,
            "current_period_end": sub.current_period_end.isoformat() if sub.current_period_end else None,
            "cancel_at_period_end": sub.cancel_at_period_end, "simulated": sub.simulated},
        "grants": [{"key": g.key, "int_value": g.int_value, "bool_value": g.bool_value, "source": g.source,
                    "expires_at": g.expires_at.isoformat() if g.expires_at else None} for g in grants],
        "usage_this_month": {k: int(v or 0) for k, v in usage.items()},
        "counts": {"people": await count(Contact, Contact.owner_id == user_id, Contact.deleted_at.is_(None)),
                   "diary_entries": await count(JournalEntry, JournalEntry.owner_id == user_id, JournalEntry.deleted_at.is_(None)),
                   "cards": await count(Card, Card.owner_id == user_id),
                   "devices": await count(UserDevice, UserDevice.user_id == user_id, UserDevice.revoked_at.is_(None))},
        "storage_bytes": int(await session.scalar(select(func.coalesce(func.sum(JournalAttachment.size_bytes), 0)).where(
            JournalAttachment.owner_id == user_id, JournalAttachment.deleted_at.is_(None))) or 0) + int(await session.scalar(
            select(func.coalesce(func.sum(MediaAsset.size_bytes), 0)).where(MediaAsset.owner_id == user_id,
                                                                            MediaAsset.deleted_at.is_(None))) or 0),
        "staff_role": staff_role.role if (staff_role := await session.get(StaffRole, user_id)) else None,
    }


class GrantIn(BaseModel):
    key: str = Field(min_length=1, max_length=60, pattern=r"^[a-z_]+$")
    int_value: int | None = Field(default=None, ge=0, le=1_000_000)
    bool_value: bool | None = None
    expires_at: datetime | None = None
    note: str = Field(default="", max_length=200)


@router.put("/users/{user_id}/grants")
async def put_grant(user_id: uuid.UUID, body: GrantIn, role: StaffRole = Depends(staff("admin")),
                    session: AsyncSession = Depends(get_session)):
    """Support goodwill: extra allowance or a feature for one account, optionally until a date."""
    if (body.int_value is None) == (body.bool_value is None):
        raise ApiError(422, "validation_failed", "Give either a number or a yes/no value.")
    if await session.get(Profile, user_id) is None:
        raise ApiError(404, "not_found", "No such account.")
    g = await session.scalar(select(EntitlementGrant).where(EntitlementGrant.user_id == user_id, EntitlementGrant.key == body.key))
    if g is None:
        g = EntitlementGrant(user_id=user_id, key=body.key)
        session.add(g)
    g.int_value, g.bool_value, g.expires_at, g.source = body.int_value, body.bool_value, body.expires_at, "support"
    _audit(session, role, "granted_entitlement", "profile", str(user_id), key=body.key, int_value=body.int_value,
           bool_value=body.bool_value, note=body.note)
    await session.commit()
    return {"ok": True}


@router.delete("/users/{user_id}/grants/{key}", status_code=204)
async def delete_grant(user_id: uuid.UUID, key: str, role: StaffRole = Depends(staff("admin")),
                       session: AsyncSession = Depends(get_session)):
    g = await session.scalar(select(EntitlementGrant).where(EntitlementGrant.user_id == user_id, EntitlementGrant.key == key))
    if g is not None:
        await session.delete(g)
        _audit(session, role, "revoked_entitlement", "profile", str(user_id), key=key)
        await session.commit()
    return Response(status_code=204)


@router.get("/subscriptions")
async def subscriptions(status: str | None = Query(default=None, max_length=20), role: StaffRole = Depends(staff()),
                        session: AsyncSession = Depends(get_session), limit: int = Query(default=100, ge=1, le=500)):
    stmt = select(Subscription).order_by(Subscription.updated_at.desc()).limit(limit)
    if status:
        stmt = stmt.where(Subscription.status == status)
    return [{"id": str(x.id), "user_id": str(x.user_id), "plan": x.plan_code, "provider": x.provider, "status": x.status,
             "interval": x.billing_interval, "current_period_end": x.current_period_end.isoformat() if x.current_period_end else None,
             "grace_until": x.grace_until.isoformat() if x.grace_until else None, "cancel_at_period_end": x.cancel_at_period_end,
             "simulated": x.simulated} for x in (await session.scalars(stmt)).all()]


# ---------------------------------------------------------------------------
# Abuse reports and takedowns
# ---------------------------------------------------------------------------
@router.get("/reports")
async def reports(status: str = Query(default="open", pattern="^(open|actioned|dismissed|all)$"),
                  role: StaffRole = Depends(staff()), session: AsyncSession = Depends(get_session)):
    stmt = select(AbuseReport).order_by(AbuseReport.created_at.desc()).limit(200)
    if status != "all":
        stmt = stmt.where(AbuseReport.status == status)
    out = []
    for r in (await session.scalars(stmt)).all():
        target = await _target(session, r.target_type, r.target_id)
        out.append({"id": str(r.id), "target_type": r.target_type, "target_id": str(r.target_id),
                    "owner_id": str(r.owner_id) if r.owner_id else None, "reason": r.reason, "details": r.details,
                    "contact": r.contact, "status": r.status, "created_at": r.created_at.isoformat(),
                    "resolution_note": r.resolution_note,
                    # Reported public links are, by definition, already visible to anyone holding them.
                    "public_url": _public_url(r.target_type, target), "taken_down": bool(target and target.taken_down_at)})
    return out


async def _target(session: AsyncSession, kind: str, target_id: uuid.UUID):
    model = {"surprise_page": SurprisePage, "together": SurprisePage, "gift": DigitalGift, "capsule": TimeCapsule}[kind]
    return await session.get(model, target_id)


def _public_url(kind: str, t) -> str | None:
    from app.services.moments import public_url
    if t is None or not getattr(t, "public_slug", None):
        return None
    return public_url(t.public_slug, {"surprise_page": "s", "together": "s", "gift": "g", "capsule": "c"}[kind])


class ResolveIn(BaseModel):
    action: str = Field(pattern="^(dismiss|takedown|restore)$")
    note: str = Field(default="", max_length=500)


@router.post("/reports/{report_id}/resolve")
async def resolve(report_id: uuid.UUID, body: ResolveIn, role: StaffRole = Depends(staff()),
                  session: AsyncSession = Depends(get_session)):
    r = await session.get(AbuseReport, report_id)
    if r is None:
        raise ApiError(404, "not_found", "No such report.")
    target = await _target(session, r.target_type, r.target_id)
    now = utcnow()
    if body.action in ("takedown", "restore") and target is None:
        raise ApiError(409, "target_gone", "The reported item no longer exists.")
    if body.action == "takedown":
        target.taken_down_at = now
        if isinstance(target, SurprisePage):
            target.status = "unpublished"
        else:
            target.public_slug = None  # gifts and capsules: the link stops working (sharing again needs support)
        from app.services.flow import notify
        await notify(session, target.owner_id, "custom_reminder", "Something you shared was taken down",
                     "After a report, LLUVIA's team took down a link you shared. Nothing else in your account is affected.",
                     None)
    elif body.action == "restore":
        target.taken_down_at = None
    r.status = "dismissed" if body.action == "dismiss" else "actioned"
    r.resolution_note, r.resolved_by, r.resolved_at = body.note.strip() or None, role.user_id, now
    _audit(session, role, f"report_{body.action}", r.target_type, str(r.target_id), report_id=str(r.id))
    await session.commit()
    return {"ok": True, "status": r.status}


# ---------------------------------------------------------------------------
# Feature flags, templates, audit log
# ---------------------------------------------------------------------------
@router.get("/feature-flags")
async def flags(role: StaffRole = Depends(staff()), session: AsyncSession = Depends(get_session)):
    return [{"key": f.key, "enabled": f.enabled, "description": f.description, "updated_at": f.updated_at.isoformat()}
            for f in (await session.scalars(select(FeatureFlag).order_by(FeatureFlag.key))).all()]


class FlagIn(BaseModel):
    enabled: bool


@router.put("/feature-flags/{key}")
async def set_flag(key: str, body: FlagIn, role: StaffRole = Depends(staff("admin")), session: AsyncSession = Depends(get_session)):
    f = await session.get(FeatureFlag, key)
    if f is None:
        raise ApiError(404, "not_found", "No such flag.")
    f.enabled, f.updated_at = body.enabled, utcnow()
    _audit(session, role, "set_feature_flag", "feature_flag", key, enabled=body.enabled)
    await session.commit()
    return {"key": key, "enabled": f.enabled}


@router.get("/templates")
async def templates(role: StaffRole = Depends(staff()), session: AsyncSession = Depends(get_session)):
    """LLUVIA's built-in templates (they ship with the code and change through review) and how often cards use them."""
    uses = dict((await session.execute(select(Card.template_ref, func.count()).where(Card.template_ref.is_not(None))
                                       .group_by(Card.template_ref))).all())
    pages = dict((await session.execute(select(SurprisePage.template_key, func.count()).group_by(SurprisePage.template_key))).all())
    return {
        "cards": [{"id": t["id"], "title": t["title"], "premium": t["premium"], "uses": int(uses.get(t["id"], 0))} for t in CARD_TEMPLATES],
        "greetings": [{"id": t["id"], "title": t["title"], "premium": t["premium"]} for t in GREETING_TEMPLATES],
        "surprise_pages": [{"key": t.key, "name": t.name, "premium": t.premium, "uses": int(pages.get(t.key, 0))} for t in MOMENT_TEMPLATES],
    }


@router.get("/audit")
async def audit(role: StaffRole = Depends(staff()), session: AsyncSession = Depends(get_session),
                action: str | None = Query(default=None, max_length=60), limit: int = Query(default=100, ge=1, le=500)):
    stmt = select(AuditLog).order_by(AuditLog.created_at.desc()).limit(limit)
    if action:
        stmt = stmt.where(or_(AuditLog.action == action, AuditLog.action.like(f"{action}.%")))
    return [{"id": str(a.id), "action": a.action, "actor_id": str(a.actor_id) if a.actor_id else None,
             "target_type": a.target_type, "target_id": a.target_id, "created_at": a.created_at.isoformat(),
             "metadata": a.metadata_ or {}} for a in (await session.scalars(stmt)).all()]
