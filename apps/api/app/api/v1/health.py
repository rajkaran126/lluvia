from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app import __version__
from app.core.config import Settings, get_settings
from app.core.db import get_session
from app.schemas import HealthOut

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthOut)
async def health(session: AsyncSession = Depends(get_session), settings: Settings = Depends(get_settings)):
    try:
        await session.execute(text("select 1"))
        db = "ok"
    except Exception:
        db = "unavailable"
    return HealthOut(status="ok", version=__version__, environment=settings.app_env, database=db)
