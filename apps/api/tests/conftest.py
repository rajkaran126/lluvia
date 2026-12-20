import os
import uuid

import pytest
from httpx import ASGITransport, AsyncClient

os.environ.update(
    APP_ENV="test",
    AUTH_DEV_BYPASS="true",
    DEV_AUTO_SEED="false",
    SUPABASE_JWT_SECRET="test-secret-not-used-in-prod-0123456789abcdef",
    RATE_LIMIT_PER_MINUTE="0",  # the request limiter has its own tests (test_security.py)
)


@pytest.fixture
async def app(tmp_path):
    os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{tmp_path / 'test.db'}"
    os.environ["MEDIA_DIR"] = str(tmp_path / "media")
    os.environ["DEV_OUTBOX_DIR"] = str(tmp_path / "outbox")
    from app.core.config import get_settings
    from app.core.db import get_engine, reset_engine, session_scope
    from app.services.media import reset_media_store

    get_settings.cache_clear()
    reset_engine()
    reset_media_store()

    from app.dev_seed import create_schema, seed_demo
    from app.main import create_app

    engine = get_engine()
    await create_schema(engine)
    async with session_scope() as session:
        await seed_demo(session)

    yield create_app()
    await engine.dispose()
    reset_engine()


@pytest.fixture
async def client(app):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c


def auth(user_id: uuid.UUID) -> dict[str, str]:
    return {"Authorization": f"Bearer dev-{user_id}"}


# A production-shaped configuration that passes the startup safety checks (nothing here is a real secret).
PROD_SETTINGS = dict(
    database_url="postgresql+asyncpg://user:pass@localhost:5432/lluvia_test",
    supabase_url="https://example.supabase.co",
    media_signing_secret="m" * 32,
    link_signing_secret="l" * 32,
    cors_origins="https://app.lluvia.example",
)
