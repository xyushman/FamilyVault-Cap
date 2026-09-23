import pytest
from uuid import UUID
from fastapi.testclient import TestClient
from app.main import app
from scripts.seed import JOINT_FAMILY_ID, NUCLEAR_A_ID, PERSON_IDS

client = TestClient(app)


def test_household_members_includes_gender_and_clan():
    """
    Riya Gap 1 & 2: Ensure HouseholdMemberResponse contains gender, clan_id, and clan_name.
    """
    response = client.get(f"/api/v1/household/{NUCLEAR_A_ID}/members")
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True
    members = data["data"]
    assert len(members) > 0

    # Find human members
    human_members = [m for m in members if not m.get("is_pet")]
    assert len(human_members) > 0

    for m in human_members:
        # Gap 1: gender must be present
        assert "gender" in m
        assert m["gender"] in ["male", "female", "other", None]
        # Gap 2: clan fields must be present
        assert "clan_id" in m
        assert "clan_name" in m
        assert m["clan_id"] == str(JOINT_FAMILY_ID)
        assert m["clan_name"] == "Vance Ancestral Clan"
        assert "generation" in m


def test_service_role_api_key_authentication():
    """
    Riya Gap 3: Ensure scripts can authenticate via X-API-Key or Bearer token
    without requiring a live browser login session.
    """
    # 1. Test valid X-API-Key header
    headers = {"X-API-Key": "service-role-key-placeholder"}
    resp = client.get("/api/v1/users/me", headers=headers)
    assert resp.status_code == 200
    me_data = resp.json()["data"]
    assert me_data["role"] == "SERVICE_ROLE"
    assert me_data["email"] == "service-sync@familyvault.app"

    # 2. Test valid Bearer service token
    bearer_headers = {"Authorization": "Bearer service-role-key-placeholder"}
    resp_bearer = client.get("/api/v1/users/me", headers=bearer_headers)
    assert resp_bearer.status_code == 200
    assert resp_bearer.json()["data"]["role"] == "SERVICE_ROLE"

    # 3. Test invalid API key is rejected
    invalid_headers = {"X-API-Key": "invalid-secret-key-12345"}
    resp_invalid = client.get("/api/v1/users/me", headers=invalid_headers)
    assert resp_invalid.status_code == 401


def test_dedicated_clan_sync_endpoint_matches_neo4j_contract():
    """
    Verify dedicated graph sync endpoint GET /api/v1/users/sync/clan/{clan_id}/persons
    returns the 10 Vance Clan personas with 1:1 schema parity for Neo4j PersonIn.
    """
    headers = {"X-API-Key": "service-role-key-placeholder"}
    url = f"/api/v1/users/sync/clan/{JOINT_FAMILY_ID}/persons"
    response = client.get(url, headers=headers)
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True
    persons = data["data"]

    # Must contain all 10 Vance Clan seeded persons
    assert len(persons) == 10
    person_ids_received = {p["person_id"] for p in persons}
    expected_ids = {str(uid) for uid in PERSON_IDS.values()}
    assert person_ids_received == expected_ids

    # Verify Arthur Vance contract shape
    arthur = next(p for p in persons if p["person_id"] == str(PERSON_IDS["arthur"]))
    assert arthur["full_name"] == "Arthur Vance"
    assert arthur["role"] == "ADMIN"
    assert arthur["relation_to_head"] == "HEAD"
    assert arthur["generation"] == 1
    assert arthur["gender"] == "male"
    assert arthur["birth_date"] == "1948-03-15"
    assert arthur["clan_id"] == str(JOINT_FAMILY_ID)
    assert arthur["clan_name"] == "Vance Ancestral Clan"
    assert arthur["nuclear_household"] == "Patriarchal Household"

    # Verify Sophia Vance (Gen 3 granddaughter)
    sophia = next(p for p in persons if p["person_id"] == str(PERSON_IDS["sophia"]))
    assert sophia["full_name"] == "Sophia Vance"
    assert sophia["generation"] == 3
    assert sophia["gender"] == "female"
    assert sophia["clan_id"] == str(JOINT_FAMILY_ID)
