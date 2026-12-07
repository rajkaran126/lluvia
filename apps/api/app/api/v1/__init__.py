from fastapi import APIRouter

from app.api.v1 import contacts, dashboard, devices, groups, health, imports, me, occasions

router = APIRouter(prefix="/api/v1")
router.include_router(health.router)
router.include_router(me.router)
router.include_router(dashboard.router)
router.include_router(devices.router)
# imports first: "/contacts/imports" must not be captured by "/contacts/{contact_id}".
router.include_router(imports.router)
router.include_router(contacts.router)
router.include_router(groups.router)
router.include_router(occasions.router)
