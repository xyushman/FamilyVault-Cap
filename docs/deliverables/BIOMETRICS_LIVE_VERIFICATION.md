# Biometrics Live Verification

**Date:** 2026-12-02  
**Branch:** `feature/end-to-end-wiring`  
**Stack:** Docker Compose — frontend `1111`, backend `18000`, graph `18001`, biometrics `18002`, Postgres `54322`

---

## 1. Result summary

| Check | Result |
|---|---|
| Contract threshold | `0.85`, source `contract`, parity `true` |
| Suggestion floor | `0.70`, source `contract`, parity `true` |
| Embedding dimension | `512` for every enrolled person |
| Face bank | 2 personas, 2 samples (Arthur, Eleanor) |
| Single enrolled portrait | `AUTO_PUBLISHED`, confidence `0.9765` |
| Multi-face group photo | `PENDING_INBOX`, 6 faces |
| Backend triage → raw queue mirror | `live_group1_real_1` moved to biometrics timeline |
| Group-photo response | no raw embeddings; suggestions + quality per face |
| Multi-face enrolment attempt | rejected `422`; face bank unchanged |
| Backend tests | 22 passed |
| Biometrics service tests | 19 passed |
| Root boundary/parity tests | 19 passed |

---

## 2. Automated verification

### Backend

```powershell
docker compose exec -T backend python -m pytest tests/ -q
```

```text
22 passed, 1 warning
```

### Biometrics service

```powershell
docker compose exec -T biometrics sh -lc `
  "cd /app && BIOMETRICS_PRELOAD_MODEL=0 python -m pytest tests/test_service.py -q"
```

```text
19 passed, 1 warning
```

### Root contract, boundary, and edge-case tests

Run against a copied repository inside the biometrics container so the
InsightFace runtime and the shared contract mount are available:

```powershell
docker compose exec -T biometrics sh -lc `
  "cd /tmp/repo && BIOMETRICS_PRELOAD_MODEL=0 python -m pytest `
  tests/test_biometric_edgecases.py `
  tests/test_face_bank_enrolment.py `
  tests/test_contract_parity.py -q"
```

```text
19 passed, 1 warning
```

### Frontend

```powershell
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix frontend run build
```

All three passed. The build regenerates `frontend/lib/biometric-contract.ts`
from `contracts/MATCH_CONSTANTS.json`.

---

## 3. Threshold boundary fix

`FaceBank.match` now compares the raw cosine similarity with the threshold and
floor, then strips the internal `_similarity` field before returning.

Verified cases:

| Raw similarity | Displayed confidence | Routing |
|---:|---:|---|
| `0.84996` | `0.85` (rounded) | suggestion, not a match |
| `0.85000` | `0.85` | match |

This prevents a below-threshold face from being auto-published because its
display value rounded up to `0.85`.

---

## 4. Live service health

```powershell
curl.exe "http://localhost:18002/health"
```

Key fields:

```json
{
  "threshold": {"value": 0.85, "source": "contract", "parity": true},
  "suggestion_floor": {"value": 0.7, "source": "contract", "parity": true},
  "storage": "local",
  "face_bank": {"size": 2}
}
```

---

## 5. Live upload → match → ingest → inbox

### 5.1 Single enrolled portrait (auto-publish)

A labelled crop for Arthur was generated from `frontend/public/group1.jpg`
after confirming the face with an exact 512D embedding match against the live
face bank. Crop coordinates are recorded in
`biometrics/data/fixtures/faces/map.json`; the image itself is git-ignored.

Flow:

1. `POST /api/v1/biometrics/upload-url` with `live-arthur.jpg`.
2. `PUT` the crop to the returned local-upload URL.
3. `POST /api/v1/media/ingest` with the returned public URL and
   `source_media_id = live_arthur_1`.

Result:

```json
{
  "status": "AUTO_PUBLISHED",
  "matched_face_ids": ["00000000-0000-0000-0000-000000000001"],
  "confidence_scores": {
    "00000000-0000-0000-0000-000000000001": 0.9765
  },
  "biometric_result": {
    "faces": [
      {
        "bbox": [21, 22, 105, 144],
        "match": {
          "name": "Arthur Vance",
          "person_id": "00000000-0000-0000-0000-000000000001",
          "confidence": 0.9765
        }
      }
    ]
  }
}
```

### 5.2 Multi-face group photo (manual review)

Uploaded `frontend/public/group1.jpg` and ingested it as
`source_media_id = live_group1_real_1`.

Result:

```json
{
  "status": "PENDING_INBOX",
  "faces_detected": 6,
  "error": "6 faces detected, requires review"
}
```

`GET /api/v1/media/inbox?status=PENDING_INBOX` returned the row with all six
faces and their bounding boxes.

### 5.3 Triage mirror

The pending group-photo row was triaged to `AUTO_PUBLISHED` through the Core
Backend:

```powershell
PATCH /api/v1/media/{id}/triage
{"status": "AUTO_PUBLISHED"}
```

The backend then mirrored the decision to the raw biometrics queue. The item
appeared in `GET /api/v1/biometrics/timeline` with
`media_id = live_group1_real_1`, proving that Postgres remains authoritative
while the raw audit queue stays in sync.

---

## 6. Local fixture state

The following files exist only on the local machine and are git-ignored:

```text
biometrics/data/fixtures/faces/arthur.jpg
biometrics/data/fixtures/faces/eleanor.jpg
```

Their identities and group-photo coordinates are recorded in
`biometrics/data/fixtures/faces/map.json`.

The other eight persona fixtures are still missing:

```text
david.jpg sarah.jpg michael.jpg clara.jpg
robert.jpg lucas.jpg sophia.jpg emma.jpg
```

Therefore the 10-person release gate remains blocked. Do not generate fake
embeddings or assign unconfirmed faces to personas. When the remaining
consented portraits or labelled crops are available:

```powershell
# Confirm all ten fixtures are present without loading the model
docker compose exec -T biometrics python scripts/enroll_face_bank.py --check

# Enrol (each fixture must contain exactly one face)
docker compose exec -T biometrics python scripts/enroll_face_bank.py
```

Expected completion:

```text
Enrolled: 10, skipped: 0, threshold: 0.85
```

Then confirm:

```powershell
curl.exe "http://localhost:18002/health"
curl.exe "http://localhost:18002/api/v1/biometrics/face-bank"
curl.exe "http://localhost:18002/api/v1/biometrics/face-bank/audit"
```

Expected: `face_bank.size = 10`, `face_bank.samples >= 10`,
`threshold.parity = true`, and every person has `embedding_dim = 512`.

---

## 7. Biometric hardening pass

A second pass closed the biometric correctness, privacy, and audit gaps that
remained after the first live proof.

### 7.1 Multi-sample face bank

Each person can now hold several templates (different photos/angles), and
matching uses the **best cosine similarity across that person's samples**
instead of one template. Additional fixtures follow the naming
`<key>-2.jpg`, `<key>-3.jpg`, and so on. Existing single-embedding face-bank
files are upgraded in memory on load, so the live 2-person bank kept working
without a migration.

### 7.2 Enrolment audit trail

Every enrol/remove/clear mutation is appended to
`biometrics/data/face_bank_audit.jsonl` with timestamp, person, sample count,
embedding dimension, and source (`api`, `script`, `seed-script`). The history is
readable at `GET /api/v1/biometrics/face-bank/audit`.

### 7.3 Face-quality gate

Detected faces are scored for minimum pixel size and Laplacian sharpness
(`MIN_FACE_PIXELS = 48`, `MIN_BLUR_SCORE = 15`). Quality is reported per face
and blocks enrolment of clearly unusable crops. It does **not** drop faces
during matching: low-quality faces still route to the review inbox.

### 7.4 Group-photo response no longer leaks embeddings

`POST /api/v1/biometrics/detect-all-faces` now returns only `face_id`, `bbox`,
`match`, `suggested_persons`, and `quality`. Raw 512D embeddings remain inside
the service and are only available on the internal enrolment code path.

### 7.5 Strict enrolment

- Image-URL enrolment rejects multi-face images (`422`) instead of silently
  enrolling the largest face.
- Low-quality faces are rejected (`422`) unless `force=true`.
- `scripts/enroll_face_bank.py` requires exactly one face per fixture and
  supports `--check` to list missing files without loading the model.
- The legacy `seed_face_bank.py` now requires `--confirm-largest-first`.

### 7.6 Live checks after the pass

| Check | Result |
|---|---|
| `/health` | `face_bank.size=2`, `samples=2`, `max_samples_per_person=10` |
| Quality gate in health | `min_face_pixels=48`, `min_blur_score=15.0` |
| Group photo (`group1.jpg`) | 6 faces, top match Arthur `1.0`, per-face `suggested_persons` present |
| Response keys | `face_id, bbox, match, suggested_persons, quality` — no `embedding` |
| Multi-face enrolment via API | `422`; face-bank size unchanged |
| Full upload → ingest | `AUTO_PUBLISHED`, `0.9765`, bbox `21,22,105,144` |
| Backend tests | `22 passed` |
| Biometrics service tests | `19 passed` |
| Root boundary/parity tests | `19 passed` |

### 7.7 Deliberate non-goals

| Item | Decision |
|---|---|
| Liveness / anti-spoofing | Out of scope for the capstone demo; a printed photo can still match |
| Auto-learning from inbox approvals | Not enabled: enrolment must stay explicit and consented |
| Vector index (FAISS/pgvector) | Linear scan is adequate for 10 identities; revisit at scale |
| Video/audio face matching | By design, only `media_type == "image"` is matched |

---

## 8. Remaining blockers

| Blocker | Impact |
|---|---|
| Eight missing portrait/crop fixtures | Full 10-person face bank cannot be completed |
| Supabase project URL, keys, and JWT secret | Real uploader/approver identity cannot be verified |
| `R2_PUBLIC_DOMAIN` | R2 mode now fails clearly without it; local storage is the working demo default |
| Playwright browser E2E | Not yet wired into CI |
| Root integration/DB security tests | Not yet part of the default CI job |
