# Quality Assurance, Testing & Security Matrix

**Owner:** Ayush  
**Stack:** Pytest, Postman Collections, Playwright (E2E), Bash / Python security audit scripts  

## Responsibilities
- Maintain testing matrix covering:
  - Database permission & tenant-isolation cases (PostgreSQL RLS).
  - Biometric threshold boundaries (`0.849` vs `0.850`).
  - Kinship-resolution edge cases.
- Cross-tenant multi-tenant breach simulation scripts: Verify no tenant can access another clan or nuclear family's private vault records.
- Biometric edge cases: multi-face group photos, zero-face detection, and non-destructive rejected media persistence.
- Manage the GitHub Project Kanban board and lead final penetration audit in Sprint 4.

## Getting Started
Refer to [docs/COLLABORATION_PROTOCOL.md](../docs/COLLABORATION_PROTOCOL.md) for branch naming (`feature/ayush-*`) and PR conventions.

# Security & RLS Test Suite
To run all Row Level Security (RLS) penetration tests against the local database:
python -m pytest tests/test_rls_policies.py -v

## Biometric Edge-Case & Boundary Test Suite
Run all boundary threshold (0.849 vs 0.850), zero-face detection, multi-person routing, and persistence tests:
python -m pytest tests/test_biometric_edgecases.py -v

## Cross-Database Orphan Detection Script
Assert 100% 1-to-1 UUIDv4 parity between PostgreSQL and Neo4j graph tree nodes:
python -m pytest tests/test_crossdb_orphan_detection.py -v
