"""Guard against silent drift of the biometric matching contract.

The frontend, Core Backend and biometrics service must all agree on the
0.85 threshold and 512-dimensional InsightFace embeddings.
"""

import importlib.util
import json
import re
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
CONTRACT_PATH = PROJECT_ROOT / "contracts" / "MATCH_CONSTANTS.json"
BIOMETRICS_DIR = PROJECT_ROOT / "biometrics"


def test_match_constants_contract():
    contract = json.loads(CONTRACT_PATH.read_text(encoding="utf-8"))
    assert contract["MATCH_THRESHOLD"] == 0.85
    assert contract["SUGGESTION_FLOOR"] == 0.70
    assert contract["EMBEDDING_DIMENSION"] == 512
    assert contract["MODEL_FAMILY"] == "InsightFace-ArcFace"
    assert contract["DISTANCE_METRIC"] == "cosine_similarity"
    assert "exactly one face" in contract["AUTO_PUBLISH_RULE"]
    assert "more than one face" in contract["INBOX_QUEUE_RULE"]
    assert "media_type != 'image'" in contract["INBOX_QUEUE_RULE"]


def test_backend_threshold_is_contract_derived():
    source = (
        PROJECT_ROOT / "backend" / "app" / "core" / "config.py"
    ).read_text(encoding="utf-8")
    assert "DEFAULT_MATCH_THRESHOLD = 0.85" in source
    assert "MATCH_CONTRACT_PATH" in source
    assert "_contract_value(" in source
    assert 'SUGGESTION_FLOOR' in source


def test_frontend_constants_match_contract():
    generated = (
        PROJECT_ROOT / "frontend" / "lib" / "biometric-contract.ts"
    ).read_text(encoding="utf-8")
    assert re.search(r"MATCH_THRESHOLD = 0\.85", generated)
    assert re.search(r"SUGGESTION_FLOOR = 0\.70", generated)
    assert re.search(r"EMBEDDING_DIMENSION = 512", generated)

    media_inbox = (
        PROJECT_ROOT / "frontend" / "lib" / "media-inbox.ts"
    ).read_text(encoding="utf-8")
    assert 'from "./biometric-contract"' in media_inbox
    assert "export const AUTO_THRESHOLD = MATCH_THRESHOLD;" in media_inbox
    assert "export const INBOX_FLOOR = SUGGESTION_FLOOR;" in media_inbox


def test_biometrics_resolves_threshold_from_contract(monkeypatch):
    monkeypatch.delenv("MATCH_THRESHOLD", raising=False)
    if str(BIOMETRICS_DIR) not in sys.path:
        sys.path.insert(0, str(BIOMETRICS_DIR))
    spec = importlib.util.spec_from_file_location(
        "biometrics_contract_config", BIOMETRICS_DIR / "config.py"
    )
    config = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = config
    spec.loader.exec_module(config)

    assert config.MATCH_THRESHOLD == 0.85
    assert config.SUGGESTION_FLOOR == 0.70
    assert config.EMBEDDING_DIMENSION == 512
    assert config.threshold_parity() is True

    match_response = (
        BIOMETRICS_DIR / "main.py"
    ).read_text(encoding="utf-8")
    for key in ("media_id", "r2_url", "status", "faces", "error"):
        assert f"{key}:" in match_response
