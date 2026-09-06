from typing import List
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from app.core.database import get_db
from app.core.security import get_current_user, AuthenticatedUser
from app.models.user import User
from app.schemas.user import UserResponse
from app.schemas.common import APIResponse

router = APIRouter()


@router.get("/me", response_model=APIResponse[AuthenticatedUser])
async def get_my_profile(
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[AuthenticatedUser]:
    """Retrieve authenticated user's profile and active family memberships."""
    return APIResponse(
        success=True,
        message="Active profile retrieved",
        data=current_user,
    )


@router.get("/", response_model=APIResponse[List[UserResponse]])
async def list_family_users(
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[List[UserResponse]]:
    """List all registered members in the joint clan."""
    stmt = select(User)
    res = await db.execute(stmt)
    users = res.scalars().all()

    items = [UserResponse.model_validate(u) for u in users]
    return APIResponse(
        success=True,
        message=f"Retrieved {len(items)} family members",
        data=items,
    )
