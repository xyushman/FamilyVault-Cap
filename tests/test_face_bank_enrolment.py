"""Face-bank contract tests: 512D enrolment, matching and the 0.85 boundary.

These tests load ``biometrics/face_bank.py`` directly so they do not import the
InsightFace model or start the service. Vectors are synthetic: no real face
embeddings are stored in the repository.
"""

import importlib.util
import json
import math
import sys
from pathlib import Path

import numpy as np
import pytest

PROJECT_ROOT = Path(__file__).resolve().parent.parent
BIOMETRICS_DIR = PROJECT_ROOT / "biometrics"
if str(BIOMETRICS_DIR) not in sys.path:
    sys.path.insert(0, str(BIOMETRICS_DIR))

_spec = importlib.util.spec_from_file_location(
    "biometrics_face_bank", BIOMETRICS_DIR / "face_bank.py"
)
face_bank_module = importlib.util.module_from_spec(_spec)
sys.modules[_spec.name] = face_bank_module
_spec.loader.exec_module(face_bank_module)
FaceBank = face_bank_module.FaceBank


def unit_vector(first: float) -> list[float]:
    """512D vector whose cosine similarity with [1, 0, ...] is ``first``."""
    vector = np.zeros(512, dtype=np.float64)
    vector[0] = first
    vector[1] = math.sqrt(max(0.0, 1.0 - first * first))
    return vector.tolist()


def test_enrol_and_match_round_trip(tmp_path):
    bank = FaceBank(path=tmp_path / "face_bank.json")
    person_id = "00000000-0000-0000-0000-000000000003"
    bank.enroll(person_id, "David Vance", unit_vector(1.0))

    result = bank.match(unit_vector(1.0), threshold=0.85, floor=0.70)
    assert result["match"]["person_id"] == person_id
    assert result["match"]["confidence"] >= 0.85
    assert bank.size() == 1
    assert bank.list_persons()[0]["embedding_dim"] == 512


def test_below_threshold_is_a_suggestion(tmp_path):
    bank = FaceBank(path=tmp_path / "face_bank.json")
    bank.enroll("sarah", "Sarah Vance", unit_vector(1.0))

    result = bank.match(unit_vector(0.80), threshold=0.85, floor=0.70)
    assert result["match"] is None
    assert result["suggestions"]
    assert result["suggestions"][0]["person_id"] == "sarah"


def test_threshold_boundary_0_849_vs_0_850(tmp_path):
    bank = FaceBank(path=tmp_path / "face_bank.json")
    bank.enroll("p1", "Person One", unit_vector(1.0))

    below = bank.match(unit_vector(0.849), threshold=0.85, floor=0.70)
    at = bank.match(unit_vector(0.850), threshold=0.85, floor=0.70)

    assert below["match"] is None
    assert at["match"] is not None


def test_rounded_0_8499_does_not_become_auto_publish(tmp_path):
    bank = FaceBank(path=tmp_path / "face_bank.json")
    bank.enroll("boundary", "Boundary Person", unit_vector(1.0))

    # round(0.84996, 4) == 0.85, but the raw cosine is still below 0.85.
    # The displayed confidence may be 0.85; the routing decision must not be.
    result = bank.match(unit_vector(0.84996), threshold=0.85, floor=0.70)

    assert result["match"] is None
    assert result["suggestions"]
    assert result["suggestions"][0]["person_id"] == "boundary"
    assert result["suggestions"][0]["confidence"] == 0.85
    assert "_similarity" not in result["suggestions"][0]


def test_wrong_dimension_is_rejected(tmp_path):
    bank = FaceBank(path=tmp_path / "face_bank.json")
    with pytest.raises(ValueError):
        bank.enroll("x", "Broken", [0.1] * 128)


def test_enrolment_survives_reload(tmp_path):
    path = tmp_path / "face_bank.json"
    FaceBank(path=path).enroll("p2", "Person Two", unit_vector(1.0))

    reloaded = FaceBank(path=path)
    assert reloaded.size() == 1
    assert reloaded.match(unit_vector(1.0), threshold=0.85)["match"]["person_id"] == "p2"


def test_multiple_samples_match_on_best_similarity(tmp_path):
    bank = FaceBank(path=tmp_path / "face_bank.json")
    bank.enroll(
        "multi",
        "Multi Sample",
        embeddings=[unit_vector(0.60), unit_vector(1.0)],
        source="test",
    )

    # A single 0.60 template would be far below the 0.85 threshold.
    result = bank.match(unit_vector(1.0), threshold=0.85, floor=0.70)
    assert result["match"]["person_id"] == "multi"
    assert result["match"]["confidence"] == 1.0

    summary = bank.list_persons()[0]
    assert summary["samples"] == 2
    assert summary["embedding_dim"] == 512
    assert summary["source"] == "test"


def test_merge_appends_deduplicates_and_respects_cap(tmp_path):
    bank = FaceBank(path=tmp_path / "face_bank.json")
    bank.enroll("p3", "Person Three", unit_vector(1.0), source="test")
    bank.enroll(
        "p3",
        "Person Three",
        embeddings=[unit_vector(1.0), unit_vector(0.9)],
        merge=True,
        source="test",
    )
    assert bank.list_persons()[0]["samples"] == 2

    bank.enroll(
        "p3",
        "Person Three",
        embeddings=[unit_vector(0.8)],
        merge=True,
        source="test",
        max_samples=2,
    )
    # Oldest sample is dropped; the cap is honoured.
    assert bank.list_persons()[0]["samples"] == 2


def test_legacy_single_embedding_entry_still_matches(tmp_path):
    path = tmp_path / "face_bank.json"
    path.write_text(
        json.dumps(
            {
                "persons": {
                    "legacy": {
                        "name": "Legacy Person",
                        "embedding": unit_vector(1.0),
                        "updated_at": "2026-01-01T00:00:00+00:00",
                    }
                }
            }
        ),
        encoding="utf-8",
    )

    bank = FaceBank(path=path)
    assert bank.size() == 1
    assert bank.list_persons()[0]["samples"] == 1
    assert bank.match(unit_vector(1.0), threshold=0.85)["match"]["person_id"] == "legacy"


def test_enrolment_audit_trail_records_mutations(tmp_path):
    bank = FaceBank(path=tmp_path / "face_bank.json")
    bank.enroll("audit-1", "Audit One", unit_vector(1.0), source="test")
    bank.enroll(
        "audit-1",
        "Audit One",
        embedding=unit_vector(0.9),
        merge=True,
        source="test",
    )
    bank.remove("audit-1", source="test")

    events = bank.read_audit(limit=10)
    actions = [event["action"] for event in events]
    assert actions == ["enroll", "enroll", "remove"]
    assert events[0]["person_id"] == "audit-1"
    assert events[0]["source"] == "test"
    assert events[0]["embedding_dim"] == 512
    assert events[1]["samples"] == 2

