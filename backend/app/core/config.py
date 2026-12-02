import json
import os
from pathlib import Path
from typing import List, Union

from pydantic import AnyHttpUrl, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


DEFAULT_MATCH_THRESHOLD = 0.85
DEFAULT_SUGGESTION_FLOOR = 0.70


def _find_match_contract() -> Path | None:
    """Locate the shared biometric contract in Docker and from the repo root."""
    candidates = []
    configured = os.getenv("MATCH_CONTRACT_PATH")
    if configured:
        candidates.append(Path(configured))
    candidates.extend(
        [
            Path("/contracts/MATCH_CONSTANTS.json"),
            # backend/app/core/config.py -> repository root
            Path(__file__).resolve().parents[3] / "contracts" / "MATCH_CONSTANTS.json",
            Path.cwd() / "contracts" / "MATCH_CONSTANTS.json",
        ]
    )
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    return None


def _contract_value(key: str, default: float) -> float:
    contract_path = _find_match_contract()
    if contract_path is None:
        return default
    try:
        raw = json.loads(contract_path.read_text(encoding="utf-8"))
        return float(raw.get(key, default))
    except (OSError, TypeError, ValueError):
        return default


class Settings(BaseSettings):
    PROJECT_NAME: str = "FamilyVault Core API"
    ENVIRONMENT: str = "development"
    DEBUG: bool = True
    API_V1_STR: str = "/api/v1"

    # CORS
    BACKEND_CORS_ORIGINS: Union[List[str], str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:1111",
        "http://127.0.0.1:1111",
        "http://localhost:5173",
        "https://familyvault.vercel.app",
    ]

    @field_validator("BACKEND_CORS_ORIGINS", mode="before")
    def assemble_cors_origins(cls, v: Union[str, List[str]]) -> List[str]:
        if isinstance(v, str):
            if v.startswith("[") and v.endswith("]"):
                import json
                try:
                    return json.loads(v)
                except Exception:
                    pass
            return [i.strip() for i in v.split(",") if i.strip()]
        elif isinstance(v, list):
            return v
        return []


    # Database
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:54322/postgres"

    # Supabase Credentials & Service Keys
    SUPABASE_URL: str = "https://example.supabase.co"
    SUPABASE_ANON_KEY: str = "anon-key-placeholder"
    SUPABASE_SERVICE_ROLE_KEY: str = "service-role-key-placeholder"
    SERVICE_API_KEY: str = "service-role-key-placeholder"
    SUPABASE_JWT_SECRET: str = "jwt-secret-placeholder"


    # Cloudflare R2
    R2_ACCOUNT_ID: str = "r2-account-placeholder"
    R2_ACCESS_KEY_ID: str = "r2-access-key-placeholder"
    R2_SECRET_ACCESS_KEY: str = "r2-secret-placeholder"
    R2_BUCKET_NAME: str = "familyvault-media"
    R2_PUBLIC_DOMAIN: str = "https://media.familyvault.app"

    # Shared biometric contract. Env vars still override these defaults.
    MATCH_CONTRACT_PATH: str = "/contracts/MATCH_CONSTANTS.json"
    MATCH_THRESHOLD: float = Field(
        default_factory=lambda: _contract_value(
            "MATCH_THRESHOLD", DEFAULT_MATCH_THRESHOLD
        )
    )
    SUGGESTION_FLOOR: float = Field(
        default_factory=lambda: _contract_value(
            "SUGGESTION_FLOOR", DEFAULT_SUGGESTION_FLOOR
        )
    )

    # Internal service URLs and public pass URL
    BIOMETRICS_SERVICE_URL: str = "http://biometrics:8002"
    BIOMETRICS_API_KEY: str = ""
    PUBLIC_API_BASE_URL: str = "http://localhost:18000"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )


settings = Settings()
