from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
import uuid
import os
from dotenv import load_dotenv

from r2_client import generate_presigned_upload_url, R2ConfigurationError
from face_processor import face_processor
from cluster_engine import cluster_engine
from typing import List, Optional, Dict, Any

load_dotenv()

PORT = int(os.getenv("PORT", 8002))

app = FastAPI(title="FamilyVault Biometrics Service")

MOCK_INBOX = []
MOCK_TIMELINE = []
MOCK_VAULT = []

class UploadRequest(BaseModel):
    file_name: str
    content_type: str

class UploadResponse(BaseModel):
    upload_url: str
    public_url: str
    file_name: str

class MatchRequest(BaseModel):
    media_id: str
    r2_url: str
    media_type: str = "image"

class MatchResponse(BaseModel):
    media_id: str
    r2_url: str
    status: str
    faces: List[Dict[str, Any]]

@app.get("/health")
def health_check():
    return {"status": "ok", "service": "biometrics-service"}

@app.post("/api/v1/biometrics/upload-url", response_model=UploadResponse)
def get_upload_url(request: UploadRequest):
    """
    Generates a secure, time-limited presigned URL for the frontend 
    to upload media directly to Cloudflare R2 without passing through the backend.
    """
# Ensure a unique filename to prevent overwrites
    ext = request.file_name.split(".")[-1] if "." in request.file_name else ""
    unique_filename = f"{uuid.uuid4().hex}.{ext}" if ext else uuid.uuid4().hex
    try:
        url_data = generate_presigned_upload_url(unique_filename, request.content_type)
    except R2ConfigurationError as e:
        raise HTTPException(status_code=503, detail=str(e)) from e

    if not url_data:
        raise HTTPException(status_code=500, detail="Failed to generate upload URL")
    return url_data

@app.post("/api/v1/biometrics/match", response_model=MatchResponse)
def match_faces(request: MatchRequest):
    """
    Downloads the provided R2 URL, runs multi-face detection using InsightFace,
    extracts 512D embeddings, and returns cosine similarity matches against the DB.
    Also handles smart routing to Timeline or Inbox.
    """
    try:
        faces_data = []
        status = "processed"
        routed_to = "inbox"

        if request.media_type != "image":
            routed_to = "inbox"
            item = {"media_id": request.media_id, "r2_url": request.r2_url, "media_type": request.media_type, "faces": []}
            MOCK_INBOX.append(item)
            MOCK_VAULT.append(item)
        else:
            faces_data = face_processor.process_image(request.r2_url)
            
            # Routing logic
            if len(faces_data) == 0:
                routed_to = "inbox"
                MOCK_INBOX.append({"media_id": request.media_id, "r2_url": request.r2_url, "media_type": request.media_type, "faces": faces_data})
            elif len(faces_data) > 1 or any(face.get("action_required", False) for face in faces_data):
                routed_to = "inbox"
                MOCK_INBOX.append({"media_id": request.media_id, "r2_url": request.r2_url, "media_type": request.media_type, "faces": faces_data})
            else:
                routed_to = "timeline"
                MOCK_TIMELINE.append({"media_id": request.media_id, "r2_url": request.r2_url, "media_type": request.media_type, "faces": faces_data})

        return MatchResponse(
            media_id=request.media_id,
            r2_url=request.r2_url,
            status=f"{status} - routed to {routed_to}",
            faces=faces_data
        )
    except Exception as e:
        print(f"Error during matching: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/v1/biometrics/inbox")
def get_inbox():
    return {"pending_items": MOCK_INBOX}

@app.get("/api/v1/biometrics/timeline")
def get_timeline():
    return {"published_items": MOCK_TIMELINE}

@app.get("/api/v1/biometrics/vault")
def get_vault():
    return {"vault_items": MOCK_VAULT}
class DetectAllFacesRequest(BaseModel):
    media_id: str
    r2_url: str

class DetectAllFacesResponse(BaseModel):
    media_id: str
    faces: List[Dict[str, Any]]

@app.post("/api/v1/biometrics/detect-all-faces", response_model=DetectAllFacesResponse)
def detect_all_faces(request: DetectAllFacesRequest):
    """
    Scans a group photo, detects up to 15 distinct faces using RetinaFace,
    computes bounding boxes, and extracts 512D ArcFace embeddings for each face crop.
    """
    try:
        faces = cluster_engine.detect_and_cluster(request.r2_url)
        return DetectAllFacesResponse(
            media_id=request.media_id,
            faces=faces
        )
    except Exception as e:
        print(f"Error during detect-all-faces: {e}")
        raise HTTPException(status_code=500, detail=str(e))
