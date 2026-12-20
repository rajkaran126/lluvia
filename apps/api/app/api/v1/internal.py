"""Operational endpoints for monitoring (spec §38, §45).

* `GET /api/v1/internal/ready` — readiness for load balancers and deploy checks: database reachable and, outside
  development, the worker has reported within `worker_stale_seconds`. Returns 503 when not ready.
* `GET /api/v1/internal/metrics` — Prometheus text format, aggregate counts only (no identifiers, no content).
  Off unless `METRICS_TOKEN` is set; callers send it as a bearer token (Cloud Monitoring / Managed Prometheus).
"""

from __future__ import annotations

import hmac
from datetime import UTC, timedelta

from fastapi import APIRouter, Depends, Header, Response
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app import __version__
from app.core.config import get_settings
from app.core.db import get_session
from app.core.errors import ApiError
from app.models import AbuseReport, Delivery, Profile, ScheduledJob, Subscription, WorkerHeartbeat, utcnow
from app.services.accounts import LIVE_STATUSES

router = APIRouter(prefix="/internal", tags=["internal"], include_in_schema=False)


@router.get("/ready")
async def ready(response: Response, session: AsyncSession = Depends(get_session)):
    settings = get_settings()
    checks: dict[str, str] = {}
    try:
        await session.execute(text("select 1"))
        checks["database"] = "ok"
    except Exception:
        checks["database"] = "unavailable"
    beat = await session.scalar(select(func.max(WorkerHeartbeat.last_beat_at))) if checks["database"] == "ok" else None
    if beat is None:
        checks["worker"] = "never_reported"
    else:
        if beat.tzinfo is None:  # SQLite returns aggregates without an offset
            beat = beat.replace(tzinfo=UTC)
        age = (utcnow() - beat).total_seconds()
        checks["worker"] = "ok" if age <= settings.worker_stale_seconds else f"stale_{int(age)}s"
    # Development and tests don't run a worker by default; there the worker check is informational.
    ok = checks["database"] == "ok" and (settings.is_dev or checks["worker"] == "ok")
    response.status_code = 200 if ok else 503
    response.headers["Cache-Control"] = "no-store"
    return {"ready": ok, "version": __version__, "checks": checks}


@router.get("/metrics")
async def metrics(authorization: str = Header(default=""), session: AsyncSession = Depends(get_session)):
    token = get_settings().metrics_token
    if not token:
        raise ApiError(404, "not_found", "Not found.")
    if not hmac.compare_digest(authorization.encode(), f"Bearer {token}".encode()):
        raise ApiError(401, "unauthorised", "Metrics need the monitoring token.")
    now = utcnow()
    lines = [f'lluvia_build_info{{version="{__version__}"}} 1']

    def gauge(name: str, help_: str, rows) -> None:
        lines.append(f"# HELP {name} {help_}")
        lines.append(f"# TYPE {name} gauge")
        for labels, value in rows:
            lab = ",".join(f'{k}="{v}"' for k, v in labels.items())
            lines.append(f"{name}{{{lab}}} {int(value or 0)}" if lab else f"{name} {int(value or 0)}")

    gauge("lluvia_accounts", "Accounts", [({}, await session.scalar(select(func.count()).select_from(Profile)))])
    subs = (await session.execute(select(Subscription.plan_code, Subscription.status, func.count()).where(
        Subscription.status.in_(LIVE_STATUSES), Subscription.simulated.is_(False))
        .group_by(Subscription.plan_code, Subscription.status))).all()
    gauge("lluvia_subscriptions", "Live, non-simulated subscriptions", [({"plan": p, "status": s}, n) for p, s, n in subs])
    jobs = (await session.execute(select(ScheduledJob.status, func.count()).group_by(ScheduledJob.status))).all()
    gauge("lluvia_scheduled_jobs", "Scheduled jobs by status", [({"status": s}, n) for s, n in jobs])
    due = await session.scalar(select(func.count()).select_from(ScheduledJob).where(
        ScheduledJob.status == "scheduled", ScheduledJob.next_run_at < now - timedelta(minutes=30)))
    gauge("lluvia_jobs_overdue", "Scheduled jobs more than 30 minutes past due", [({}, due)])
    dels = (await session.execute(select(Delivery.channel, Delivery.status, func.count()).where(
        Delivery.created_at >= now - timedelta(hours=1)).group_by(Delivery.channel, Delivery.status))).all()
    gauge("lluvia_deliveries_last_hour", "Deliveries created in the last hour",
          [({"channel": c, "status": s}, n) for c, s, n in dels])
    gauge("lluvia_open_abuse_reports", "Open abuse reports",
          [({}, await session.scalar(select(func.count()).select_from(AbuseReport).where(AbuseReport.status == "open")))])
    beats = (await session.scalars(select(WorkerHeartbeat))).all()
    gauge("lluvia_worker_heartbeat_age_seconds", "Seconds since each worker last reported",
          [({"worker": b.worker}, (now - b.last_beat_at).total_seconds()) for b in beats])
    return Response("\n".join(lines) + "\n", media_type="text/plain; version=0.0.4",
                    headers={"Cache-Control": "no-store"})
