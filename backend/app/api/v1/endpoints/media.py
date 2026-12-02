from typing import Any, Dict, List, Optional
from uuid import UUID
from datetime import datetime, timezone
import uuid
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_user_context, AuthenticatedUser
from app.models.media import MediaContribution
from app.schemas.media import (
    MediaContributionCreate,
    MediaContributionResponse,
    MediaTriageRequest,
    BatchTriageRequest,
    BatchTriageResponse,
)
from app.schemas.common import APIResponse

router = APIRouter()


def media_kind(media_type: str) -> str:
    """Return the broad media kind while keeping the stored MIME type intact."""
    normalized = (media_type or "").strip().lower()
    return normalized.split("/", 1)[0] or "unknown"


def normalize_triage_status(raw_status: str) -> str:
    s = raw_status.strip().upper()
    if s in ("AUTO_PUBLISHED", "ACCEPTED", "APPROVED"):
        return "AUTO_PUBLISHED"
    elif s in ("REJECTED", "DECLINED"):
        return "REJECTED"
    elif s in ("PENDING_INBOX", "PENDING"):
        return "PENDING_INBOX"
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail=f"Invalid triage status '{raw_status}'. Allowed: 'AUTO_PUBLISHED', 'REJECTED'",
    )


def decide_auto_publish(
    media_type: str,
    face_count: int,
    confidence_scores: Dict[str, float],
) -> bool:
    """Apply the shared biometric auto-publish contract.

    Auto-publish requires an image, exactly one detected face, exactly one
    confident match, and a confidence at or above the contract threshold.
    """
    scores = list(confidence_scores.values())
    return (
        media_kind(media_type) == "image"
        and face_count == 1
        and len(confidence_scores) == 1
        and bool(scores)
        and scores[0] >= settings.MATCH_THRESHOLD
    )


async def mirror_triage_to_biometrics(
    source_media_id: Optional[str],
    target_status: str,
    reason: Optional[str] = None,
) -> None:
    """Best-effort mirror of a Postgres triage decision into the raw queue.

    Postgres remains authoritative. A biometrics outage must never roll back
    or fail a triage that the reviewer already completed.
    """
    if not source_media_id:
        return

    payload = {
        "status": "accepted" if target_status == "AUTO_PUBLISHED" else "rejected",
        "reason": reason,
    }
    headers = (
        {"X-API-Key": settings.BIOMETRICS_API_KEY}
        if settings.BIOMETRICS_API_KEY
        else {}
    )
    url = (
        f"{settings.BIOMETRICS_SERVICE_URL}/api/v1/biometrics/inbox/"
        f"{quote(source_media_id, safe='')}/triage"
    )
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.patch(url, json=payload, headers=headers)
        if response.status_code >= 400:
            print(
                "[media] raw-queue triage mirror failed: "
                f"{response.status_code} {response.text}"
            )
    except httpx.HTTPError as exc:
        print(f"[media] raw-queue triage mirror unavailable: {exc}")


@router.get("/inbox", response_model=APIResponse[List[MediaContributionResponse]])
async def get_media_inbox(
    media_status: str = Query(
        default="PENDING_INBOX",
        alias="status",
        description="PENDING_INBOX (default), AUTO_PUBLISHED, or REJECTED",
    ),
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user_context),
) -> APIResponse[List[MediaContributionResponse]]:
    """
    Query media contributions by triage status.

    The default remains the manual-review inbox, while `?status=` lets the
    timeline/rejected views read the same Postgres source of truth.
    """
    target_status = normalize_triage_status(media_status)
    stmt = select(MediaContribution).where(
        MediaContribution.status == target_status
    )
    res = await db.execute(stmt)
    items = res.scalars().all()

    response_data = [MediaContributionResponse.model_validate(item) for item in items]
    return APIResponse(
        success=True,
        message=f"Retrieved {len(response_data)} media items with status {target_status}",
        data=response_data,
    )


@router.get("/timeline/{user_id}", response_model=APIResponse[List[MediaContributionResponse]])
async def get_user_media_timeline(
    user_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user_context),
) -> APIResponse[List[MediaContributionResponse]]:
    """
    Retrieve published media tagged with the given member UUID for their generational timeline.
    Sprint 4 timeline integration.
    """
    user_id_str = str(user_id)
    stmt = select(MediaContribution).where(MediaContribution.status == "AUTO_PUBLISHED")
    res = await db.execute(stmt)
    all_published = res.scalars().all()

    # Filter where face matched user or user uploaded
    matched = []
    for item in all_published:
        faces = item.matched_face_ids or []
        if user_id_str in faces or str(item.uploader_id) == user_id_str:
            matched.append(MediaContributionResponse.model_validate(item))

    return APIResponse(
        success=True,
        message=f"Retrieved {len(matched)} published media items for member timeline",
        data=matched,
    )


@router.post("/", response_model=APIResponse[MediaContributionResponse], status_code=status.HTTP_201_CREATED)
async def register_media_contribution(
    media_in: MediaContributionCreate,
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user_context),
) -> APIResponse[MediaContributionResponse]:
    """Register newly uploaded media and biometric matching results into the vault."""
    if current_user.role == "VIEWER":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Viewer accounts are not permitted to contribute media assets",
        )

    joint_family_id = media_in.joint_family_id or current_user.joint_family_id or UUID("11111111-1111-1111-1111-111111111111")
    uploader_id = media_in.uploader_id or current_user.user_id

    initial_status = (
        "AUTO_PUBLISHED"
        if decide_auto_publish(
            media_in.media_type,
            len(media_in.matched_face_ids or []),
            media_in.confidence_scores,
        )
        else "PENDING_INBOX"
    )

    new_media = MediaContribution(
        joint_family_id=joint_family_id,
        uploader_id=uploader_id,
        media_title=media_in.media_title,
        media_type=media_in.media_type,
        r2_storage_key=media_in.r2_storage_key,
        matched_face_ids=media_in.matched_face_ids,
        confidence_scores=media_in.confidence_scores,
        status=initial_status,
        approval_timestamp=datetime.now(timezone.utc) if initial_status == "AUTO_PUBLISHED" else None,
    )

    db.add(new_media)
    await db.flush()
    await db.refresh(new_media)

    return APIResponse(
        success=True,
        message="Media contribution registered successfully",
        data=MediaContributionResponse.model_validate(new_media),
    )


@router.post("/ingest", response_model=APIResponse[MediaContributionResponse], status_code=status.HTTP_201_CREATED)
async def ingest_media(
    media_in: MediaContributionCreate,
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user_context),
) -> APIResponse[MediaContributionResponse]:
    """Run biometrics on an uploaded object and persist the inbox row.

    The browser uploads directly to R2 or the biometrics local-upload route,
    then calls this endpoint with the resulting storage key / public URL.
    """
    if current_user.role == "VIEWER":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Viewer accounts are not permitted to contribute media assets",
        )

    joint_family_id = (
        media_in.joint_family_id
        or current_user.joint_family_id
        or UUID("11111111-1111-1111-1111-111111111111")
    )
    uploader_id = media_in.uploader_id or current_user.user_id
    source_media_id = media_in.source_media_id or f"media_{uuid.uuid4().hex}"
    kind = media_kind(media_in.media_type)

    faces: List[Dict[str, Any]] = []
    biometric_result: Dict[str, Any] = {}
    error: Optional[str] = None
    biometric_thumbnail: Optional[str] = None

    if kind == "image":
        try:
            headers = (
                {"X-API-Key": settings.BIOMETRICS_API_KEY}
                if settings.BIOMETRICS_API_KEY
                else {}
            )
            async with httpx.AsyncClient(timeout=45.0) as client:
                response = await client.post(
                    f"{settings.BIOMETRICS_SERVICE_URL}/api/v1/biometrics/match",
                    json={
                        "media_id": source_media_id,
                        "r2_url": media_in.r2_storage_key,
                        "media_type": kind,
                        "uploaded_by": str(uploader_id),
                    },
                    headers=headers,
                )
            response.raise_for_status()
            match = response.json()
            faces = match.get("faces", []) or []
            error = match.get("error")
            biometric_thumbnail = match.get("thumbnail_url")
            biometric_result = {
                "faces": faces,
                "error": error,
                "status": match.get("status"),
                "thumbnail_url": biometric_thumbnail,
            }
        except httpx.HTTPError as exc:
            # The media still belongs in the inbox: a human can triage it even
            # if the biometrics service is temporarily unavailable.
            error = f"biometrics unavailable: {exc}"
            biometric_result = {"faces": [], "error": error}
    else:
        error = f"non-image media ({kind}) always requires review"
        biometric_result = {"faces": [], "error": error}

    matched_face_ids: List[str] = []
    confidence_scores: Dict[str, float] = {}
    for face in faces:
        best = face.get("match")
        if best and best.get("person_id") is not None:
            person_id = str(best["person_id"])
            matched_face_ids.append(person_id)
            confidence_scores[person_id] = float(best.get("confidence", 0.0))

    # Auto-publish only when the contract's rule is satisfied: exactly one
    # detected face, a confident match, and an image.
    auto_publish = decide_auto_publish(media_in.media_type, len(faces), confidence_scores)
    initial_status = "AUTO_PUBLISHED" if auto_publish else "PENDING_INBOX"

    new_media = MediaContribution(
        joint_family_id=joint_family_id,
        uploader_id=uploader_id,
        uploader_name=current_user.full_name,
        media_title=media_in.media_title,
        media_type=media_in.media_type,
        r2_storage_key=media_in.r2_storage_key,
        thumbnail_url=(
            media_in.thumbnail_url
            or biometric_thumbnail
            or (media_in.r2_storage_key if kind == "image" else None)
        ),
        source_media_id=source_media_id,
        matched_face_ids=matched_face_ids,
        confidence_scores=confidence_scores,
        biometric_result=biometric_result,
        status=initial_status,
        approval_timestamp=datetime.now(timezone.utc) if auto_publish else None,
    )

    db.add(new_media)
    await db.flush()
    await db.refresh(new_media)

    return APIResponse(
        success=True,
        message=(
            "Media auto-published after a confident match"
            if auto_publish
            else "Media sent to the review inbox"
        ),
        data=MediaContributionResponse.model_validate(new_media),
    )


@router.patch("/{media_id}/triage", response_model=APIResponse[MediaContributionResponse])
async def triage_media(
    media_id: UUID,
    triage_in: MediaTriageRequest,
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user_context),
) -> APIResponse[MediaContributionResponse]:
    """
    Accept or reject an individual media item from the inbox.
    Sets status to AUTO_PUBLISHED or REJECTED and records audit details.
    """
    if current_user.role not in ("ADMIN", "MEMBER"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Role '{current_user.role}' is not authorized to triage media assets",
        )

    stmt = select(MediaContribution).where(MediaContribution.id == media_id)
    res = await db.execute(stmt)
    item = res.scalars().first()

    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Media contribution '{media_id}' not found",
        )

    target_status = normalize_triage_status(triage_in.status)
    item.status = target_status
    item.approved_by = current_user.user_id
    item.approval_timestamp = datetime.now(timezone.utc)
    if triage_in.rejection_reason:
        item.rejection_reason = triage_in.rejection_reason

    await db.flush()
    await db.refresh(item)
    await mirror_triage_to_biometrics(
        item.source_media_id, target_status, triage_in.rejection_reason
    )

    return APIResponse(
        success=True,
        message=f"Media item '{media_id}' successfully triaged as {target_status}",
        data=MediaContributionResponse.model_validate(item),
    )


@router.post("/batch-triage", response_model=APIResponse[BatchTriageResponse])
async def batch_triage_media(
    batch_in: BatchTriageRequest,
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user_context),
) -> APIResponse[BatchTriageResponse]:
    """
    Bulk triage endpoint for household heads to accept or reject multiple media items at once.
    Sprint 4 D2 requirement requested by Raghuvendra.
    """
    if current_user.role not in ("ADMIN", "MEMBER"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Role '{current_user.role}' is not authorized to perform batch triage on media assets",
        )

    target_status = normalize_triage_status(batch_in.status)
    succeeded: List[UUID] = []
    failed: List[UUID] = []

    stmt = select(MediaContribution).where(MediaContribution.id.in_(batch_in.media_ids))
    res = await db.execute(stmt)
    items = {item.id: item for item in res.scalars().all()}

    now_utc = datetime.now(timezone.utc)
    for m_id in batch_in.media_ids:
        item = items.get(m_id)
        if item:
            item.status = target_status
            item.approved_by = current_user.user_id
            item.approval_timestamp = now_utc
            if batch_in.rejection_reason:
                item.rejection_reason = batch_in.rejection_reason
            succeeded.append(m_id)
        else:
            failed.append(m_id)

    await db.flush()

    for m_id in succeeded:
        item = items.get(m_id)
        if item is not None:
            await mirror_triage_to_biometrics(
                item.source_media_id,
                target_status,
                batch_in.rejection_reason,
            )

    return APIResponse(
        success=True,
        message=f"Batch triage completed: {len(succeeded)} updated to {target_status}, {len(failed)} not found",
        data=BatchTriageResponse(
            processed_count=len(succeeded),
            succeeded_ids=succeeded,
            failed_ids=failed,
            status=target_status,
        ),
    )


@router.get("/{media_id}", response_model=APIResponse[MediaContributionResponse])
async def get_media_item(
    media_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user_context),
) -> APIResponse[MediaContributionResponse]:
    """Retrieve details of a single media contribution."""
    stmt = select(MediaContribution).where(MediaContribution.id == media_id)
    res = await db.execute(stmt)
    item = res.scalars().first()

    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Media contribution '{media_id}' not found",
        )

    return APIResponse(
        success=True,
        message="Media item retrieved successfully",
        data=MediaContributionResponse.model_validate(item),
    )
