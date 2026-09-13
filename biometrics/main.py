from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
import uuid
import os
from dotenv import load_dotenv

from r2_client import generate_presigned_upload_url
from face_processor import face_processor
from typing import List, Optional, Dict, Any

load_dotenv()

PORT = int(os.getenv("PORT", 8002))

app = FastAPI(title="FamilyVault Biometrics Service")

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
    
    url_data = generate_presigned_upload_url(unique_filename, request.content_type)
    
    if not url_data:
        raise HTTPException(status_code=500, detail="Failed to generate upload URL")
        
    return url_data

@app.post("/api/v1/biometrics/match", response_model=MatchResponse)
def match_faces(request: MatchRequest):
    """
    Downloads the provided R2 URL, runs multi-face detection using InsightFace,
    extracts 512D embeddings, and returns cosine similarity matches against the DB.
    """
    try:
        faces_data = face_processor.process_image(request.r2_url)
        return MatchResponse(
            media_id=request.media_id,
            r2_url=request.r2_url,
            status="processed",
            faces=faces_data
        )
    except Exception as e:
        print(f"Error during matching: {e}")
        raise HTTPException(status_code=500, detail=str(e))
