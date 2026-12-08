from fastapi import APIRouter

from app.api.v1 import (
    cards, contacts, dashboard, devices, exports, flow, greetings, groups, health, imports, journal, journal_media, me,
    moods, notifications, occasions, public, vault, webhooks,
)

router = APIRouter(prefix="/api/v1")
router.include_router(health.router)
router.include_router(dashboard.router)
router.include_router(devices.router)
# imports first: "/contacts/imports" must not be captured by "/contacts/{contact_id}".
router.include_router(imports.router)
router.include_router(contacts.router)
router.include_router(groups.router)
router.include_router(occasions.router)
router.include_router(exports.router)
router.include_router(me.router)
router.include_router(journal.router)
router.include_router(journal_media.router)
router.include_router(moods.router)
router.include_router(vault.router)
router.include_router(greetings.router)
router.include_router(cards.router)
router.include_router(flow.router)
router.include_router(notifications.router)
router.include_router(public.router)
router.include_router(webhooks.router)
