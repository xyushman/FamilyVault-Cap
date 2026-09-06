from typing import Optional, Dict, Any
from uuid import UUID
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
import jwt
from pydantic import BaseModel
from app.core.config import settings

security_scheme = HTTPBearer(auto_error=False)


class AuthenticatedUser(BaseModel):
    user_id: UUID
    email: str
    full_name: Optional[str] = None
    role: str = "MEMBER"
    joint_family_id: Optional[UUID] = None
    nuclear_family_id: Optional[UUID] = None


async def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security_scheme),
) -> AuthenticatedUser:
    """
    Validates Supabase / application JWT tokens and returns authenticated user context.
    Falls back to a developer context when running in local DEBUG mode without token.
    """
    if credentials:
        token = credentials.credentials
        try:
            # Decode token using Supabase JWT Secret
            payload: Dict[str, Any] = jwt.decode(
                token,
                settings.SUPABASE_JWT_SECRET,
                algorithms=["HS256"],
                options={"verify_aud": False},
            )
            user_id_str = payload.get("sub") or payload.get("user_id")
            if not user_id_str:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Token payload missing subject identifier",
                )
            
            return AuthenticatedUser(
                user_id=UUID(user_id_str),
                email=payload.get("email", ""),
                full_name=payload.get("user_metadata", {}).get("full_name", "Family Member"),
                role=payload.get("role", "MEMBER"),
            )
        except Exception:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired authentication credentials",
                headers={"WWW-Authenticate": "Bearer"},
            )

    # In local debug mode without a token, provide a standard Runeet (Lead) admin identity
    if settings.DEBUG:
        return AuthenticatedUser(
            user_id=UUID("00000000-0000-0000-0000-000000000001"),
            email="runeet@familyvault.app",
            full_name="Runeet (Lead Admin)",
            role="ADMIN",
            joint_family_id=UUID("11111111-1111-1111-1111-111111111111"),
            nuclear_family_id=UUID("22222222-2222-2222-2222-222222222222"),
        )

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Missing authentication credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
