"""Seed the face bank from a group photo (legacy helper).

Prefer ``scripts/enroll_face_bank.py`` with labelled single-person crops: it
never has to guess which face belongs to which person.

This helper maps ``--person`` entries to faces **largest-first**, which is only
safe when you have visually confirmed the ordering. It therefore refuses to run
without ``--confirm-largest-first``.

Example (inside the biometrics container):

    python scripts/seed_face_bank.py \
        --image-url http://frontend:1111/group1.jpg \
        --person 00000000-0000-0000-0000-000000000001=Arthur Vance \
        --person 00000000-0000-0000-0000-000000000002=Eleanor Vance \
        --confirm-largest-first
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from cluster_engine import cluster_engine  # noqa: E402
from face_bank import face_bank  # noqa: E402


def parse_person(value: str):
    if "=" not in value:
        raise argparse.ArgumentTypeError("expected person_id=Display Name")
    person_id, name = value.split("=", 1)
    return person_id.strip(), name.strip()


def main() -> int:
    parser = argparse.ArgumentParser(description="Seed the face bank from a photo.")
    parser.add_argument("--image-url", required=True, help="Reachable image URL")
    parser.add_argument(
        "--person",
        action="append",
        type=parse_person,
        required=True,
        help="person_id=Display Name (repeat; mapped to faces largest-first)",
    )
    parser.add_argument(
        "--confirm-largest-first",
        action="store_true",
        help="Acknowledge that people map to faces largest-first.",
    )
    parser.add_argument(
        "--force-low-quality",
        action="store_true",
        help="Enrol faces that fail the size/blur quality gate.",
    )
    args = parser.parse_args()

    if not args.confirm_largest_first:
        print(
            "Refusing to guess identities. Re-run with --confirm-largest-first "
            "after checking the largest-first order, or use "
            "scripts/enroll_face_bank.py with labelled single-person crops."
        )
        return 1

    faces = cluster_engine.detect_and_cluster(
        args.image_url, include_embeddings=True
    )
    if not faces:
        print("No faces detected in image.")
        return 1

    print(f"Detected {len(faces)} face(s).")
    for (person_id, name), face in zip(args.person, faces):
        quality = face.get("quality", {})
        if not quality.get("ok", True) and not args.force_low_quality:
            print(
                f"[skip] {name}: {', '.join(quality.get('reasons', ['low quality']))}"
            )
            continue
        entry = face_bank.enroll(person_id, name, face["embedding"], source="seed-script")
        print(f"Enrolled {entry['name']} ({entry['person_id']}) from {face['face_id']}")

    print(f"Face bank now holds {face_bank.size()} person(s).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
