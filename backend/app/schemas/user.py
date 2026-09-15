from typing import Optional
from uuid import UUID
from datetime import date, datetime
from pydantic import BaseModel, ConfigDict, Field


class UserBase(BaseModel):
    email: str = Field(..., description="User email address")
    full_name: str
    preferred_name: Optional[str] = None
    avatar_url: Optional[str] = None
    phone_number: Optional[str] = None
    date_of_birth: Optional[date] = None
    gender: Optional[str] = None


class UserCreate(UserBase):
    pass


class UserResponse(UserBase):
    id: UUID
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class HouseholdMemberResponse(BaseModel):
    id: UUID
    user_id: Optional[UUID] = None
    name: str
    role: str
    relation_to_head: Optional[str] = None
    initials: str
    accent: str = "chart-1"
    species: Optional[str] = None
    avatar_url: Optional[str] = None
    email: Optional[str] = None
    date_of_birth: Optional[date] = None
    is_pet: bool = False

    model_config = ConfigDict(from_attributes=True)

