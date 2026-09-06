from fastapi import APIRouter
from app.api.v1.endpoints import health, vault, users

api_router = APIRouter()

api_router.include_router(health.router, prefix="/health", tags=["Health & Emergency Dossier"])
api_router.include_router(vault.router, prefix="/vault", tags=["Document Vault & Time Capsule"])
api_router.include_router(users.router, prefix="/users", tags=["Users & Clan Directory"])
