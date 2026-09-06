from app.schemas.common import APIResponse, PaginatedResponse
from app.schemas.user import UserBase, UserCreate, UserResponse
from app.schemas.document import DocumentBase, DocumentCreate, DocumentResponse
from app.schemas.health import (
    HealthRecordBase,
    HealthRecordResponse,
    EmergencyDossierResponse,
    EmergencyContact,
    MedicationItem,
)

__all__ = [
    "APIResponse",
    "PaginatedResponse",
    "UserBase",
    "UserCreate",
    "UserResponse",
    "DocumentBase",
    "DocumentCreate",
    "DocumentResponse",
    "HealthRecordBase",
    "HealthRecordResponse",
    "EmergencyDossierResponse",
    "EmergencyContact",
    "MedicationItem",
]
