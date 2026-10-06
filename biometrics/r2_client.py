import os
import boto3
from botocore.exceptions import ClientError
from dotenv import load_dotenv

load_dotenv()

R2_BUCKET_NAME = os.getenv("R2_BUCKET_NAME", "familyvault-media")
R2_ACCESS_KEY_ID = os.getenv("R2_ACCESS_KEY_ID")
R2_SECRET_ACCESS_KEY = os.getenv("R2_SECRET_ACCESS_KEY")
R2_ENDPOINT_URL = os.getenv("R2_ENDPOINT_URL")
R2_PUBLIC_DOMAIN = os.getenv("R2_PUBLIC_DOMAIN")

class R2ConfigurationError(RuntimeError):
    """Raised when required Cloudflare R2 credentials are missing."""

def get_r2_client():
    """Initializes and returns a boto3 client configured for Cloudflare R2."""
    missing = [name for name, value in {
        "R2_ACCESS_KEY_ID": R2_ACCESS_KEY_ID,
        "R2_SECRET_ACCESS_KEY": R2_SECRET_ACCESS_KEY,
        "R2_ENDPOINT_URL": R2_ENDPOINT_URL,
    }.items() if not value]
    if missing:
        raise R2ConfigurationError(
            "Missing Cloudflare R2 configuration: "
            + ", ".join(missing)
            + ". Set these in biometrics/.env or the docker-compose environment."
        )
    return boto3.client(
        "s3",
        endpoint_url=R2_ENDPOINT_URL,
        aws_access_key_id=R2_ACCESS_KEY_ID,
        aws_secret_access_key=R2_SECRET_ACCESS_KEY,
        region_name="auto" # R2 uses "auto" for region
    )

def generate_presigned_upload_url(file_name: str, content_type: str, expiration: int = 900):
    """
    Generates a pre-signed PUT URL for uploading a file to R2.
    Returns the signed URL and the public CDN URL where the file will be accessible.
    """
    s3_client = get_r2_client()
    try:
        response = s3_client.generate_presigned_url(
            "put_object",
            Params={
                "Bucket": R2_BUCKET_NAME,
                "Key": file_name,
                "ContentType": content_type
            },
            ExpiresIn=expiration
        )
        
        public_url = f"{R2_PUBLIC_DOMAIN.rstrip('/')}/{file_name}"
        
        return {
            "upload_url": response,
            "public_url": public_url,
            "file_name": file_name
        }
    except ClientError as e:
        print(f"Error generating presigned URL: {e}")
        return None
