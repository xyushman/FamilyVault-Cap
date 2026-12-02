"""Tests for the Core Backend → biometrics → Postgres ingest bridge."""

import asyncio
import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
from fastapi.testclient import TestClient

from app.api.v1.endpoints import media as media_endpoint
from app.api.v1.endpoints.media import decide_auto_publish
from app.core.database import get_db
from app.main import app

client = TestClient(app)

DAVID_ID = uuid.UUID("00000000-0000-0000-0000-000000000003")
JOINT_FAMILY_ID = uuid.UUID("11111111-1111-1111-1111-111111111111")


class FakeResponse:
    def __init__(self, payload: dict, status_code: int = 200):
        self.payload = payload
        self.status_code = status_code

    def raise_for_status(self):
        if self.status_code >= 400:
            raise httpx.HTTPStatusError(
                "biometrics error",
                request=httpx.Request("POST", "http://biometrics:8002"),
                response=httpx.Response(self.status_code),
            )

    def json(self):
        return self.payload


class FakeAsyncClient:
    response = FakeResponse({})
    calls = 0

    def __init__(self, *args, **kwargs):
        type(self).calls += 1

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def post(self, *args, **kwargs):
        return self.response


def override_db():
    session = AsyncMock()

    async def assign_id(instance):
        # A real flush/refresh would fill the server-side UUID default.
        instance.id = uuid.uuid4()

    session.flush = AsyncMock()
    session.refresh = AsyncMock(side_effect=assign_id)
    session.add = MagicMock()
    yield session


def ingest_payload(media_type: str = "image/jpeg") -> dict:
    return {
        "media_title": "reunion.jpg",
        "media_type": media_type,
        "r2_storage_key": "http://localhost:18002/api/v1/biometrics/media/reunion.jpg",
        "source_media_id": "test_media_1",
    }


def confident_match() -> dict:
    return {
        "media_id": "test_media_1",
        "r2_url": "http://localhost:18002/api/v1/biometrics/media/reunion.jpg",
        "thumbnail_url": "http://localhost:18002/api/v1/biometrics/media/reunion.jpg",
        "status": "timeline",
        "faces": [
            {
                "face_id": "face_1",
                "bbox": [10, 20, 110, 120],
                "match": {
                    "person_id": str(DAVID_ID),
                    "name": "David Vance",
                    "confidence": 0.92,
                },
                "action_required": False,
            }
        ],
        "error": None,
    }


def test_confident_single_face_auto_publishes():
    app.dependency_overrides[get_db] = override_db
    FakeAsyncClient.response = FakeResponse(confident_match())
    try:
        with patch.object(media_endpoint.httpx, "AsyncClient", FakeAsyncClient):
            res = client.post("/api/v1/media/ingest", json=ingest_payload())
        assert res.status_code == 201, res.text
        data = res.json()["data"]
        assert data["status"] == "AUTO_PUBLISHED"
        assert data["matched_face_ids"] == [str(DAVID_ID)]
        assert data["confidence_scores"][str(DAVID_ID)] == 0.92
        assert data["biometric_result"]["faces"][0]["match"]["name"] == "David Vance"
    finally:
        app.dependency_overrides.clear()


def test_two_faces_go_to_inbox():
    app.dependency_overrides[get_db] = override_db
    payload = confident_match()
    payload["faces"].append(
        {
            "face_id": "face_2",
            "bbox": [200, 20, 300, 120],
            "match": None,
            "action_required": True,
            "suggested_persons": [],
        }
    )
    FakeAsyncClient.response = FakeResponse(payload)
    try:
        with patch.object(media_endpoint.httpx, "AsyncClient", FakeAsyncClient):
            res = client.post("/api/v1/media/ingest", json=ingest_payload())
        assert res.status_code == 201, res.text
        assert res.json()["data"]["status"] == "PENDING_INBOX"
    finally:
        app.dependency_overrides.clear()


def test_non_image_goes_to_inbox_without_biometrics_call():
    app.dependency_overrides[get_db] = override_db
    try:
        FakeAsyncClient.calls = 0
        with patch.object(media_endpoint.httpx, "AsyncClient", FakeAsyncClient):
            res = client.post(
                "/api/v1/media/ingest", json=ingest_payload("audio/mpeg")
            )
        assert res.status_code == 201, res.text
        assert res.json()["data"]["status"] == "PENDING_INBOX"
        assert "non-image" in res.json()["data"]["biometric_result"]["error"]
        assert FakeAsyncClient.calls == 0
    finally:
        app.dependency_overrides.clear()


def test_auto_publish_requires_single_image_face_at_threshold():
    person = str(DAVID_ID)

    assert decide_auto_publish("image/jpeg", 1, {person: 0.92}) is True
    assert decide_auto_publish("image/jpeg", 1, {person: 0.8499}) is False
    assert decide_auto_publish("image/jpeg", 2, {person: 0.92}) is False
    assert decide_auto_publish("audio/mpeg", 1, {person: 0.92}) is False
    assert decide_auto_publish("image/jpeg", 1, {}) is False


def test_triage_mirror_posts_decision_to_raw_queue():
    calls = []

    class MirrorClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def patch(self, url, json=None, headers=None):
            calls.append({"url": url, "json": json, "headers": headers})
            return FakeResponse({"success": True})

    with patch.object(media_endpoint.httpx, "AsyncClient", MirrorClient):
        asyncio.run(
            media_endpoint.mirror_triage_to_biometrics(
                "test_media_1", "AUTO_PUBLISHED", None
            )
        )

    assert len(calls) == 1
    assert calls[0]["url"].endswith("/api/v1/biometrics/inbox/test_media_1/triage")
    assert calls[0]["json"] == {"status": "accepted", "reason": None}


def test_triage_mirror_without_source_id_is_a_noop():
    calls = []

    class MirrorClient:
        def __init__(self, *args, **kwargs):
            calls.append("constructed")

    with patch.object(media_endpoint.httpx, "AsyncClient", MirrorClient):
        asyncio.run(media_endpoint.mirror_triage_to_biometrics(None, "REJECTED"))

    assert calls == []


def test_biometrics_failure_still_creates_inbox_row():
    app.dependency_overrides[get_db] = override_db

    class FailingClient(FakeAsyncClient):
        async def post(self, *args, **kwargs):
            raise httpx.ConnectError("biometrics down")

    try:
        with patch.object(media_endpoint.httpx, "AsyncClient", FailingClient):
            res = client.post("/api/v1/media/ingest", json=ingest_payload())
        assert res.status_code == 201, res.text
        data = res.json()["data"]
        assert data["status"] == "PENDING_INBOX"
        assert "biometrics unavailable" in data["biometric_result"]["error"]
    finally:
        app.dependency_overrides.clear()
