"""Enrol the Vance personas into the persistent face bank.

Run inside the biometrics container:
    docker compose exec -T biometrics python scripts/enroll_face_bank.py

Fixtures:
    biometrics/data/fixtures/faces/<key>.jpg          (key = arthur, eleanor, ...)

Additional samples for the same person are supported by adding
``<key>-2.jpg``, ``<key>-3.jpg``, and so on. Every file must contain exactly
one clearly visible face; group photos are rejected instead of silently
enrolling whichever face happens to be largest.

Useful flags:
    --check               List which fixtures are present (no model needed).
    --merge               Append samples to an existing person instead of
                          replacing their templates.
    --allow-multi-face    Accept the largest face in a multi-face image.
    --force-low-quality   Enrol even if the face-quality gate fails.

The script uses the same InsightFace model and 512D embedding shape as the
live service. It posts raw embeddings to /face-bank/enroll so it does not
depend on the service being able to fetch the fixture over HTTP.
"""

import argparse
import os
import sys
from pathlib import Path

import cv2
import requests

# Allow `python scripts/enroll_face_bank.py` from /app.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from config import DATA_DIR, MATCH_THRESHOLD  # noqa: E402
from face_processor import face_processor  # noqa: E402

BASE_URL = os.getenv("BIOMETRICS_INTERNAL_URL", "http://localhost:8002")
FIXTURES = DATA_DIR / "fixtures" / "faces"

PEOPLE = {
    "arthur": ("00000000-0000-0000-0000-000000000001", "Arthur Vance"),
    "eleanor": ("00000000-0000-0000-0000-000000000002", "Eleanor Vance"),
    "david": ("00000000-0000-0000-0000-000000000003", "David Vance"),
    "sarah": ("00000000-0000-0000-0000-000000000004", "Sarah Vance"),
    "michael": ("00000000-0000-0000-0000-000000000005", "Michael Vance"),
    "clara": ("00000000-0000-0000-0000-000000000006", "Clara Vance"),
    "robert": ("00000000-0000-0000-0000-000000000007", "Robert Vance"),
    "lucas": ("00000000-0000-0000-0000-000000000008", "Lucas Vance"),
    "sophia": ("00000000-0000-0000-0000-000000000009", "Sophia Vance"),
    "emma": ("00000000-0000-0000-0000-000000000010", "Emma Vance"),
}


def fixture_paths(key: str) -> list[Path]:
    """Every image for a person: ``key.jpg`` plus optional ``key-2.jpg`` ..."""
    return sorted(FIXTURES.glob(f"{key}*.jpg"))


def check_fixtures() -> int:
    missing = []
    for key, (_, name) in PEOPLE.items():
        paths = fixture_paths(key)
        if paths:
            print(f"[ready] {name}: {', '.join(p.name for p in paths)}")
        else:
            print(f"[missing] {name}: {FIXTURES / f'{key}.jpg'}")
            missing.append(key)
    print(f"\nReady: {len(PEOPLE) - len(missing)}/{len(PEOPLE)}")
    if missing:
        print(f"Missing fixtures: {', '.join(missing)}")
        return 1
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Enrol known faces.")
    parser.add_argument(
        "--check",
        action="store_true",
        help="Report fixture presence without loading the model or enrolling.",
    )
    parser.add_argument(
        "--merge",
        action="store_true",
        help="Append samples to existing people instead of replacing them.",
    )
    parser.add_argument(
        "--allow-multi-face",
        action="store_true",
        help="Use the largest face when a fixture contains several people.",
    )
    parser.add_argument(
        "--force-low-quality",
        action="store_true",
        help="Enrol faces that fail the size/blur quality gate.",
    )
    args = parser.parse_args()

    if args.check:
        return check_fixtures()

    app = face_processor.ensure_model()
    headers = {"X-API-Key": os.getenv("BIOMETRICS_API_KEY", "")}
    headers = {k: v for k, v in headers.items() if v}
    enrolled = 0
    skipped = 0

    for key, (person_id, name) in PEOPLE.items():
        paths = fixture_paths(key)
        if not paths:
            print(f"[skip] {name}: missing {FIXTURES / f'{key}.jpg'}")
            skipped += 1
            continue

        embeddings: list[list[float]] = []
        failed_reason = None
        for path in paths:
            img = cv2.imread(str(path))
            if img is None:
                failed_reason = f"could not decode {path.name}"
                break

            faces = app.get(img)
            if not faces:
                failed_reason = f"no face detected in {path.name}"
                break
            if len(faces) > 1 and not args.allow_multi_face:
                failed_reason = (
                    f"{len(faces)} faces in {path.name}; use a single-person "
                    "crop or --allow-multi-face"
                )
                break

            # Largest face wins only when explicitly allowed.
            best = max(
                faces,
                key=lambda f: (f.bbox[2] - f.bbox[0]) * (f.bbox[3] - f.bbox[1]),
            )
            quality = face_processor.assess_quality(img, best.bbox)
            if not quality["ok"] and not args.force_low_quality:
                failed_reason = (
                    f"{path.name} failed quality gate: "
                    f"{', '.join(quality['reasons'])}"
                )
                break

            embeddings.append(best.normed_embedding.tolist())

        if failed_reason:
            print(f"[skip] {name}: {failed_reason}")
            skipped += 1
            continue

        res = requests.post(
            f"{BASE_URL}/api/v1/biometrics/face-bank/enroll",
            json={
                "person_id": person_id,
                "name": name,
                "embeddings": embeddings,
                "merge": args.merge,
                "source": "script",
            },
            headers=headers,
            timeout=30,
        )
        if not res.ok:
            print(f"[fail] {name}: {res.status_code} {res.text}")
            skipped += 1
            continue

        print(f"[ok] {name} -> {person_id} ({len(embeddings)} sample(s))")
        enrolled += 1

    print(f"\nEnrolled: {enrolled}, skipped: {skipped}, threshold: {MATCH_THRESHOLD}")
    return 0 if enrolled == len(PEOPLE) else 1


if __name__ == "__main__":
    raise SystemExit(main())
