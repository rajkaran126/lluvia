import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.api.v1 import router as v1_router
from app.core.config import get_settings
from app.core.db import get_engine, session_scope
from app.core.errors import install_error_handlers
from app.core.middleware import HttpProtections, configure_logging

logger = logging.getLogger("lluvia.api")


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings = get_settings()
    if settings.dev_auto_seed and settings.is_sqlite:
        from app.dev_seed import create_schema, seed_demo

        await create_schema(get_engine())
        async with session_scope() as session:
            await seed_demo(session)
        logger.warning("DEV_AUTO_SEED: SQLite schema created and demo data seeded")
    if settings.auth_dev_bypass:
        logger.warning("AUTH_DEV_BYPASS is ON — development tokens are accepted. Never use outside local dev.")
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging()
    app = FastAPI(
        title="LLUVIA API",
        version=__version__,
        description="Unified backend for LLUVIA web, PWA, Android and iOS clients.",
        lifespan=lifespan,
        # Interactive docs are for development and staging; production does not publish the schema.
        docs_url=None if settings.app_env == "production" else "/api/docs",
        redoc_url=None,
        openapi_url=None if settings.app_env == "production" else "/api/openapi.json",
    )
    # Request IDs, security headers, rate limiting and access logs (inside CORS, so a 429 is still readable).
    app.add_middleware(HttpProtections)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=False,  # bearer tokens, not cookies
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "X-Moment-Access", "X-Request-ID"],
        expose_headers=["X-Request-ID", "Retry-After"],
    )
    install_error_handlers(app)
    app.include_router(v1_router)

    @app.get("/healthz", include_in_schema=False)
    async def healthz():
        return {"status": "ok"}

    return app


app = create_app()
