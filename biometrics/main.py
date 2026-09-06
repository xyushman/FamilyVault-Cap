from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
import uuid
import os
from dotenv import load_dotenv

from r2_client import generate_presigned_upload_url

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

