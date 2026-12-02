"""Create Supabase Auth users for the Vance personas.

Run with the service role key in the backend environment:
    docker compose exec -T backend python scripts/seed_auth.py

Idempotent: existing emails are skipped.
"""

import os
from pathlib import Path
import sys

# Ensure backend root is on sys.path when run as a script.
backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from supabase import create_client

PEOPLE = [
    ("arthur@familyvault.app", "Arthur Vance", "00000000-0000-0000-0000-000000000001"),
    ("eleanor@familyvault.app", "Eleanor Vance", "00000000-0000-0000-0000-000000000002"),
    ("david@familyvault.app", "David Vance", "00000000-0000-0000-0000-000000000003"),
    ("sarah@familyvault.app", "Sarah Vance", "00000000-0000-0000-0000-000000000004"),
    ("michael@familyvault.app", "Michael Vance", "00000000-0000-0000-0000-000000000005"),
    ("clara@familyvault.app", "Clara Vance", "00000000-0000-0000-0000-000000000006"),
    ("robert@familyvault.app", "Robert Vance", "00000000-0000-0000-0000-000000000007"),
    ("lucas@familyvault.app", "Lucas Vance", "00000000-0000-0000-0000-000000000008"),
    ("sophia@familyvault.app", "Sophia Vance", "00000000-0000-0000-0000-000000000009"),
    ("emma@familyvault.app", "Emma Vance", "00000000-0000-0000-0000-000000000010"),
]


def main() -> None:
    url = os.environ["SUPABASE_URL"]
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    client = create_client(url, key)
    password = os.getenv("DEMO_PASSWORD", "FamilyVault!2026")

    for email, full_name, user_id in PEOPLE:
        try:
            client.auth.admin.create_user(
                {
                    "email": email,
                    "password": password,
                    "email_confirm": True,
                    "user_metadata": {"full_name": full_name},
                    "id": user_id,
                }
            )
            print(f"[ok] {email}")
        except Exception as exc:
            print(f"[skip] {email}: {exc}")


if __name__ == "__main__":
    main()
