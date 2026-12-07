from fastapi import APIRouter

from app.api.v1 import dashboard, devices, health, me

router = APIRouter(prefix="/api/v1")
router.include_router(health.router)
router.include_router(me.router)
router.include_router(dashboard.router)
router.include_router(devices.router)
