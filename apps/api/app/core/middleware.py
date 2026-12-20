"""Cross-cutting HTTP protections (spec §39, §38): request IDs, security headers, rate limiting and
privacy-preserving access logs.

* Every response carries `X-Request-ID` (echoed from a valid incoming one, else generated) so a user-reported
  problem can be traced in logs without asking for personal details.
* Security headers suit a JSON API: no sniffing, no framing, no referrer leakage, no caching of personal data,
  HSTS outside development.
* Rate limiting is a sliding one-minute window per caller (a hash of the bearer token, else of the client
  address), kept in memory. On Cloud Run each instance counts separately, so the effective limit scales with
  instance count — put Cloud Armor (or an API gateway) in front for a hard global limit. Stricter, shared limits
  for sensitive public endpoints (page passwords, messages) live in the database (services/moments.rate_limit).
* Access logs record method, route path, status, duration, request ID and a short caller hash — never query
  strings (signed URLs and tokens live there), headers or bodies.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import time
import uuid
from collections import defaultdict, deque

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.core.config import get_settings

access_log = logging.getLogger("lluvia.access")
_REQUEST_ID = re.compile(r"^[A-Za-z0-9-]{8,64}$")
EXEMPT = ("/healthz", "/api/v1/health", "/api/v1/media/")  # health checks; signed media files


def client_ip(request: Request) -> str:
    """The caller's address. Behind proxies, `X-Forwarded-For` is read from the right: each trusted proxy appends the
    address it saw, so with FORWARDED_HOPS=n the n-th entry from the right was written by our own front end and can't
    be forged by the client (entries further left can). FORWARDED_HOPS=0 (development) uses the connection address."""
    hops = get_settings().forwarded_hops
    if hops > 0:
        parts = [p.strip() for p in request.headers.get("x-forwarded-for", "").split(",") if p.strip()]
        if len(parts) >= hops:
            return parts[-hops]
    return request.client.host if request.client else "unknown"


def caller_key(request: Request) -> str:
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer ") and len(auth) > 20:
        return "u:" + hashlib.sha256(auth[7:].encode()).hexdigest()[:16]
    return "ip:" + hashlib.sha256(client_ip(request).encode()).hexdigest()[:16]


class SlidingWindow:
    """Requests per caller in the last 60 seconds (in-memory, per process)."""

    def __init__(self) -> None:
        self.hits: dict[str, deque[float]] = defaultdict(deque)
        self.last_sweep = time.monotonic()

    def allow(self, key: str, limit: int, now: float | None = None) -> tuple[bool, int]:
        now = now or time.monotonic()
        q = self.hits[key]
        while q and q[0] <= now - 60:
            q.popleft()
        if len(q) >= limit:
            return False, max(1, int(60 - (now - q[0])) + 1)
        q.append(now)
        if now - self.last_sweep > 300:  # forget idle callers
            for k in [k for k, v in self.hits.items() if not v or v[-1] <= now - 60]:
                del self.hits[k]
            self.last_sweep = now
        return True, 0


limiter = SlidingWindow()


class HttpProtections(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        settings = get_settings()
        incoming = request.headers.get("x-request-id", "")
        request_id = incoming if _REQUEST_ID.match(incoming) else uuid.uuid4().hex
        request.state.request_id = request_id
        path = request.url.path
        key = caller_key(request)
        started = time.perf_counter()

        if request.method != "OPTIONS" and not path.startswith(EXEMPT) and settings.rate_limit_per_minute > 0:
            limit = settings.rate_limit_per_minute if key.startswith("u:") else settings.rate_limit_anonymous_per_minute
            ok, retry = limiter.allow(key, limit)
            if not ok:
                response: Response = JSONResponse(
                    {"error": {"code": "rate_limited", "message": "Too many requests. Please wait a moment and try again.",
                               "details": {"retry_after_seconds": retry}}},
                    status_code=429, headers={"Retry-After": str(retry)})
                self._finish(request, response, request_id, key, started, settings.is_dev)
                return response

        response = await call_next(request)
        self._finish(request, response, request_id, key, started, settings.is_dev)
        return response

    @staticmethod
    def _finish(request: Request, response: Response, request_id: str, key: str, started: float, dev: bool) -> None:
        h = response.headers
        h["X-Request-ID"] = request_id
        h.setdefault("X-Content-Type-Options", "nosniff")
        h.setdefault("X-Frame-Options", "DENY")
        h.setdefault("Referrer-Policy", "no-referrer")
        h.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()")
        h.setdefault("Cross-Origin-Resource-Policy", "cross-origin")  # signed media is embedded by the web app
        if "cache-control" not in h and request.url.path.startswith("/api/"):
            h["Cache-Control"] = "no-store"
        if not dev:
            h.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        route = request.scope.get("route")
        access_log.info("request", extra={
            "request_id": request_id, "method": request.method,
            # The route template (/api/v1/moments/{page_id}) — never the raw path's IDs or the query string.
            "path": getattr(route, "path", None) or "unmatched", "status": response.status_code,
            "duration_ms": round((time.perf_counter() - started) * 1000, 1), "caller": key[:10],
        })


class JsonFormatter(logging.Formatter):
    """One JSON object per line (Cloud Logging parses `severity` and `message`). Extra fields are whitelisted."""

    FIELDS = ("request_id", "method", "path", "status", "duration_ms", "caller", "job", "changed")

    def format(self, record: logging.LogRecord) -> str:
        out = {"severity": record.levelname, "message": record.getMessage(), "logger": record.name,
               "time": self.formatTime(record, "%Y-%m-%dT%H:%M:%S%z")}
        for f in self.FIELDS:
            if hasattr(record, f):
                out[f] = getattr(record, f)
        if record.exc_info:
            out["exception"] = self.formatException(record.exc_info)[-2000:]
        return json.dumps(out, default=str)


class TextFormatter(logging.Formatter):
    """Readable local logs that still show the whitelisted fields."""

    def format(self, record: logging.LogRecord) -> str:
        base = super().format(record)
        extra = " ".join(f"{f}={getattr(record, f)}" for f in JsonFormatter.FIELDS if hasattr(record, f))
        return f"{base} {extra}" if extra else base


def configure_logging() -> None:
    settings = get_settings()
    root = logging.getLogger()
    if getattr(root, "_lluvia_configured", False):
        return
    handler = logging.StreamHandler()
    if settings.log_format == "json":
        handler.setFormatter(JsonFormatter())
    else:
        handler.setFormatter(TextFormatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
    root.handlers = [handler]
    root.setLevel(settings.log_level.upper())
    logging.getLogger("uvicorn.access").setLevel(logging.WARNING)  # replaced by lluvia.access (no query strings)
    root._lluvia_configured = True  # type: ignore[attr-defined]
