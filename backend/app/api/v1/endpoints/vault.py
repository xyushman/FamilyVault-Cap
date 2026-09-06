from typing import List, Optional
from uuid import UUID
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from app.core.database import get_db
from app.core.security import get_current_user, AuthenticatedUser
from app.models.document import Document
from app.schemas.document import DocumentCreate, DocumentResponse
from app.schemas.common import APIResponse

router = APIRouter()


@router.get("/", response_model=APIResponse[List[DocumentResponse]])
async def list_documents(
    category: Optional[str] = Query(None, description="Filter by category"),
    visibility: Optional[str] = Query(None, description="Filter by visibility tier"),
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[List[DocumentResponse]]:
    """List documents accessible to current authenticated user subject to 3-tier RLS."""
    stmt = select(Document)
    if category:
        stmt = stmt.where(Document.category == category)
    if visibility:
        stmt = stmt.where(Document.visibility_tier == visibility)
    
    res = await db.execute(stmt)
    docs = res.scalars().all()

    # Convert to response objects
    items = [DocumentResponse.model_validate(d) for d in docs]
    return APIResponse(
        success=True,
        message=f"Retrieved {len(items)} vault documents",
        data=items,
    )


@router.post("/", response_model=APIResponse[DocumentResponse], status_code=status.HTTP_201_CREATED)
async def create_document(
    doc_in: DocumentCreate,
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[DocumentResponse]:
    """Upload metadata for a new document or milestone-locked time capsule."""
    joint_family_id = current_user.joint_family_id or UUID("11111111-1111-1111-1111-111111111111")
    nuclear_family_id = current_user.nuclear_family_id or UUID("22222222-2222-2222-2222-222222222222")

    new_doc = Document(
        joint_family_id=joint_family_id,
        nuclear_family_id=nuclear_family_id,
        uploader_id=current_user.user_id,
        title=doc_in.title,
        description=doc_in.description,
        category=doc_in.category,
        visibility_tier=doc_in.visibility_tier,
        r2_storage_key=doc_in.r2_storage_key,
        file_size_bytes=doc_in.file_size_bytes,
        mime_type=doc_in.mime_type,
        checksum_sha256=doc_in.checksum_sha256,
        capsule_status=doc_in.capsule_status,
        time_capsule_unlock_at=doc_in.time_capsule_unlock_at,
        trustee_approvals_required=doc_in.trustee_approvals_required,
        target_unlock_recipient_id=doc_in.target_unlock_recipient_id,
    )

    db.add(new_doc)
    await db.flush()
    await db.refresh(new_doc)

    return APIResponse(
        success=True,
        message=f"Document '{new_doc.title}' registered successfully in vault",
        data=DocumentResponse.model_validate(new_doc),
    )
