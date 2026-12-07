from datetime import date, datetime
from zoneinfo import ZoneInfo

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import CurrentUser, get_current_user
from app.core.db import get_session
from app.models import Profile
from app.services.accounts import ensure_account


async def current_profile(
    user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> Profile:
    return await ensure_account(session, user)


def local_today(profile: Profile) -> date:
    """'Today' in the user's own timezone — occasions are calendar dates, not instants."""
    return datetime.now(ZoneInfo(profile.timezone)).date()
