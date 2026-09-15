from typing import List, Optional
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from app.core.database import get_db
from app.core.security import get_current_user, AuthenticatedUser
from app.models.user import User
from app.models.family import FamilyMembership, NuclearFamily
from app.models.household import Pet
from app.schemas.user import UserResponse, HouseholdMemberResponse
from app.schemas.common import APIResponse

router = APIRouter()

ACCENTS = ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"]


def _compute_initials(name: str) -> str:
    parts = name.strip().split()
    if len(parts) >= 2:
        return f"{parts[0][0]}{parts[-1][0]}".upper()
    return name[:2].upper() if len(name) >= 2 else name.upper()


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


@router.get("/household/{nuclear_family_id}/members", response_model=APIResponse[List[HouseholdMemberResponse]])
async def get_household_members_by_id(
    nuclear_family_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[List[HouseholdMemberResponse]]:
    """Retrieve full roster of household members (including pets) for nuclear family dashboard."""
    # Query family memberships
    stmt = (
        select(FamilyMembership, User)
        .join(User, FamilyMembership.user_id == User.id)
        .where(FamilyMembership.nuclear_family_id == nuclear_family_id)
    )
    res = await db.execute(stmt)
    rows = res.all()

    # Query household pets
    pet_stmt = select(Pet).where(Pet.nuclear_family_id == nuclear_family_id)
    pet_res = await db.execute(pet_stmt)
    pets = pet_res.scalars().all()

    members: List[HouseholdMemberResponse] = []
    idx = 0
    for membership, user in rows:
        rel = (membership.relation_to_head or "").lower()
        if membership.role in ["ADMIN", "HEAD"] or "head" in rel:
            role_mapped = "Head"
        elif "spouse" in rel or "wife" in rel or "husband" in rel:
            role_mapped = "Spouse"
        elif "son" in rel or (user.gender == "MALE" and "child" in rel):
            role_mapped = "Son"
        elif "daughter" in rel or (user.gender == "FEMALE" and "child" in rel):
            role_mapped = "Daughter"
        else:
            role_mapped = "Member"

        members.append(
            HouseholdMemberResponse(
                id=membership.id,
                user_id=user.id,
                name=user.full_name,
                role=role_mapped,
                relation_to_head=membership.relation_to_head,
                initials=_compute_initials(user.full_name),
                accent=ACCENTS[idx % len(ACCENTS)],
                avatar_url=user.avatar_url,
                email=user.email,
                date_of_birth=user.date_of_birth,
                is_pet=False,
            )
        )
        idx += 1

    for pet in pets:
        members.append(
            HouseholdMemberResponse(
                id=pet.id,
                user_id=None,
                name=pet.name,
                role="Pet",
                relation_to_head=f"Household {pet.species}",
                initials=_compute_initials(pet.name),
                accent="chart-5",
                species=pet.species,
                avatar_url=pet.avatar_url,
                date_of_birth=pet.birth_date,
                is_pet=True,
            )
        )

    return APIResponse(
        success=True,
        message=f"Retrieved {len(members)} household members and pets",
        data=members,
    )


@router.get("/household/members", response_model=APIResponse[List[HouseholdMemberResponse]])
async def get_my_household_members(
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[List[HouseholdMemberResponse]]:
    """Retrieve full roster of members and pets for current user's household."""
    target_household_id = current_user.nuclear_family_id
    if not target_household_id:
        # Fallback to first nuclear family if user has not set nuclear_family_id
        nf_stmt = select(NuclearFamily.id).limit(1)
        nf_res = await db.execute(nf_stmt)
        target_household_id = nf_res.scalar_one_or_none()

    if not target_household_id:
        return APIResponse(
            success=True,
            message="No nuclear household configured",
            data=[],
        )

    return await get_household_members_by_id(
        nuclear_family_id=target_household_id,
        db=db,
        current_user=current_user,
    )


# Dedicated household router mounted at /api/v1/household
household_router = APIRouter()
household_router.add_api_route(
    "/{nuclear_family_id}/members",
    get_household_members_by_id,
    methods=["GET"],
    response_model=APIResponse[List[HouseholdMemberResponse]],
    summary="Get members for specific nuclear household",
)
household_router.add_api_route(
    "/members",
    get_my_household_members,
    methods=["GET"],
    response_model=APIResponse[List[HouseholdMemberResponse]],
    summary="Get members for current user's nuclear household",
)


