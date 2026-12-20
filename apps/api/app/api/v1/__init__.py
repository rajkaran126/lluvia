from fastapi import APIRouter

from app.api.v1 import (
    admin,
    internal,
    billing, capsules, cards, contacts, dashboard, devices, exports, flow, gifts, greetings, groups, health, imports, intelligence, journal,
    journal_ai, journal_media, me, memories, moments, moods, muse, notifications, occasions, public,
    public_celebrations, media_render, replay, rituals, vault, voice, webhooks,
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
router.include_router(memories.router)
router.include_router(intelligence.router)
router.include_router(journal_ai.router)
router.include_router(muse.router)
router.include_router(moments.router)
router.include_router(voice.router)
router.include_router(gifts.router)
router.include_router(billing.router)
router.include_router(capsules.router)
router.include_router(rituals.router)
router.include_router(replay.router)
router.include_router(media_render.router)
router.include_router(public.router)
router.include_router(public_celebrations.router)
router.include_router(webhooks.router)
router.include_router(admin.router)
router.include_router(internal.router)
