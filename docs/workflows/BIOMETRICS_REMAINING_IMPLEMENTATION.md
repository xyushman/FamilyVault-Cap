# FamilyVault — Remaining Biometrics Features: End-to-End Implementation Workflow

**Document version:** 1.1.0  
**Date:** 2026-12-02  
**Status:** Implemented — only the fixture-blocked 10-person enrolment remains  
**Target branch:** `feature/end-to-end-wiring`  
**Scope:** Complete the remaining biometrics work: contract-correct matching, full face-bank enrolment, consistent smart routing, audit-queue/inbox correlation, live upload → match → ingest → inbox proof, CI coverage, and local-demo hardening.

---

## 1. Executive summary

The biometrics pipeline is already connected end to end at the service level:

`upload URL → local/R2 upload → InsightFace detect + 512D embedding → face-bank cosine match → route → Core Backend ingest → Postgres media_contributions → frontend inbox/timeline`

The remaining work is not a rewrite. It is a **completion and correctness pass**:

1. Fix the **round-before-compare** bug at the `0.85` threshold.
2. Make `0.85`/`512D`/`0.70` a **single source of truth** across biometrics, backend, and frontend.
3. Enrol the **10 Vance personas** into the persistent face bank using consented fixtures.
4. Make **smart routing rules identical** in the raw biometrics queue, `/api/v1/media/ingest`, and the legacy `POST /api/v1/media/` endpoint.
5. Decide and implement **triage correlation** between the Postgres inbox and the raw biometrics audit queue.
6. Add the missing **status filter**, live E2E checks, and CI coverage.
7. Harden local-demo security without breaking the existing browser flow.

### Implementation status (2026-12-02)

| Item | Status |
|---|---|
| Round-before-compare fix at `0.85` | Done, with `0.84996` regression test |
| Contract single source of truth | Done (`contracts/MATCH_CONSTANTS.json` + generated frontend constants) |
| 10-person face bank | **Blocked:** 2 enrolled, 8 consented fixtures still missing |
| Smart routing parity | Done (`decide_auto_publish`, `/ingest`, legacy `/media/`) |
| Inbox status filter | Done (`?status=`, `400` on invalid) |
| Triage correlation | Done (best-effort mirror via `source_media_id`) |
| Queue/face-bank read hardening | Done |
| CI coverage | Done (contract check, service tests, compose smoke) |
| Multi-sample face bank | Done (best similarity across templates, legacy-compatible) |
| Enrolment audit trail | Done (`face_bank_audit.jsonl` + `GET /face-bank/audit`) |
| Face-quality gate | Done (size + Laplacian sharpness) |
| Raw embeddings removed from group-photo response | Done |
| Strict enrolment (multi-face/low-quality rejection) | Done |

See [`../deliverables/BIOMETRICS_LIVE_VERIFICATION.md`](../deliverables/BIOMETRICS_LIVE_VERIFICATION.md)
for the dated live evidence.

### Non-negotiable contracts

| Contract | Value | Source |
|---|---:|---|
| Match threshold | `0.85` | `contracts/MATCH_CONSTANTS.json` |
| Suggestion floor | `0.70` | `tests/test_biometric_edgecases.py`, Sprint 4 spec |
| Embedding dimension | `512` | `contracts/MATCH_CONSTANTS.json` |
| Model family | `InsightFace-ArcFace` | `contracts/MATCH_CONSTANTS.json` |
| Distance metric | `cosine_similarity` | `contracts/MATCH_CONSTANTS.json` |
| Auto-publish | image, exactly one face, confidence `>= 0.85` | `biometrics/main.py`, `backend/app/api/v1/endpoints/media.py` |
| Inbox | below threshold, no face, multi-face, or any non-image | `biometrics/main.py`, `contracts/MATCH_CONSTANTS.json` |

### Architectural decisions already agreed

- **Postgres is the inbox UI source of truth** (`media_contributions`).
- **Biometrics queues are raw audit/debug stores** (`inbox`, `timeline`, `archive`).
- The **Core Backend owns the bridge** from biometrics results to Postgres.
- Face embeddings and portraits are **never committed**; only fixture documentation/mapping is tracked.
- Local storage is acceptable for the capstone demo; R2 is optional.

---

## 2. Current state vs target

| Area | Current | Target |
|---|---|---|
| Threshold comparison | `face_bank.py` rounds to 4 decimals, then compares rounded value to threshold | Compare raw cosine, round only for display |
| Contract parity | Biometrics reads contract; backend and frontend hardcode `0.85` | All services derive from one contract or CI fails on drift |
| Face bank | 2 persons (Arthur, Eleanor) | 10 persons, all 512D, one UUID each |
| Routing | `/ingest` and `/match` agree; legacy `POST /media/` uses weaker rule | One shared decision function used everywhere |
| Inbox filter | `GET /media/inbox` ignores `status` | Optional validated `?status=` filter |
| Triage sync | Backend and biometrics triage are independent | Best-effort correlation via `source_media_id` |
| Queue/face-bank GETs | Public | API-key protected outside DEBUG |
| CI | Unit tests for 3 root files; no integration/compose smoke | Boundary + contract + ingest + service tests + compose smoke |
| Fixture persistence doc | README says `biometrics_data` volume | Match actual `./biometrics:/app` bind mount |

---

## 3. Preflight

### 3.1 Branch and tree

```powershell
cd "D:\Side Work\Project\Capstone\FamilyVault"
git branch --show-current
git status --short
```

Expected branch: `feature/end-to-end-wiring`. Commit or stash unrelated work before starting.

### 3.2 Docker CLI

```powershell
$env:Path = "C:\Program Files\Docker\Docker\resources\bin;$env:Path"
docker compose version
docker compose config --quiet
```

### 3.3 Stack baseline

```powershell
docker compose up -d --build
docker compose ps
```

Expected services: `db`, `neo4j`, `backend`, `graph-service`, `biometrics`, `frontend`.

Record baseline:

```powershell
curl.exe "http://localhost:18002/health"
curl.exe "http://localhost:18002/api/v1/biometrics/face-bank"
curl.exe "http://localhost:18000/api/v1/media/inbox"
```

Baseline expected: `face_bank.size = 2`, `threshold.parity = true`, `storage = local`.

---

## 4. Phase 1 — Fix the threshold boundary

**Goal:** make `0.84996` stay in the inbox and `0.85000` match, even though both round to `0.8500` in the displayed confidence.

### 4.1 File

`biometrics/face_bank.py`

Current relevant code is in `FaceBank.match`:

```python
similarity = float(np.dot(query, candidate) / (query_norm * candidate_norm))
if similarity >= floor:
    ranked.append({
        ...
        "confidence": round(similarity, 4),
    })

ranked.sort(key=lambda item: item["confidence"], reverse=True)
best = ranked[0] if ranked and ranked[0]["confidence"] >= threshold else None
```

### 4.2 Change

Keep the raw similarity for decisions; keep rounded confidence only for the API response.

Recommended implementation shape:

```python
raw_similarity = float(np.dot(query, candidate) / (query_norm * candidate_norm))
if raw_similarity >= floor:
    ranked.append(
        {
            "person_id": person_id,
            "name": data.get("name", person_id),
            "confidence": round(raw_similarity, 4),
            "_similarity": raw_similarity,
        }
    )

ranked.sort(key=lambda item: item["_similarity"], reverse=True)

best = None
if ranked and ranked[0]["_similarity"] >= threshold:
    best = {k: v for k, v in ranked[0].items() if k != "_similarity"}

suggestions = [
    {k: v for k, v in item.items() if k != "_similarity"}
    for item in ranked
]
return {"match": best, "suggestions": suggestions}
```

**Do not change the public response shape.** `_similarity` must never leave `FaceBank.match`.

### 4.3 Tests to add

In `tests/test_face_bank_enrolment.py`, add:

```python
def test_rounded_0_8499_does_not_become_auto_publish(tmp_path):
    bank = FaceBank(path=tmp_path / "face_bank.json")
    bank.enroll("boundary", "Boundary Person", unit_vector(1.0))

    # round(0.84996, 4) == 0.85, but the raw cosine is below the threshold.
    result = bank.match(unit_vector(0.84996), threshold=0.85, floor=0.70)

    assert result["match"] is None
    assert result["suggestions"]
    assert result["suggestions"][0]["confidence"] == 0.85
```

Keep the existing `0.849`/`0.850` test; it proves the intent, the new test proves the bug is fixed.

### 4.4 Verify

```powershell
$env:Path = "C:\Program Files\Docker\Docker\resources\bin;$env:Path"
docker compose up -d --build biometrics
docker compose cp tests biometrics:/tmp/root-tests
docker compose cp biometrics biometrics:/tmp/repo/biometrics
docker compose cp contracts biometrics:/tmp/repo/contracts
docker compose exec -T biometrics sh -lc "mkdir -p /tmp/repo/backend; cd /tmp/repo && BIOMETRICS_PRELOAD_MODEL=0 python -m pytest tests/test_face_bank_enrolment.py -v"
```

Acceptance: all face-bank tests pass, including the new `0.84996` case.

---

## 5. Phase 2 — Make the contract a single source of truth

**Goal:** changing `contracts/MATCH_CONSTANTS.json` changes every service or fails CI.

### 5.1 Extend the contract

File: `contracts/MATCH_CONSTANTS.json`

Keep existing keys and add explicit rule keys:

```json
{
  "MATCH_THRESHOLD": 0.85,
  "SUGGESTION_FLOOR": 0.70,
  "EMBEDDING_DIMENSION": 512,
  "MODEL_FAMILY": "InsightFace-ArcFace",
  "DISTANCE_METRIC": "cosine_similarity",
  "AUTO_PUBLISH_RULE": "media_type == 'image' AND exactly one face AND similarity >= MATCH_THRESHOLD",
  "INBOX_QUEUE_RULE": "similarity < MATCH_THRESHOLD OR no face OR more than one face OR media_type != 'image'"
}
```

Also update `biometrics/config.py` so `SUGGESTION_FLOOR` resolves from the contract before falling back to its current env/default logic.

### 5.2 Backend derives the threshold

File: `backend/app/core/config.py`

Current: `MATCH_THRESHOLD: float = 0.85`.

Change to load `/contracts/MATCH_CONSTANTS.json` when present:

- Add `MATCH_CONTRACT_PATH: str = "/contracts/MATCH_CONSTANTS.json"`.
- Parse `MATCH_THRESHOLD` with a fallback of `0.85`.
- Keep an explicit `MATCH_THRESHOLD` env var as an override, but log/raise on mismatch in non-debug environments.
- `docker-compose.yml` already mounts `./contracts:/contracts:ro` into the backend, so no new mount is needed.

### 5.3 Frontend imports generated constants

The browser cannot read `/contracts` at runtime and Next.js only inlines `NEXT_PUBLIC_*` values. Generate a tracked TS file from the contract instead.

**New script:** `scripts/sync_biometric_contract.py`

- Read `contracts/MATCH_CONSTANTS.json`.
- Write `frontend/lib/biometric-contract.ts`:

```ts
// GENERATED FILE — do not edit. Run: python scripts/sync_biometric_contract.py
export const MATCH_THRESHOLD = 0.85;
export const SUGGESTION_FLOOR = 0.70;
export const EMBEDDING_DIMENSION = 512;
```

**Update:** `frontend/package.json`

```json
"scripts": {
  "sync:biometric-contract": "python ../scripts/sync_biometric_contract.py",
  "prebuild": "npm run sync:biometric-contract",
  ...
}
```

> If `python` is not on CI workers, use `python3` or make the script a Node script. Pick one and keep it consistent.

**Update:** `frontend/lib/media-inbox.ts`

Replace:

```ts
export const AUTO_THRESHOLD = 0.85;
export const INBOX_FLOOR = 0.7;
```

with:

```ts
import { MATCH_THRESHOLD, SUGGESTION_FLOOR } from "./biometric-contract";

export const AUTO_THRESHOLD = MATCH_THRESHOLD;
export const INBOX_FLOOR = SUGGESTION_FLOOR;
```

Keep all exported names unchanged so components do not need edits.

### 5.4 Contract parity tests

Update `tests/test_contract_parity.py` to assert:

- Contract values are `0.85`, `0.70`, `512`, `InsightFace-ArcFace`, `cosine_similarity`.
- Backend default/derived threshold equals contract.
- Frontend generated constants equal contract.
- Biometrics `threshold_parity()` is `True`.
- `AUTO_PUBLISH_RULE` mentions one face and image.
- `INBOX_QUEUE_RULE` mentions multi-face and non-image.

### 5.5 Verify

```powershell
python scripts/sync_biometric_contract.py
git diff -- frontend/lib/biometric-contract.ts
npm --prefix frontend run typecheck
npm --prefix frontend run lint
```

CI acceptance: regenerate script produces no diff; parity tests pass.

---

## 6. Phase 3 — Enrol all 10 Vance personas

**Goal:** face bank contains exactly 10 distinct 512D embeddings using the canonical UUIDs.

### 6.1 Canonical persona map

| Key | Person ID | Name |
|---|---|---|
| `arthur` | `00000000-0000-0000-0000-000000000001` | Arthur Vance |
| `eleanor` | `00000000-0000-0000-0000-000000000002` | Eleanor Vance |
| `david` | `00000000-0000-0000-0000-000000000003` | David Vance |
| `sarah` | `00000000-0000-0000-0000-000000000004` | Sarah Vance |
| `michael` | `00000000-0000-0000-0000-000000000005` | Michael Vance |
| `clara` | `00000000-0000-0000-0000-000000000006` | Clara Vance |
| `robert` | `00000000-0000-0000-0000-000000000007` | Robert Vance |
| `lucas` | `00000000-0000-0000-0000-000000000008` | Lucas Vance |
| `sophia` | `00000000-0000-0000-0000-000000000009` | Sophia Vance |
| `emma` | `00000000-0000-0000-0000-000000000010` | Emma Vance |

This map is already hard-coded in `biometrics/scripts/enroll_face_bank.py`; do not change the IDs.

### 6.2 Fixture input — choose one path

#### Path A — individual portraits (preferred)

Place consented portraits here:

```text
biometrics/data/fixtures/faces/
  arthur.jpg
  eleanor.jpg
  david.jpg
  sarah.jpg
  michael.jpg
  clara.jpg
  robert.jpg
  lucas.jpg
  sophia.jpg
  emma.jpg
```

Each file must contain one clearly visible face. The enrolment script picks the largest detected face automatically.

#### Path B — crop group photos

If individual portraits are unavailable:

1. Crop `frontend/public/group1.jpg` and `group2.jpg`.
2. Save one crop per persona using the same `<key>.jpg` names.
3. Record the face-index → persona mapping in `biometrics/data/fixtures/faces/map.json`:

```json
{
  "source": "group1.jpg",
  "faces_largest_first": [
    { "index": 0, "key": "arthur", "person_id": "00000000-0000-0000-0000-000000000001", "name": "Arthur Vance" },
    { "index": 1, "key": "eleanor", "person_id": "00000000-0000-0000-0000-000000000002", "name": "Eleanor Vance" }
  ]
}
```

4. If you seed directly from the group photo instead of crops, use the existing helper:

```powershell
docker compose exec -T biometrics python scripts/seed_face_bank.py `
  --image-url http://frontend:1111/group1.jpg `
  --person 00000000-0000-0000-0000-000000000001=Arthur Vance `
  --person 00000000-0000-0000-0000-000000000002=Eleanor Vance
```

`seed_face_bank.py` maps `--person` arguments to detected faces **largest-first**, so the recorded order matters.

### 6.3 Script improvement (small but useful)

`biometrics/scripts/enroll_face_bank.py` currently returns `0` if *any* person was enrolled. Make it strict for the capstone gate:

```python
return 0 if enrolled == len(PEOPLE) else 1
```

This makes CI/demo verification fail loudly when fixtures are missing.

Also fix `biometrics/data/fixtures/faces/README.md`: it says the face bank lives in a `biometrics_data` volume, but `docker-compose.yml` currently uses the bind mount `./biometrics:/app`. Replace that sentence with:

> The resulting `../../face_bank.json` is git-ignored and persists on the host through the `./biometrics:/app` bind mount.

### 6.4 Run enrolment

```powershell
$env:Path = "C:\Program Files\Docker\Docker\resources\bin;$env:Path"
docker compose up -d biometrics
docker compose exec -T biometrics python scripts/enroll_face_bank.py
```

Expected output ends with:

```text
Enrolled: 10, skipped: 0, threshold: 0.85
```

### 6.5 Verify

```powershell
curl.exe "http://localhost:18002/api/v1/biometrics/face-bank"
curl.exe "http://localhost:18002/health"
```

Acceptance:

- `face-bank.count = 10`.
- Every `person_id` from the canonical map appears exactly once.
- Every `embedding_dim = 512`.
- `health.threshold.parity = true`.
- `health.model.available = true`.

### 6.6 Blocker handling

If portraits/crops are not supplied:

- Do **not** fake embeddings.
- Leave `face_bank.size = 2`.
- Mark the release gate as **blocked — fixtures pending**.
- Continue with Phases 1, 2, 4, 5, and 6; they do not require full enrolment.

---

## 7. Phase 4 — Make smart routing consistent

**Goal:** one rule, same result, whether the caller uses biometrics `/match`, backend `/ingest`, or legacy `POST /media/`.

### 7.1 Current inconsistency

- `biometrics/main.py` routes confidently matched single images to `timeline`; everything else to `inbox`.
- `backend/app/api/v1/endpoints/media.py` `/ingest` correctly mirrors that.
- Legacy `POST /media/` only checks `len(scores) == 1` and all scores `>= 0.85`; it ignores image type and multi-face payloads.

### 7.2 Add one backend decision helper

File: `backend/app/api/v1/endpoints/media.py`

Add near the triage helpers:

```python
def decide_auto_publish(
    media_type: str,
    faces: list[dict],
    confidence_scores: dict[str, float],
) -> bool:
    kind = media_kind(media_type)
    scores = list(confidence_scores.values())
    return (
        kind == "image"
        and len(faces) == 1
        and len(confidence_scores) == 1
        and bool(scores)
        and scores[0] >= settings.MATCH_THRESHOLD
    )
```

Then use it in both:

- `ingest_media` (replace the current `auto_publish = ...` block).
- `register_media_contribution` (replace the hardcoded `0.85` block).

### 7.3 Add `?status=` filter to inbox

Current line 55 hardcodes `PENDING_INBOX`.

Change the endpoint signature:

```python
async def get_media_inbox(
    status: str = "PENDING_INBOX",
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user_context),
):
```

Validate with the existing `normalize_triage_status` helper or a small allow-list:

```python
allowed = {"PENDING_INBOX", "AUTO_PUBLISHED", "REJECTED"}
if status not in allowed:
    raise HTTPException(400, f"Invalid status '{status}'. Allowed: {sorted(allowed)}")
stmt = select(MediaContribution).where(MediaContribution.status == status)
```

Keep the default unchanged so existing callers see the same data.

### 7.4 Correlate backend triage with the raw queue

Decision for this capstone: **Postgres remains authoritative**, but a successful backend triage should be mirrored to biometrics when `source_media_id` exists.

In `triage_media` and `batch_triage_media`:

1. Persist the Postgres status first.
2. If `item.source_media_id` is present, best-effort `PATCH` to:
   `http://biometrics:8002/api/v1/biometrics/inbox/{source_media_id}/triage`
3. Use `settings.BIOMETRICS_API_KEY` when set.
4. Log failures; do not roll back the Postgres triage.

This keeps the raw audit queue useful without creating a second source of truth.

### 7.5 Tests

In `backend/tests/test_media_ingest.py` or a new `backend/tests/test_media_routing.py`, add:

- Legacy `POST /media/` with one high score but `media_type = "audio/mpeg"` → `PENDING_INBOX`.
- Legacy `POST /media/` with two high scores → `PENDING_INBOX`.
- Both helpers use `settings.MATCH_THRESHOLD`, not literal `0.85`.
- `GET /api/v1/media/inbox?status=AUTO_PUBLISHED` returns published rows.
- Invalid `?status=NOPE` returns `400`.
- Triage mirrors to biometrics when `source_media_id` exists; failure does not change the Postgres result.

### 7.6 Verify

```powershell
$env:Path = "C:\Program Files\Docker\Docker\resources\bin;$env:Path"
docker compose up -d --build backend
docker compose exec -T backend python -m pytest tests/ -v
curl.exe "http://localhost:18000/api/v1/media/inbox?status=AUTO_PUBLISHED"
```

Acceptance: 20+ backend tests pass (19 current + new ones), no literal `0.85` decision left in `media.py`.

---

## 8. Phase 5 — Live upload → match → ingest → inbox proof

**Goal:** prove the full path with real service calls, not mocks.

### 8.1 Warm up

```powershell
$env:Path = "C:\Program Files\Docker\Docker\resources\bin;$env:Path"
docker compose up -d --build
curl.exe "http://localhost:18002/health"
```

Wait until `model.loaded = true`. If the model had to download, repeat `/health` before ingesting; the backend ingest timeout is 45 seconds.

### 8.2 Configure storage correctly

Local demo (default):

- Leave `R2_*` empty.
- `BIOMETRICS_ALLOW_LOCAL_STORAGE=1`.
- Upload URL resolves to `http://localhost:18002/api/v1/biometrics/media/<file>`.
- Biometrics resolves that URL directly to disk inside the container.

R2 mode:

- Set all `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_ENDPOINT_URL`, and **must** set `R2_PUBLIC_DOMAIN`.
- Without `R2_PUBLIC_DOMAIN`, `public_url` is empty and `/match` will fail to fetch the image.

### 8.3 Manual local flow

```powershell
# 1. Ask biometrics for an upload URL.
$upload = curl.exe -s -X POST "http://localhost:18002/api/v1/biometrics/upload-url" `
  -H "Content-Type: application/json" `
  -d '{"file_name":"demo-portrait.jpg","content_type":"image/jpeg"}'
$upload

# 2. PUT the bytes (use a real enrolled portrait for the auto-publish case).
curl.exe -i -X PUT "<upload_url from step 1>" `
  -H "Content-Type: image/jpeg" `
  --data-binary "@biometrics/data/fixtures/faces/david.jpg"

# 3. Ingest through Core Backend.
curl.exe -i -X POST "http://localhost:18000/api/v1/media/ingest" `
  -H "Content-Type: application/json" `
  -d '{
    "media_title": "demo-portrait.jpg",
    "media_type": "image/jpeg",
    "r2_storage_key": "<public_url from step 1>",
    "source_media_id": "demo_portrait_1"
  }'

# 4. Inspect Postgres-backed inbox/timeline.
curl.exe "http://localhost:18000/api/v1/media/inbox"
curl.exe "http://localhost:18000/api/v1/media/inbox?status=AUTO_PUBLISHED"
```

Expected for one enrolled portrait:

- Ingest `201`.
- `data.status = AUTO_PUBLISHED`.
- `data.matched_face_ids` contains the canonical UUID.
- `data.confidence_scores[person_id] >= 0.85`.
- `data.biometric_result.faces` has one face with `bbox`.
- `data.thumbnail_url` is non-empty.

Expected for a group photo or audio file:

- `data.status = PENDING_INBOX`.
- `GET /api/v1/media/inbox` shows the row.

### 8.4 Frontend proof

1. Open `http://localhost:1111/dashboard/inbox`.
2. Upload `david.jpg` through the existing media widget.
3. Confirm success message: “Media auto-published after a confident match” for the single-portrait case.
4. Upload `group1.jpg`; confirm it appears as pending review.
5. Confirm the inbox card shows name, confidence band, and face bounding boxes from `biometric_result`.

Without Supabase credentials, all uploads are attributed to the DEBUG fallback Arthur `...0001`. That is expected for local demo but must be noted in the release evidence.

### 8.5 Raw queue proof

```powershell
curl.exe "http://localhost:18002/api/v1/biometrics/inbox"
curl.exe "http://localhost:18002/api/v1/biometrics/timeline"
curl.exe "http://localhost:18002/api/v1/biometrics/vault"
```

These remain JSON debug endpoints. Do not point the frontend inbox at them.

---

## 9. Phase 6 — CI and release-gate coverage

### 9.1 Tests to add or update

| File | Change |
|---|---|
| `tests/test_face_bank_enrolment.py` | Add raw `0.84996` boundary test |
| `tests/test_contract_parity.py` | Assert frontend generated constants, backend derived threshold, rule-string contents |
| `backend/tests/test_media_ingest.py` | Add legacy routing consistency + `?status=` filter tests |
| `biometrics/tests/test_service.py` | Add service-level `0.70–0.85` suggestion-band test using mocked `process_image` |
| `scripts/sync_biometric_contract.py` | New generator; verify no diff after regeneration |

### 9.2 CI job updates

File: `.github/workflows/ci.yml`

Current `biometrics` job runs only:

```text
tests/test_biometric_edgecases.py
tests/test_face_bank_enrolment.py
tests/test_contract_parity.py
```

Update it to also run:

```text
biometrics/tests/test_service.py
backend/tests/test_media_ingest.py
```

Add a `contract-sync` step before the frontend build:

```yaml
- name: Verify generated biometric contract
  run: |
    python scripts/sync_biometric_contract.py
    git diff --exit-code -- frontend/lib/biometric-contract.ts
```

Add a compose smoke job (can be a separate workflow file to keep `ci.yml` readable):

```yaml
name: Biometrics Compose Smoke

on:
  pull_request:
    branches: [develop, main]

jobs:
  smoke:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: docker compose config --quiet
      - run: docker compose up -d --build db backend biometrics
      - run: |
          for i in $(seq 1 30); do
            curl -fsS http://localhost:18002/health && break
            sleep 5
          done
          curl -fsS http://localhost:18002/health | grep '"parity":true'
      - run: docker compose down
```

Do **not** require model weights or real portraits in the smoke job; use `BIOMETRICS_PRELOAD_MODEL=0` if needed.

### 9.3 Root integration tests

`tests/test_media_privacy.py`, `tests/test_rls_policies.py`, `tests/test_cross_tenant_pentest.py`, `tests/test_capsule_governance.py`, and `tests/test_crossdb_orphan_detection.py` require a seeded live Postgres and must be run in a dedicated integration job. They should not be added to the unit-test job naively.

### 9.4 Verify locally

```powershell
npm --prefix frontend run lint
npm --prefix frontend run typecheck
npm --prefix frontend run build
$env:Path = "C:\Program Files\Docker\Docker\resources\bin;$env:Path"
docker compose exec -T backend python -m pytest tests/ -v
docker compose exec -T biometrics python -m pytest tests/ -v
```

Acceptance:

- Frontend lint/typecheck/build pass.
- Backend tests pass.
- Biometrics service tests pass.
- Root contract/boundary tests pass.
- Regenerated frontend contract produces no diff.

---

## 10. Phase 7 — Harden public read endpoints (optional for demo, required for shared deployment)

### 10.1 Current exposure

`biometrics/main.py` exposes these without auth:

- `GET /api/v1/biometrics/inbox|timeline|vault`
- `GET /api/v1/biometrics/face-bank`
- `GET /api/v1/biometrics/media/{file_name}`

### 10.2 Change

Use the existing `require_api_key` dependency on the queue/face-bank GETs when `DEBUG=False` or `ENVIRONMENT != "development"`. Keep local demo open only when explicitly in debug mode.

For raw media, either:

- require API key outside debug, **or**
- keep public only for local-upload object URLs that are intentionally presigned-like and short-lived.

Do not break the browser upload flow: the frontend uploads directly to the local-upload URL and reads the returned `public_url` through the ingest bridge, not through an authenticated fetch.

### 10.3 Verify

```powershell
curl.exe -i "http://localhost:18002/api/v1/biometrics/face-bank"
curl.exe -i "http://localhost:18002/api/v1/biometrics/face-bank" -H "X-API-Key: <key>"
```

Acceptance: unauthenticated access is denied outside debug; authenticated access succeeds.

---

## 11. Definition of Done

### Functional

- [ ] `0.84996` is a suggestion, `0.85000` is a match.
- [ ] `contracts/MATCH_CONSTANTS.json` drives all three services or CI fails on drift.
- [ ] Face bank has 10 canonical 512D embeddings, no duplicates.
- [ ] Single confident portrait → `AUTO_PUBLISHED`.
- [ ] 0.70–0.85 face → `PENDING_INBOX` with suggestion.
- [ ] Multi-face photo → `PENDING_INBOX`.
- [ ] Audio/video → `PENDING_INBOX`.
- [ ] `GET /api/v1/media/inbox?status=...` works.
- [ ] Backend triage mirrors to raw biometrics queue when `source_media_id` exists.
- [ ] Frontend inbox renders the full `biometric_result` payload.

### Data and security

- [ ] No portraits or embeddings are committed.
- [ ] `README.md` fixture persistence text matches Compose.
- [ ] Raw queue/face-bank GETs are protected outside debug.
- [ ] R2 mode requires `R2_PUBLIC_DOMAIN`.

### Verification

- [ ] Frontend: lint, typecheck, build.
- [ ] Backend: `pytest tests/ -v`.
- [ ] Biometrics: service + root boundary/parity tests.
- [ ] Compose: config quiet + health preflight.
- [ ] Live manual upload → ingest → inbox check recorded with screenshots/JSON.
- [ ] Supabase/R2 blockers explicitly noted if unresolved.

---

## 12. Blockers and owners

| Blocker | Impact | Owner/input needed | Workaround |
|---|---|---|---|
| 10 portrait fixtures | Cannot prove full face bank | Consented portraits or labelled group crops | Leave bank at 2; mark gate blocked |
| Supabase credentials | Uploader/approver identity is DEBUG Arthur | Project URL, anon/service keys, JWT secret | Local DEBUG fallback only |
| R2 credentials/public domain | R2 mode cannot fetch image for matching | R2 env values + public domain | Local storage mode default |
| InsightFace weights | First request may exceed 45s | Network access / warm service | Preload with `BIOMETRICS_PRELOAD_MODEL=1` and wait for `/health` |

---

## 13. Rollback

Because this is a correctness pass, rollback is per phase:

| Phase | Rollback |
|---|---|
| 1 | Restore previous `FaceBank.match`; revert boundary test |
| 2 | Restore hardcoded constants; delete generated TS file/scripts; revert parity test |
| 3 | Delete fixture images and call `DELETE /api/v1/biometrics/face-bank/{person_id}` for newly enrolled IDs |
| 4 | Restore previous `media.py`; remove `?status=` and triage mirror |
| 5 | No code rollback; reseed with `docker compose exec -T backend python scripts/seed.py` |
| 6 | Revert CI changes |
| 7 | Revert endpoint auth dependency changes |

Do not use `docker compose down -v` unless you intend to wipe Postgres, Neo4j, and the InsightFace model cache.

---

## 14. Suggested implementation order

1. **Phase 1** — threshold bug + boundary test (highest correctness risk).
2. **Phase 2** — contract single source of truth.
3. **Phase 4** — routing consistency and status filter.
4. **Phase 5** — live proof with current 2-person bank.
5. **Phase 6** — CI coverage.
6. **Phase 3** — full 10-person enrolment once fixtures arrive; repeat Phase 5.
7. **Phase 7** — hardening before any shared deployment.

This order lets every code change be verified without waiting on portrait fixtures.
