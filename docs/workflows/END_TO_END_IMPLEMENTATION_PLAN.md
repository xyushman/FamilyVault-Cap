# FamilyVault — End-to-End Implementation Plan

**Document version:** 1.0.0  
**Status:** Draft for approval — no application code has been changed yet  
**Scope:** Bring the local Docker stack from "demo with mock fallbacks" to a fully wired, test-covered end-to-end system, with a deep focus on the biometrics pipeline.  
**Repositories:** `xyushman/FamilyVault-Cap` (`origin`), local working copy at `D:\Side Work\Project\Capstone\FamilyVault`.

---

## 1. How to Use This Plan

This document is ordered. Each phase is independently shippable, but phases 1–5 are intended to be executed in sequence because later phases depend on the URL/config, database, and biometrics contracts established earlier.

Every step has:

- **Files** — the exact files to change.
- **Change** — what to add, remove, or replace.
- **Verify** — the command or check that proves it works.

The plan deliberately separates **"make it live"** from **"make it real"**:

- **Live** means the frontend talks to the real services instead of falling back to mock data.
- **Real** means the data is authenticated, persisted, and covered by tests.

Do not skip the acceptance checks. They are the guardrail against the most common failure mode in this repo: a green UI that is silently rendering mock data.

---

## 2. Current State Audit (as of this plan)

| Area | What exists | What is actually happening | Gap |
|---|---|---|---|
| Docker stack | `db`, `neo4j`, `backend`, `graph-service`, `biometrics`, `frontend` all run | Services are healthy | Compose uses `version: '3.8'` (harmless warning) |
| Frontend → backend | `NEXT_PUBLIC_API_URL=http://localhost:18000` | Browser calls work; **server-side rendering calls `localhost:18000` inside the frontend container and fails**, then falls back to mock | Need separate internal (Docker DNS) and external (host) URLs |
| Frontend → graph | `NEXT_PUBLIC_GRAPH_API_URL=http://localhost:18001` | Browser calls are **blocked by CORS**; graph-service has no CORS middleware | Add CORS to graph-service |
| Frontend → biometrics | `NEXT_PUBLIC_BIOMETRICS_API_URL=http://localhost:18002` | Browser upload works, but biometrics has no CORS middleware; other flows fail | Add CORS to biometrics |
| Nuclear family data | `frontend/lib/nuclear-family.ts` | Paths are wrong (`/api/v1/household/pets`, `/api/vault/records`, `/api/health/reminders`, `/api/pets/vaccinations`); response shapes are not mapped | Fix paths and add mappers |
| Media inbox | `frontend/lib/media-inbox.ts` | Backend `media_contributions` table is empty; inbox always renders mock items | Seed media rows; map biometric fields; bridge the biometrics result into Postgres |
| Biometrics → Postgres | `biometrics/main.py` routes to JSON queues | A match **never creates a `media_contributions` row** | Add a backend ingest endpoint that calls biometrics and persists the result |
| Face bank | `biometrics/face_bank.py` + `/face-bank/enroll` | Only Arthur and Eleanor are enrolled | Enrol all 10 Vance personas with a repeatable script |
| Match threshold | `contracts/MATCH_CONSTANTS.json` = `0.85`, 512D | Threshold parity is correct (`0.85`, `parity: true`) | Keep the contract as the single source of truth; test the 0.849 / 0.850 boundary |
| Auth | `backend/app/core/security.py` | No Supabase session in Docker, so every browser call uses the DEBUG ADMIN fallback (`...0001`) | Wire Supabase envs, seed auth users, enrich the user context with membership IDs |
| Emergency pass | `backend/app/api/v1/endpoints/health.py` | Frontend and backend both hardcode `https://familyvault.internal/...` | Make the public base URL configurable; build the pass URL from the member ID |
| CI | `.github/workflows/ci.yml` | Frontend lint/typecheck/build and backend unit tests run | Root integration tests, biometrics edge cases, and E2E/perf are not in CI |
| Seed data | `backend/scripts/seed.py` | 10 personas, 2 households, pets, properties, health records, 3 vault documents | No `media_contributions` rows |

### Verified live behaviour

- `GET /api/v1/users/` returns 10 users.
- `GET /api/v1/household/members` returns the Vance household (and pets).
- `GET /api/v1/vault/` returns 3 documents.
- `GET /api/v1/pets/` returns Barnaby.
- `GET /api/graph/persons` returns 10 people.
- `GET /api/graph/tree?person_id=...0001` returns 10 nodes and 9 edges.
- `GET /api/graph/kinship?...` returns a path.
- `GET /health` on biometrics returns `threshold.parity: true`, `storage: local`, `face_bank.size: 2`.
- Biometrics queues currently report `inbox: 0`, `timeline: 1`, `archive: 0`.

---

## 3. Target Architecture

```
Browser (localhost:1111)
  │
  ├── Next.js server components (inside the frontend container)
  │      └── API_INTERNAL_URL / GRAPH_INTERNAL_URL / BIOMETRICS_INTERNAL_URL
  │            → http://backend:8000, http://graph-service:8001, http://biometrics:8002
  │
  └── Browser fetch (client components)
         ├── NEXT_PUBLIC_API_URL      → http://localhost:18000   (CORS allowed)
         ├── NEXT_PUBLIC_GRAPH_API_URL→ http://localhost:18001   (CORS added)
         └── NEXT_PUBLIC_BIOMETRICS_API_URL → http://localhost:18002 (CORS added)

Core Backend (:8000/:18000)
  ├── PostgreSQL (:5432/:54322) — users, families, vault, media_contributions
  ├── Biometrics service (http://biometrics:8002) — upload URL + match
  └── Graph service (http://graph-service:8001) — optional trustee sync

Biometrics (:8002/:18002)
  ├── InsightFace Buffalo_L / ArcFace
  ├── 512D embeddings, cosine similarity
  ├── Face bank JSON (data/face_bank.json)
  └── Media queues JSON (data/media_store.json) — still the source of truth for
      the raw biometrics queue; Postgres is the source of truth for the inbox UI

Graph service (:8001/:18001)
  └── Neo4j (:7687/:7474) — Person / Document / trustee graph
```

### Key architectural decision: where the bridge lives

The bridge from biometrics to Postgres belongs in the **Core Backend**, not the frontend.

**Why:**

- The biometrics API key stays server-side.
- The backend already owns `media_contributions` and the triage workflow.
- The frontend should not have to know the biometrics response schema.
- One backend call can atomically persist the row and return the inbox-ready payload.

**Flow:**

1. Browser asks biometrics for a presigned upload URL (direct, existing behaviour).
2. Browser uploads the file to R2 or the local biometrics upload route.
3. Browser calls `POST /api/v1/media/ingest` on the Core Backend with the storage key and media type.
4. Core Backend calls `POST /api/v1/biometrics/match` with the storage key.
5. Core Backend maps the biometrics result into `media_contributions`, chooses `AUTO_PUBLISHED` or `PENDING_INBOX`, and returns the row.
6. Frontend inbox reads `GET /api/v1/media/inbox` and renders the stored `biometric_result`.

This keeps the existing direct-upload UX and adds a single, testable persistence boundary.

---

## 4. Phase 0 — Repo Baseline and Guardrails

### 4.1 Confirm the working tree and branch

**Files:** none.

**Commands:**

```powershell
cd "D:\Side Work\Project\Capstone\FamilyVault"
git status
git branch --show-current
git log --oneline -5
```

**Expected:** clean tree, on `develop` (or a feature branch cut from it).

### 4.2 Create a feature branch

```powershell
git checkout develop
git pull origin develop
git checkout -b feature/end-to-end-wiring
```

### 4.3 Confirm the Docker CLI is on PATH

```powershell
$env:Path = "C:\Program Files\Docker\Docker\resources\bin;$env:Path"
docker version
docker compose version
```

### 4.4 Start from a clean stack (only when you intend to reset data)

```powershell
docker compose down -v
docker compose up -d --build
docker compose ps
```

**Acceptance:** all six services are `running` / `healthy`.

> **Caution:** `-v` deletes the Postgres, Neo4j, and InsightFace model volumes. The model will re-download on the next biometrics request. Only use this when you are ready to reseed.

---

## 5. Phase 1 — Service URLs, CORS, and Environment

### 5.1 Add a single frontend URL resolver

**File:** `frontend/lib/config.ts` (new)

**Change:**

```ts
// One place to decide whether a URL is for the browser or for Next.js SSR.
// Server components run inside the frontend container, where "localhost"
// means the frontend container itself, not the host machine.

const isServer = typeof window === "undefined";

function pick(
  serverValue: string | undefined,
  publicValue: string | undefined,
  fallback: string,
): string {
  return (isServer ? serverValue ?? publicValue : publicValue) ?? fallback;
}

export const API_URL = pick(
  process.env.API_INTERNAL_URL,
  process.env.NEXT_PUBLIC_API_URL,
  "http://localhost:18000",
);

export const GRAPH_URL = pick(
  process.env.GRAPH_INTERNAL_URL,
  process.env.NEXT_PUBLIC_GRAPH_API_URL,
  "http://localhost:18001",
);

export const BIOMETRICS_URL = pick(
  process.env.BIOMETRICS_INTERNAL_URL,
  process.env.NEXT_PUBLIC_BIOMETRICS_API_URL,
  "http://localhost:18002",
);
```

**Why this works:** `API_INTERNAL_URL` is a non-public env var. Next.js inlines only `NEXT_PUBLIC_*` values into the browser bundle. The `isServer` branch prevents the browser bundle from trying to use an internal URL that is not defined there.

### 5.2 Replace direct `process.env` reads in the data layers

**Files:**

- `frontend/lib/nuclear-family.ts`
- `frontend/lib/media-inbox.ts`
- `frontend/lib/vault.ts`
- `frontend/lib/cultural-kinship.ts`
- `frontend/components/family/media-upload.tsx`

**Change:** import the shared constants and delete the per-file `process.env` reads.

```ts
import { API_URL, GRAPH_URL, BIOMETRICS_URL } from "./config";
```

In `media-upload.tsx`:

```ts
import { BIOMETRICS_URL } from "@/lib/config";
```

**Acceptance:** `grep -R "process.env.NEXT_PUBLIC_" frontend/lib frontend/components` returns only `config.ts` and the Supabase files.

### 5.3 Pass internal URLs to the frontend container

**File:** `docker-compose.yml`

**Change:** add internal URL env vars to the `frontend` service.

```yaml
  frontend:
    build:
      context: ./frontend
    restart: unless-stopped
    ports:
      - "1111:1111"
    environment:
      - NEXT_PUBLIC_API_URL=http://localhost:18000
      - NEXT_PUBLIC_GRAPH_API_URL=http://localhost:18001
      - NEXT_PUBLIC_BIOMETRICS_API_URL=http://localhost:18002
      - API_INTERNAL_URL=http://backend:8000
      - GRAPH_INTERNAL_URL=http://graph-service:8001
      - BIOMETRICS_INTERNAL_URL=http://biometrics:8002
    depends_on:
      - backend
      - graph-service
      - biometrics
```

**Why:** the server-rendered pages (`/dashboard/inbox`, `/dashboard/nuclear-family`) run inside the `frontend` container. `localhost:18000` there points at the frontend container, not the backend. The internal DNS names fix the fallback-to-mock problem.

**Acceptance:**

```powershell
docker compose up -d frontend
docker compose exec -T frontend env | Select-String "API_INTERNAL_URL|GRAPH_INTERNAL_URL|BIOMETRICS_INTERNAL_URL"
```

### 5.4 Add CORS to the Graph Service

**File:** `graph-service/main.py`

**Change:** add the middleware immediately after `app = FastAPI(...)`.

```python
import os
from fastapi.middleware.cors import CORSMiddleware

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip()
        for origin in os.getenv(
            "GRAPH_CORS_ORIGINS",
            "http://localhost:1111,http://127.0.0.1:1111,http://localhost:3000,http://127.0.0.1:3000",
        ).split(",")
        if origin.strip()
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
```

**Compose (optional override):**

```yaml
  graph-service:
    environment:
      - GRAPH_CORS_ORIGINS=http://localhost:1111,http://127.0.0.1:1111
```

**Acceptance:**

```powershell
curl.exe -i -X OPTIONS "http://localhost:18001/api/graph/tree?person_id=00000000-0000-0000-0000-000000000001" `
  -H "Origin: http://localhost:1111" `
  -H "Access-Control-Request-Method: GET"
```

Expected: `200` or `204`, with `access-control-allow-origin: http://localhost:1111`.

### 5.5 Add CORS to the Biometrics Service

**File:** `biometrics/main.py`

**Change:** add the middleware after `app = FastAPI(...)`.

```python
import os
from fastapi.middleware.cors import CORSMiddleware

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip()
        for origin in os.getenv(
            "BIOMETRICS_CORS_ORIGINS",
            "http://localhost:1111,http://127.0.0.1:1111,http://localhost:3000,http://127.0.0.1:3000",
        ).split(",")
        if origin.strip()
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
```

**Compose (optional override):**

```yaml
  biometrics:
    environment:
      - BIOMETRICS_CORS_ORIGINS=http://localhost:1111,http://127.0.0.1:1111
```

**Acceptance:**

```powershell
curl.exe -i -X OPTIONS "http://localhost:18002/api/v1/biometrics/upload-url" `
  -H "Origin: http://localhost:1111" `
  -H "Access-Control-Request-Method: POST"
```

Expected: `200` or `204`, with `access-control-allow-origin: http://localhost:1111`.

### 5.6 Remove the obsolete Compose version key

**File:** `docker-compose.yml`

**Change:** delete the first line `version: '3.8'`.

**Acceptance:**

```powershell
docker compose config --quiet
```

No "version is obsolete" warning.

---

## 6. Phase 2 — Database, Schema, and Seed Media

### 6.1 Decide on the biometric result storage model

The current `media_contributions` table has:

- `matched_face_ids JSONB` — list of `users.id` strings.
- `confidence_scores JSONB` — map of `{ person_id: score }`.

That is enough for a simple inbox, but not enough for the UI’s face boxes, suggestions, thumbnails, or traceability.

**Add these columns:**

| Column | Type | Purpose |
|---|---|---|
| `biometric_result` | `JSONB NOT NULL DEFAULT '{}'` | Full biometrics match payload (`faces`, `suggested_persons`, `error`, `status`) |
| `thumbnail_url` | `TEXT` | Display URL for the inbox card |
| `source_media_id` | `TEXT` | The biometrics `media_id` for traceability |
| `uploader_name` | `VARCHAR(255)` | Denormalised display name so the inbox does not need a second query |

### 6.2 Add the migration

**File:** `contracts/migrations/001_media_biometric_result.sql` (new)

```sql
-- Adds the fields needed to render the full biometrics result in the inbox.
ALTER TABLE media_contributions
  ADD COLUMN IF NOT EXISTS biometric_result JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS thumbnail_url TEXT,
  ADD COLUMN IF NOT EXISTS source_media_id TEXT,
  ADD COLUMN IF NOT EXISTS uploader_name VARCHAR(255);
```

**File:** `contracts/schema.sql`

**Change:** add the same columns to the `CREATE TABLE IF NOT EXISTS media_contributions` block so a fresh database gets them automatically.

```sql
    -- Full biometrics payload for the inbox UI
    biometric_result JSONB DEFAULT '{}'::jsonb NOT NULL,
    thumbnail_url TEXT,
    source_media_id TEXT,
    uploader_name VARCHAR(255),
```

**Apply to the running local database:**

```powershell
Get-Content .\contracts\migrations\001_media_biometric_result.sql |
  docker compose exec -T db psql -U postgres -d postgres
```

**Verify:**

```powershell
docker compose exec -T db psql -U postgres -d postgres -c "\d media_contributions"
```

**Acceptance:** the four new columns are present.

### 6.3 Update the SQLAlchemy model

**File:** `backend/app/models/media.py`

**Change:** add the columns next to the existing biometric fields.

```python
    # Full biometrics payload for the inbox UI
    biometric_result = Column(JSONB, default=dict, nullable=False)
    thumbnail_url = Column(Text, nullable=True)
    source_media_id = Column(Text, nullable=True)
    uploader_name = Column(String(255), nullable=True)
```

### 6.4 Update the Pydantic schemas

**File:** `backend/app/schemas/media.py`

**Change:** add the new fields to the base and response models.

```python
class MediaContributionBase(BaseModel):
    media_title: Optional[str] = None
    media_type: str = "image/jpeg"
    r2_storage_key: str
    matched_face_ids: List[str] = Field(default_factory=list)
    confidence_scores: Dict[str, float] = Field(default_factory=dict)
    biometric_result: Dict[str, Any] = Field(default_factory=dict)
    thumbnail_url: Optional[str] = None
    source_media_id: Optional[str] = None
    uploader_name: Optional[str] = None
```

```python
class MediaContributionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    joint_family_id: UUID
    uploader_id: UUID
    uploader_name: Optional[str] = None
    media_title: Optional[str] = None
    media_type: str
    r2_storage_key: str
    matched_face_ids: List[Any] = Field(default_factory=list)
    confidence_scores: Dict[str, Any] = Field(default_factory=dict)
    biometric_result: Dict[str, Any] = Field(default_factory=dict)
    thumbnail_url: Optional[str] = None
    source_media_id: Optional[str] = None
    status: str
    approved_by: Optional[UUID] = None
    approval_timestamp: Optional[datetime] = None
    rejection_reason: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
```

### 6.5 Seed media contributions

**File:** `backend/scripts/seed.py`

**Change 1:** import `MediaContribution`.

```python
from app.models.media import MediaContribution
```

**Change 2:** delete existing media rows in the cleanup step, before deleting users.

```python
await session.execute(delete(MediaContribution))
```

**Change 3:** after the vault documents, seed 3–4 media rows.

```python
# 8. Seed media contributions (inbox + timeline demo data)
media_rows = [
    MediaContribution(
        id=UUID("44444444-4444-4444-4444-444444444401"),
        joint_family_id=JOINT_FAMILY_ID,
        uploader_id=PERSON_IDS["david"],
        uploader_name="David Vance",
        media_title="Sunday lunch at the haveli",
        media_type="image/jpeg",
        r2_storage_key="http://frontend:1111/group1.jpg",
        thumbnail_url="/group1.jpg",
        source_media_id="seed_group1",
        matched_face_ids=[str(PERSON_IDS["david"]), str(PERSON_IDS["sarah"])],
        confidence_scores={
            str(PERSON_IDS["david"]): 0.92,
            str(PERSON_IDS["sarah"]): 0.81,
        },
        biometric_result={
            "faces": [
                {
                    "face_id": "seed_face_1",
                    "bbox": [100, 50, 220, 170],
                    "match": {
                        "person_id": str(PERSON_IDS["david"]),
                        "name": "David Vance",
                        "confidence": 0.92,
                    },
                    "action_required": False,
                },
                {
                    "face_id": "seed_face_2",
                    "bbox": [300, 80, 410, 190],
                    "match": None,
                    "action_required": True,
                    "suggested_persons": [
                        {
                            "person_id": str(PERSON_IDS["sarah"]),
                            "name": "Sarah Vance",
                            "confidence": 0.81,
                        }
                    ],
                },
            ],
            "error": "one face needs review",
        },
        status="PENDING_INBOX",
    ),
    MediaContribution(
        id=UUID("44444444-4444-4444-4444-444444444402"),
        joint_family_id=JOINT_FAMILY_ID,
        uploader_id=PERSON_IDS["sarah"],
        uploader_name="Sarah Vance",
        media_title="Group photo from the reunion",
        media_type="image/jpeg",
        r2_storage_key="http://frontend:1111/group2.jpg",
        thumbnail_url="/group2.jpg",
        source_media_id="seed_group2",
        matched_face_ids=[str(PERSON_IDS["sarah"])],
        confidence_scores={str(PERSON_IDS["sarah"]): 0.93},
        biometric_result={
            "faces": [
                {
                    "face_id": "seed_face_3",
                    "bbox": [60, 40, 170, 160],
                    "match": {
                        "person_id": str(PERSON_IDS["sarah"]),
                        "name": "Sarah Vance",
                        "confidence": 0.93,
                    },
                    "action_required": False,
                }
            ]
        },
        status="AUTO_PUBLISHED",
        approval_timestamp=datetime.now(timezone.utc),
    ),
    MediaContribution(
        id=UUID("44444444-4444-4444-4444-444444444403"),
        joint_family_id=JOINT_FAMILY_ID,
        uploader_id=PERSON_IDS["robert"],
        uploader_name="Robert Vance",
        media_title="Voice note for the family",
        media_type="audio/mpeg",
        r2_storage_key="http://frontend:1111/group1.jpg",
        thumbnail_url="",
        source_media_id="seed_audio_1",
        matched_face_ids=[],
        confidence_scores={},
        biometric_result={"faces": [], "error": "non-image media always requires review"},
        status="PENDING_INBOX",
    ),
]
session.add_all(media_rows)
```

> **Note:** `r2_storage_key` points at `http://frontend:1111/...` so the biometrics container can fetch the image if you later re-run matching. `thumbnail_url` is relative so the browser resolves it against `http://localhost:1111`.

**Change 4:** update the final success message to mention media.

**Run:**

```powershell
docker compose exec -T backend python scripts/seed.py
```

**Verify:**

```powershell
curl.exe "http://localhost:18000/api/v1/media/inbox"
```

**Acceptance:** the response contains at least 2 `PENDING_INBOX` items and at least 1 `AUTO_PUBLISHED` item when queried with the appropriate status filters.

---

## 7. Phase 3 — Biometrics Deep Dive and Face Bank

This is the most detailed section. Read it before changing any biometrics code.

### 7.1 The pipeline, end to end

```
Upload
  │  POST /api/v1/biometrics/upload-url
  │    → presigned R2 URL, or local-disk URL when R2 is unconfigured
  ▼
Store
  │  PUT <upload_url>
  │    → R2 object, or biometrics/data/uploads/<uuid>.<ext>
  ▼
Detect
  │  InsightFace Buffalo_L (RetinaFace detector + ArcFace recognizer)
  │    → face bboxes
  ▼
Embed
  │  ArcFace normed_embedding
  │    → 512D L2-normalised float vector
  ▼
Match
  │  cosine similarity against every face-bank entry
  │    → ranked candidates
  ▼
Decide
  │  best score >= 0.85        → confident match, auto-publish candidate
  │  0.70 <= best score < 0.85 → suggestion, human review
  │  best score < 0.70         → unknown face, human review
  │  >1 face                   → human review (group photo)
  │  non-image media           → human review
  ▼
Route
  │  timeline  → auto-published
  │  inbox     → pending review
  │  archive   → rejected, never silently discarded
  ▼
Persist
     biometrics/data/media_store.json (raw queue)
     + Core Backend media_contributions (inbox UI source of truth)
```

### 7.2 The exact contracts

**Threshold contract:** `contracts/MATCH_CONSTANTS.json`

```json
{
  "MATCH_THRESHOLD": 0.85,
  "EMBEDDING_DIMENSION": 512,
  "MODEL_FAMILY": "InsightFace-ArcFace",
  "DISTANCE_METRIC": "cosine_similarity",
  "AUTO_PUBLISH_RULE": "similarity >= MATCH_THRESHOLD",
  "INBOX_QUEUE_RULE": "similarity < MATCH_THRESHOLD OR media_type IN ['video', 'audio']"
}
```

**Face object shape** (from `face_processor.process_image`):

```json
{
  "face_id": "face_ab12cd34",
  "bbox": [100, 50, 220, 170],
  "match": {
    "person_id": "00000000-0000-0000-0000-000000000003",
    "name": "David Vance",
    "confidence": 0.92
  },
  "action_required": false,
  "suggested_persons": [
    {
      "person_id": "00000000-0000-0000-0000-000000000004",
      "name": "Sarah Vance",
      "confidence": 0.81
    }
  ]
}
```

**Rules:**

- `match` is populated only when the best score is `>= 0.85`.
- `suggested_persons` is populated only when there is no confident match.
- `action_required` is `true` when there is no confident match.
- `bbox` is `[x1, y1, x2, y2]` in source-image pixels.
- `embedding` is **not** returned by the public match endpoint (it is used internally and by `detect-all-faces`).
- The same `person_id` must be the Postgres `users.id`, the Neo4j `Person.id`, and the face-bank key.

### 7.3 Face bank: current state and target

**Current:** only Arthur (`...0001`) and Eleanor (`...0002`) are enrolled. `GET /api/v1/biometrics/face-bank` returns `count: 2`.

**Target:** all 10 Vance personas enrolled, with a repeatable script and a verification step.

**Person map:** copy from `backend/scripts/seed.py`:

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

### 7.4 Add the face-bank enrolment script

**File:** `biometrics/scripts/enroll_face_bank.py` (new)

**Purpose:** run inside the biometrics container, read portrait fixtures, compute the 512D embedding with the already-loaded InsightFace model, and POST it to the face-bank endpoint. This avoids the image-fetch path and works offline.

```python
"""Enrol the Vance personas into the persistent face bank.

Run inside the biometrics container:
    docker compose exec -T biometrics python scripts/enroll_face_bank.py

Fixtures:
    biometrics/data/fixtures/faces/<key>.jpg   (key = arthur, eleanor, ...)

The script uses the same InsightFace model and embedding shape as the live
service. It posts the raw 512D embedding to /face-bank/enroll, so it does not
depend on the service being able to fetch the fixture over HTTP.
"""

import os
import sys
from pathlib import Path

import cv2
import requests

# Allow `python scripts/enroll_face_bank.py` from /app
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from config import API_KEY, DATA_DIR, MATCH_THRESHOLD  # noqa: E402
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


def main() -> int:
    app = face_processor.ensure_model()
    headers = {"X-API-Key": API_KEY} if API_KEY else {}
    enrolled = 0
    skipped = 0

    for key, (person_id, name) in PEOPLE.items():
        path = FIXTURES / f"{key}.jpg"
        if not path.is_file():
            print(f"[skip] {name}: missing {path}")
            skipped += 1
            continue

        img = cv2.imread(str(path))
        if img is None:
            print(f"[skip] {name}: could not decode {path}")
            skipped += 1
            continue

        faces = app.get(img)
        if not faces:
            print(f"[skip] {name}: no face detected")
            skipped += 1
            continue

        # Largest face wins if the fixture contains more than one person.
        best = max(
            faces,
            key=lambda f: (f.bbox[2] - f.bbox[0]) * (f.bbox[3] - f.bbox[1]),
        )
        embedding = best.normed_embedding.tolist()

        res = requests.post(
            f"{BASE_URL}/api/v1/biometrics/face-bank/enroll",
            json={"person_id": person_id, "name": name, "embedding": embedding},
            headers=headers,
            timeout=30,
        )
        if not res.ok:
            print(f"[fail] {name}: {res.status_code} {res.text}")
            skipped += 1
            continue

        print(f"[ok] {name} -> {person_id}")
        enrolled += 1

    print(f"\nEnrolled: {enrolled}, skipped: {skipped}, threshold: {MATCH_THRESHOLD}")
    return 0 if enrolled else 1


if __name__ == "__main__":
    raise SystemExit(main())
```

**Fixtures:** add `biometrics/data/fixtures/faces/README.md` explaining the expected file names and that the images must be consented family photos. If individual portraits are not available, create crops from `frontend/public/group1.jpg` and `group2.jpg` and record the face-index → person mapping in `biometrics/data/fixtures/faces/map.json`. Do **not** commit real biometric data to a public repository; use the local volume or a git-ignored fixtures directory for the capstone demo.

**Git ignore:** ensure `biometrics/data/fixtures/faces/*.jpg` and `biometrics/data/face_bank.json` are ignored.

**Run:**

```powershell
docker compose exec -T biometrics python scripts/enroll_face_bank.py
```

**Verify:**

```powershell
curl.exe "http://localhost:18002/api/v1/biometrics/face-bank"
curl.exe "http://localhost:18002/health"
```

**Acceptance:**

- `face_bank.size` is `10` (or the number of fixtures you actually supplied).
- Each person appears exactly once in `persons`.
- `health.threshold.parity` is `true`.
- `health.storage` is `local` in dev, `r2` when R2 is configured.

### 7.5 Add a face-bank parity test

**File:** `tests/test_face_bank_enrolment.py` (new)

**Purpose:** prove the script’s contract without loading the model. Use the face-bank class directly with synthetic 512D vectors.

```python
import numpy as np
import pytest

from biometrics.face_bank import FaceBank


def _vec(seed: int) -> list[float]:
    rng = np.random.default_rng(seed)
    v = rng.normal(size=512)
    return (v / np.linalg.norm(v)).tolist()


def test_enrol_and_match_round_trip(tmp_path):
    bank = FaceBank(path=tmp_path / "face_bank.json")
    bank.enroll("00000000-0000-0000-0000-000000000003", "David Vance", _vec(1))
    result = bank.match(_vec(1), threshold=0.85, floor=0.70)
    assert result["match"]["person_id"] == "00000000-0000-0000-0000-000000000003"
    assert result["match"]["confidence"] >= 0.85


def test_below_threshold_is_a_suggestion(tmp_path):
    bank = FaceBank(path=tmp_path / "face_bank.json")
    bank.enroll("00000000-0000-0000-0000-000000000004", "Sarah Vance", _vec(2))
    # A vector close to but below the threshold should not be a confident match.
    result = bank.match(_vec(2), threshold=0.99, floor=0.70)
    assert result["match"] is None
    assert result["suggestions"]


def test_wrong_dimension_is_rejected(tmp_path):
    bank = FaceBank(path=tmp_path / "face_bank.json")
    with pytest.raises(ValueError):
        bank.enroll("x", "Broken", [0.1] * 128)
```

**Run:**

```powershell
python -m pytest tests/test_face_bank_enrolment.py -v
```

### 7.6 Verify the threshold boundary

The testing matrix requires `0.849` vs `0.850`. Add a unit test in `tests/test_biometric_edgecases.py` or the new file:

```python
def test_threshold_boundary(tmp_path):
    bank = FaceBank(path=tmp_path / "face_bank.json")
    bank.enroll("p1", "Person One", _vec(42))
    below = bank.match(_vec(42), threshold=0.8501, floor=0.70)
    at = bank.match(_vec(42), threshold=0.8500, floor=0.70)
    assert below["match"] is None
    assert at["match"] is not None
```

**Acceptance:** both assertions pass, and the test is in CI.

### 7.7 Enrich the biometrics match response for the UI

**File:** `biometrics/main.py`

**Change:** add `thumbnail_url` and `biometric_result` to the response models and route payload.

```python
class MatchResponse(BaseModel):
    media_id: str
    r2_url: str
    thumbnail_url: Optional[str] = None
    status: str
    faces: List[Dict[str, Any]]
    error: Optional[str] = None
```

In `match_faces`, set:

```python
    thumbnail_url = request.r2_url if request.media_type == "image" else None
```

and return it.

**Why:** the inbox card needs a display URL even when the storage key is not directly browser-addressable. For local uploads, `r2_url` is `http://localhost:18002/api/v1/biometrics/media/<file>` and works in the browser. For R2, it is the public object URL.

### 7.8 Keep the raw biometrics queue as a debug view

**File:** `biometrics/main.py` and `biometrics/media_store.py`

**Decision:** keep `/api/v1/biometrics/inbox`, `/timeline`, and `/vault` as raw debug endpoints. Do **not** make the frontend inbox read them. The frontend inbox reads the Postgres `media_contributions` table. This avoids two competing sources of truth in the UI while preserving the biometrics service’s own queue for audits and tests.

**Acceptance:** `GET /api/v1/biometrics/inbox` still returns the JSON queue, and `GET /api/v1/media/inbox` returns the Postgres rows.

---

## 8. Phase 4 — Core Backend: Media Ingest Bridge

### 8.1 Add biometrics service settings

**File:** `backend/app/core/config.py`

**Change:** add:

```python
    # Internal service URLs
    BIOMETRICS_SERVICE_URL: str = "http://biometrics:8002"
    BIOMETRICS_API_KEY: str = ""
    PUBLIC_API_BASE_URL: str = "http://localhost:18000"
```

**File:** `docker-compose.yml` (backend service)

```yaml
  backend:
    environment:
      - DEBUG=True
      - DATABASE_URL=${DATABASE_URL:-postgresql+asyncpg://postgres:postgres@db:5432/postgres}
      - BIOMETRICS_SERVICE_URL=http://biometrics:8002
      - BIOMETRICS_API_KEY=${BIOMETRICS_API_KEY:-}
      - PUBLIC_API_BASE_URL=http://localhost:18000
    depends_on:
      - db
      - biometrics
```

> **Note:** adding `biometrics` to `depends_on` only controls startup order; it does not block the backend if biometrics is down. The ingest endpoint should return a clear `503` in that case.

### 8.2 Add the ingest endpoint

**File:** `backend/app/api/v1/endpoints/media.py`

**Change:** import `httpx` and `settings`, then add the endpoint.

```python
import uuid
import httpx
from app.core.config import settings
```

```python
@router.post("/ingest", response_model=APIResponse[MediaContributionResponse], status_code=status.HTTP_201_CREATED)
async def ingest_media(
    media_in: MediaContributionCreate,
    db: AsyncSession = Depends(get_db),
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> APIResponse[MediaContributionResponse]:
    """Run biometrics on an uploaded object and persist the inbox row.

    The browser uploads directly to R2 or the biometrics local-upload route,
    then calls this endpoint with the resulting storage key / public URL.
    """
    if current_user.role == "VIEWER":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Viewer accounts are not permitted to contribute media assets",
        )

    joint_family_id = (
        media_in.joint_family_id
        or current_user.joint_family_id
        or UUID("11111111-1111-1111-1111-111111111111")
    )
    uploader_id = media_in.uploader_id or current_user.user_id
    source_media_id = media_in.source_media_id or f"media_{uuid.uuid4().hex}"

    biometric_result: dict = {}
    faces: list[dict] = []
    error: str | None = None

    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            headers = (
                {"X-API-Key": settings.BIOMETRICS_API_KEY}
                if settings.BIOMETRICS_API_KEY
                else {}
            )
            response = await client.post(
                f"{settings.BIOMETRICS_SERVICE_URL}/api/v1/biometrics/match",
                json={
                    "media_id": source_media_id,
                    "r2_url": media_in.r2_storage_key,
                    "media_type": media_in.media_type,
                    "uploaded_by": str(uploader_id),
                },
                headers=headers,
            )
        response.raise_for_status()
        match = response.json()
        faces = match.get("faces", [])
        error = match.get("error")
        biometric_result = {
            "faces": faces,
            "error": error,
            "status": match.get("status"),
            "thumbnail_url": match.get("thumbnail_url"),
        }
    except httpx.HTTPError as exc:
        # The media still belongs in the inbox: a human can triage it even if
        # the biometrics service is temporarily unavailable.
        error = f"biometrics unavailable: {exc}"
        biometric_result = {"faces": [], "error": error}

    matched_face_ids: list[str] = []
    confidence_scores: dict[str, float] = {}
    for face in faces:
        best = face.get("match")
        if best:
            matched_face_ids.append(str(best["person_id"]))
            confidence_scores[str(best["person_id"])] = float(best["confidence"])

    # Auto-publish only when the contract's rule is satisfied:
    # exactly one face, a confident match, and an image.
    auto_publish = (
        media_in.media_type == "image"
        and len(faces) == 1
        and len(matched_face_ids) == 1
        and next(iter(confidence_scores.values()), 0.0) >= settings.MATCH_THRESHOLD
    )
    initial_status = "AUTO_PUBLISHED" if auto_publish else "PENDING_INBOX"

    new_media = MediaContribution(
        joint_family_id=joint_family_id,
        uploader_id=uploader_id,
        uploader_name=current_user.full_name,
        media_title=media_in.media_title,
        media_type=media_in.media_type,
        r2_storage_key=media_in.r2_storage_key,
        thumbnail_url=(
            media_in.thumbnail_url
            or biometric_result.get("thumbnail_url")
            or (media_in.r2_storage_key if media_in.media_type == "image" else None)
        ),
        source_media_id=source_media_id,
        matched_face_ids=matched_face_ids,
        confidence_scores=confidence_scores,
        biometric_result=biometric_result,
        status=initial_status,
        approval_timestamp=datetime.now(timezone.utc) if auto_publish else None,
    )

    db.add(new_media)
    await db.flush()
    await db.refresh(new_media)

    return APIResponse(
        success=True,
        message={
            "AUTO_PUBLISHED": "Media auto-published after a confident match",
            "PENDING_INBOX": "Media sent to the review inbox",
        }[initial_status],
        data=MediaContributionResponse.model_validate(new_media),
    )
```

**Important:** the existing `POST /api/v1/media/` endpoint stays for backwards compatibility and for callers that already have a biometrics result. The new `/ingest` endpoint is the recommended path for the frontend.

### 8.3 Add a service-level test

**File:** `backend/tests/test_media_ingest.py` (new)

Use `httpx.MockTransport` or monkeypatch `httpx.AsyncClient.post` to return a synthetic match, then assert:

- A confident single-face image creates `AUTO_PUBLISHED`.
- A two-face image creates `PENDING_INBOX`.
- A non-image creates `PENDING_INBOX`.
- A biometrics timeout still creates `PENDING_INBOX` with an error in `biometric_result`.

**Run:**

```powershell
docker compose exec -T backend python -m pytest tests/test_media_ingest.py -v
```

### 8.4 Update the existing media tests

**File:** `backend/tests/test_sprint4_and_sprint5.py`

**Change:** the `MediaContributionResponse` now requires the new fields with defaults. Existing tests should still pass because the fields have defaults, but verify that no test asserts an exact dictionary shape. If one does, update it to include the new keys.

---

## 9. Phase 5 — Frontend Live Data Wiring

### 9.0 Frontend guardrail

`frontend/AGENTS.md` states that this checkout uses a non-standard Next.js
version and that the relevant guide under `frontend/node_modules/next/dist/docs/`
must be read before writing any frontend code. Because the host `node_modules`
directory is intentionally absent, do this before starting Phase 5:

```powershell
cd frontend
npm install
# Then open the guide that matches the file being changed, for example:
#   node_modules/next/dist/docs/app-router.md
#   node_modules/next/dist/docs/route-handlers.md
#   node_modules/next/dist/docs/environment-variables.md
cd ..
```

The snippets below describe intent, not final API usage. If a snippet conflicts
with the installed Next.js docs, follow the installed docs and keep the
behaviour and acceptance criteria unchanged.

### 9.1 Fix the nuclear-family data layer

**File:** `frontend/lib/nuclear-family.ts`

**Current problems:**

- `getFamilyMembers` calls `/api/v1/household/members?nuclear_family_id=...`, which is not the route. The backend routes are `/api/v1/household/members` (current user) and `/api/v1/household/{nuclear_family_id}/members`.
- The response is `HouseholdMemberResponse[]`, not `FamilyMember[]`.
- `getPets` calls `/api/v1/household/pets`, which does not exist. The backend route is `/api/v1/pets/`.
- `getPersonalRecords` calls `/api/vault/records`, which does not exist. The backend route is `/api/v1/vault/`.
- `getHealthReminders` calls `/api/health/reminders`, which does not exist.
- `getPetVaccinations` calls `/api/pets/vaccinations`, which does not exist.

**Change 1:** import `API_URL` and add response types/mappers.

```ts
import { API_URL } from "./config";

type BackendHouseholdMember = {
  id: string;
  user_id?: string | null;
  name: string;
  role: string;
  relation_to_head?: string | null;
  initials: string;
  accent: string;
  avatar_url?: string | null;
  is_pet?: boolean;
};

type BackendPet = {
  id: string;
  nuclear_family_id: string;
  name: string;
  pet_type: string;
  breed?: string | null;
  vaccination_schedule?: { vaccine: string; administered_on?: string; next_due?: string }[] | null;
};

type BackendDocument = {
  id: string;
  title: string;
  category: string;
  uploader_id: string;
  visibility_tier: string;
  updated_at: string;
};
```

**Change 2:** implement `getFamilyMembers`.

```ts
function mapMember(raw: BackendHouseholdMember): FamilyMember {
  const roleMap: Record<string, MembershipRole> = {
    Head: "ADMIN",
    Spouse: "MEMBER",
    Son: "MEMBER",
    Daughter: "MEMBER",
    Member: "MEMBER",
  };
  return {
    id: raw.user_id ?? raw.id,
    fullName: raw.name,
    avatarUrl: raw.avatar_url ?? undefined,
    role: roleMap[raw.role] ?? "MEMBER",
    relationToHead: (raw.relation_to_head ?? "EXTENDED") as RelationToHead,
    initials: raw.initials,
    accent: (raw.accent as FamilyMember["accent"]) ?? "chart-1",
  };
}

export async function getFamilyMembers(): Promise<FamilyMember[]> {
  try {
    const res = await fetch(`${API_URL}/api/v1/household/members`, {
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`getFamilyMembers fetch failed: ${res.status}`);
    const json = await res.json();
    return ((json.data ?? []) as BackendHouseholdMember[])
      .filter((m) => !m.is_pet)
      .map(mapMember);
  } catch (err) {
    console.warn("[nuclear-family] getFamilyMembers falling back to mock data:", err);
    return mockFamilyMembers;
  }
}
```

**Change 3:** implement `getPets`.

```ts
function mapPet(raw: BackendPet): Pet {
  return {
    id: raw.id,
    nuclearFamilyId: raw.nuclear_family_id,
    name: raw.name,
    petType: (raw.pet_type as Pet["petType"]) ?? "OTHER",
    breed: raw.breed ?? undefined,
    initials: initialsOf(raw.name),
    accent: "chart-2",
  };
}

export async function getPets(): Promise<Pet[]> {
  try {
    const res = await fetch(`${API_URL}/api/v1/pets/`, { cache: "no-store" });
    if (!res.ok) throw new Error(`getPets fetch failed: ${res.status}`);
    const json = await res.json();
    return ((json.data ?? []) as BackendPet[]).map(mapPet);
  } catch (err) {
    console.warn("[nuclear-family] getPets falling back to mock data:", err);
    return mockPets;
  }
}
```

**Change 4:** implement `getPersonalRecords`.

```ts
function mapRecord(raw: BackendDocument): PersonalRecord {
  return {
    id: raw.id,
    title: raw.title,
    category: raw.category === "PROPERTY" ? "property" : "document",
    ownerId: raw.uploader_id,
    visibility: (raw.visibility_tier as Visibility) ?? "NUCLEAR_HOUSEHOLD",
    updatedAt: raw.updated_at?.slice(0, 10) ?? "",
  };
}

export async function getPersonalRecords(): Promise<PersonalRecord[]> {
  try {
    const res = await fetch(`${API_URL}/api/v1/vault/`, { cache: "no-store" });
    if (!res.ok) throw new Error(`getPersonalRecords fetch failed: ${res.status}`);
    const json = await res.json();
    return ((json.data ?? []) as BackendDocument[]).map(mapRecord);
  } catch (err) {
    console.warn("[nuclear-family] getPersonalRecords falling back to mock data:", err);
    return mockPersonalRecords;
  }
}
```

**Change 5:** implement `getPetVaccinations` from the pets response.

```ts
export async function getPetVaccinations(): Promise<PetVaccination[]> {
  try {
    const res = await fetch(`${API_URL}/api/v1/pets/`, { cache: "no-store" });
    if (!res.ok) throw new Error(`getPetVaccinations fetch failed: ${res.status}`);
    const json = await res.json();
    const pets = (json.data ?? []) as BackendPet[];
    return pets.flatMap((pet) =>
      (pet.vaccination_schedule ?? []).map((v, index) => ({
        id: `${pet.id}-${index}`,
        petId: pet.id,
        vaccine: v.vaccine,
        dueDate: v.next_due ?? "",
        status: v.next_due ? statusFor(v.next_due) : "upcoming",
      })),
    );
  } catch (err) {
    console.warn("[nuclear-family] getPetVaccinations falling back to mock data:", err);
    return mockPetVaccinations;
  }
}
```

**Change 6:** `getHealthReminders` — the backend has no reminder table. For this phase, keep the mock fallback but make the failure explicit. Add a comment and a follow-up ticket. Do not pretend the mock is live data.

```ts
export async function getHealthReminders(): Promise<HealthReminder[]> {
  // TODO(schema): health_records has no reminder/due-date column yet.
  // Keep the deterministic mock until the schema grows a reminders table.
  return mockHealthReminders;
}
```

### 9.2 Fix the inbox data layer

**File:** `frontend/lib/media-inbox.ts`

**Change 1:** import `API_URL`, `GRAPH_URL` from `./config`.

**Change 2:** extend `BackendMediaContribution` with the new fields.

```ts
type BackendMediaContribution = {
  id: string;
  media_type?: string | null;
  uploader_id?: string | null;
  uploader_name?: string | null;
  created_at?: string | null;
  confidence_scores?: Record<string, number | string> | null;
  matched_face_ids?: string[] | null;
  biometric_result?: {
    faces?: Array<{
      face_id: string;
      bbox: number[];
      match?: { person_id: string; name: string; confidence: number } | null;
      action_required?: boolean;
      suggested_persons?: Array<{ person_id: string; name: string; confidence: number }>;
    }>;
    error?: string | null;
    thumbnail_url?: string | null;
  } | null;
  thumbnail_url?: string | null;
  status?: string | null;
};
```

**Change 3:** replace `normalizeBackendItem`.

```ts
function normalizeBackendItem(raw: BackendMediaContribution): InboxItem {
  const biometricFaces = raw.biometric_result?.faces ?? [];
  const faces: InboxFace[] = biometricFaces.map((face) => {
    const match = face.match;
    const suggested = (face.suggested_persons ?? []).map((s) => ({
      personId: s.person_id,
      name: s.name,
      confidence: s.confidence,
    }));
    return {
      faceId: face.face_id,
      bbox: (face.bbox?.length === 4 ? face.bbox : [0, 0, 0, 0]) as [
        number,
        number,
        number,
        number,
      ],
      confidence: match?.confidence ?? suggested[0]?.confidence ?? 0,
      name: match?.name ?? suggested[0]?.name ?? "",
      suggested,
    };
  });

  const statusMap: Record<string, InboxStatus> = {
    PENDING_INBOX: "pending",
    AUTO_PUBLISHED: "accepted",
    REJECTED: "rejected",
  };

  return {
    mediaId: raw.id,
    mediaType: String(raw.media_type ?? "image").split("/")[0],
    thumbnailUrl: raw.thumbnail_url ?? raw.biometric_result?.thumbnail_url ?? "",
    uploadedBy: raw.uploader_id ?? "",
    uploadedByName: raw.uploader_name ?? "",
    uploadedAt: raw.created_at ?? "",
    pendingFaces: faces.filter((f) => f.confidence < AUTO_THRESHOLD).length,
    kinship: "",
    status: statusMap[raw.status ?? "PENDING_INBOX"] ?? "pending",
    faces,
  };
}
```

**Change 4:** add auth headers to triage calls.

```ts
async function authHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  try {
    const { createClient } = await import("./supabase/client");
    const supabase = createClient();
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token) {
      headers.Authorization = `Bearer ${data.session.access_token}`;
    }
  } catch {
    // Demo mode without Supabase: the backend DEBUG fallback handles it.
  }
  return headers;
}
```

Use `headers: await authHeaders()` in `triageMedia` and `triageBatch`.

**Change 5:** update `getKinshipLabel` to use the rich endpoint and the new `kinship_label` field.

```ts
const res = await fetch(
  `${GRAPH_URL}/api/graph/kinship/${VIEWER_ID}/${personId}`,
  { cache: "no-store" },
);
const data = await res.json();
return data.kinship_label ?? data.label ?? fallback;
```

### 9.3 Fix the vault data layer

**File:** `frontend/lib/vault.ts`

**Change:** import `API_URL` and replace `BACKEND_URL`.

```ts
import { API_URL } from "./config";
const BACKEND_URL = API_URL;
```

Add `Authorization` headers to `getCapsules` and `sendAction` (the file already has `authHeaders`; reuse it).

### 9.4 Fix the cultural kinship fetch

**File:** `frontend/lib/cultural-kinship.ts`

**Current problem:** it calls `/api/graph/kinship/cultural/{a}/{b}`, which does not exist. It always falls back to the mock.

**Option A (recommended):** implement the endpoint in graph-service.

**File:** `graph-service/main.py`

```python
@app.get("/api/graph/kinship/cultural/{from_id}/{to_id}")
def get_cultural_kinship(from_id: str, to_id: str, max_depth: int = 8):
    """Frontend-shaped cultural kinship response.

    Returns { term, english, generational_depth, gotra, path_node_ids }.
    """
    result = kinship.get_kinship_path_rich(from_id, to_id, max_depth=max_depth)
    if result is None:
        raise HTTPException(status_code=404, detail="No kinship path found")

    label = result.get("kinship_label") or "Ristedaar"
    english_map = {
        "Chacha": "Paternal Uncle",
        "Tauji": "Elder Paternal Uncle",
        "Bua": "Paternal Aunt",
        "Mama": "Maternal Uncle",
        "Masi": "Maternal Aunt",
    }
    from_node = result.get("from_node") or {}
    to_node = result.get("to_node") or {}

    return {
        "term": label,
        "english": english_map.get(label, "Family Kin"),
        "generational_depth": max(0, len(result.get("path_node_ids", [])) - 1),
        "gotra": from_node.get("gotra") or to_node.get("gotra"),
        "path_node_ids": result.get("path_node_ids", []),
    }
```

**Option B (fallback):** update `cultural-kinship.ts` to use `/api/graph/kinship/{a}/{b}` and map `kinship_label` to `term`. This is less faithful to the frontend type but removes the 404.

**Acceptance:**

```powershell
curl.exe "http://localhost:18001/api/graph/kinship/cultural/00000000-0000-0000-0000-000000000008/00000000-0000-0000-0000-000000000007"
```

Returns `term: "Chacha"` (or the correct term) and a non-empty `path_node_ids`.

### 9.5 Update the media upload widget

**File:** `frontend/components/family/media-upload.tsx`

**Change:** after the biometrics match, call the backend ingest endpoint instead of relying on the biometrics queue alone.

Current flow:

1. `POST ${BIOMETRICS_URL}/api/v1/biometrics/upload-url`
2. `PUT <upload_url>`
3. `POST ${BIOMETRICS_URL}/api/v1/biometrics/match`

New flow:

1. `POST ${BIOMETRICS_URL}/api/v1/biometrics/upload-url`
2. `PUT <upload_url>`
3. `POST ${API_URL}/api/v1/media/ingest` with:
   - `media_title`: `file.name`
   - `media_type`: the detected media type
   - `r2_storage_key`: `urlData.public_url`
   - `thumbnail_url`: `urlData.public_url` for images
   - `source_media_id`: `media_${Date.now()}`

**Code sketch:**

```ts
import { API_URL, BIOMETRICS_URL } from "@/lib/config";

// ...after the PUT...
const matchRes = await fetch(`${API_URL}/api/v1/media/ingest`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    media_title: file.name,
    media_type: mediaType,
    r2_storage_key: urlData.public_url,
    thumbnail_url: mediaType === "image" ? urlData.public_url : null,
    source_media_id: `media_${Date.now()}`,
  }),
});

if (!matchRes.ok) {
  const errorData = await matchRes.json().catch(() => ({}));
  throw new Error(errorData.detail || "Failed to persist media");
}

const matchData = await matchRes.json();
setStatus("success");
setMessage(matchData.message || "Media uploaded and routed.");
```

**Why:** this creates the Postgres row and returns the actual `AUTO_PUBLISHED` / `PENDING_INBOX` status. The biometrics queue remains the raw audit trail.

### 9.6 Update the inbox page

**File:** `frontend/app/dashboard/inbox/page.tsx`

**Change:** the page already calls `getInbox()` and `getKinshipLabel`. Once `getInbox` returns real rows and `getKinshipLabel` returns the rich label, the page needs no structural change. Verify that `getKinshipLabel` is called only for real UUIDs; the mock IDs still work through the fallback.

### 9.7 Update the nuclear-family page

**File:** `frontend/app/dashboard/nuclear-family/page.tsx`

**Change:** no structural change. The page calls `getFamilyMembers`, `getPets`, `getPersonalRecords`, `getHealthReminders`, and `getPetVaccinations`. After Phase 9.1, four of the five are live; health reminders remain a documented mock.

**Acceptance:** the page header shows the live member/pet counts and the cards render live records. Check the browser console for `[nuclear-family] ... falling back` warnings; there should be none for members, pets, records, and vaccinations.

### 9.8 Update the family tree page

**File:** `frontend/app/dashboard/family/page.tsx`

**Change:** replace the hardcoded `http://localhost:8001` fallback with `GRAPH_URL` from `@/lib/config`. The browser uses `NEXT_PUBLIC_GRAPH_API_URL` and now passes CORS.

```ts
import { GRAPH_URL } from "@/lib/config";

const graphBaseUrl = GRAPH_URL;
```

**Acceptance:** the tree badge says "Live Neo4j Graph", not "Contract Mock (Fallback)".

---

## 10. Phase 6 — Auth, Session Identity, and Membership Context

### 10.1 The problem

- `frontend/components/auth/LoginForm.tsx` calls Supabase `signInWithPassword`, but the Docker stack has no Supabase envs.
- On failure, it takes the demo fallback and routes to `/dashboard` without a session.
- The backend `get_current_user` sees no token and returns the DEBUG fallback: `...0001`, role `ADMIN`, `joint_family_id=...1111`, `nuclear_family_id=...2222`.
- That fallback is convenient for local demo, but it hides every auth bug and means the app is not actually authenticating.
- Even with a real Supabase JWT, the JWT path returns `AuthenticatedUser` **without** `joint_family_id` or `nuclear_family_id`. Endpoints such as `GET /api/v1/pets/` fail with `400 User does not have an active nuclear household assigned`.

### 10.2 Add Supabase envs

**File:** `.env` (local, not committed)

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://<project>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
SUPABASE_URL=https://<project>.supabase.co
SUPABASE_ANON_KEY=<anon-key>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
SUPABASE_JWT_SECRET=<jwt-secret>
```

**File:** `docker-compose.yml`

Add to `frontend`:

```yaml
      - NEXT_PUBLIC_SUPABASE_URL=${NEXT_PUBLIC_SUPABASE_URL:-}
      - NEXT_PUBLIC_SUPABASE_ANON_KEY=${NEXT_PUBLIC_SUPABASE_ANON_KEY:-}
```

Add to `backend`:

```yaml
      - SUPABASE_URL=${SUPABASE_URL:-}
      - SUPABASE_ANON_KEY=${SUPABASE_ANON_KEY:-}
      - SUPABASE_SERVICE_ROLE_KEY=${SUPABASE_SERVICE_ROLE_KEY:-}
      - SUPABASE_JWT_SECRET=${SUPABASE_JWT_SECRET:-}
```

**Why:** the frontend needs the public URL/key to create a session; the backend needs the JWT secret to verify it and the service role key for admin operations.

### 10.3 Enrich the authenticated user with membership data

**File:** `backend/app/core/security.py`

**Change:** add a new dependency that loads the user’s membership. Keep `get_current_user` as the low-level token verifier.

```python
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from app.core.database import get_db
from app.models.family import FamilyMembership


async def get_current_user_context(
    user: AuthenticatedUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AuthenticatedUser:
    """Return the token identity enriched with the user's family membership.

    Service-role callers and the DEBUG fallback already carry the canonical
    demo family IDs, so skip the lookup for them.
    """
    if user.role == "SERVICE_ROLE" or user.user_id.int == 0:
        return user

    if user.joint_family_id and user.nuclear_family_id:
        return user

    stmt = (
        select(FamilyMembership)
        .where(FamilyMembership.user_id == user.user_id)
        .limit(1)
    )
    res = await db.execute(stmt)
    membership = res.scalars().first()
    if membership is None:
        return user

    return user.model_copy(
        update={
            "joint_family_id": membership.joint_family_id,
            "nuclear_family_id": membership.nuclear_family_id,
            "role": membership.role or user.role,
        }
    )
```

**Change:** update the endpoints that need family IDs to use `get_current_user_context`:

- `backend/app/api/v1/endpoints/pets.py`
- `backend/app/api/v1/endpoints/media.py`
- `backend/app/api/v1/endpoints/vault.py`
- `backend/app/api/v1/endpoints/properties.py`
- `backend/app/api/v1/endpoints/health.py` (where it uses `current_user`)

**Acceptance:** `GET /api/v1/pets/` with a real JWT returns Barnaby, not a 400.

### 10.4 Seed Supabase Auth users with the same UUIDs

**File:** `backend/scripts/seed_auth.py` (new)

**Purpose:** create Supabase Auth users whose `id` matches the deterministic `users.id` values. This is what makes the JWT `sub` line up with `users.id`.

```python
"""Create Supabase Auth users for the Vance personas.

Run with the service role key in the backend environment:
    docker compose exec -T backend python scripts/seed_auth.py

Idempotent: existing emails are skipped.
"""

import os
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

def main():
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
```

**Run:**

```powershell
docker compose exec -T backend python scripts/seed_auth.py
```

**Acceptance:** logging in as `david@familyvault.app` with the demo password returns a session whose `user.id` is `...0003`.

### 10.5 Add a session-aware API client

**File:** `frontend/lib/api-client.ts` (new) — optional but recommended.

```ts
import { API_URL } from "./config";
import { createClient } from "./supabase/client";

export async function apiFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");

  try {
    const supabase = createClient();
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token) {
      headers.set("Authorization", `Bearer ${data.session.access_token}`);
    }
  } catch {
    // Demo mode: no Supabase session. The backend DEBUG fallback handles it.
  }

  return fetch(`${API_URL}${path}`, { ...init, headers, cache: "no-store" });
}
```

Use it in `nuclear-family.ts`, `media-inbox.ts`, and `vault.ts` so every call carries the session token.

### 10.6 Disable the DEBUG fallback in production

**File:** `backend/app/core/config.py` and `docker-compose.yml`

- Keep `DEBUG=True` in local compose.
- In production, set `DEBUG=False` and provide `SUPABASE_JWT_SECRET`.
- The fallback identity should only exist when `ENVIRONMENT == "development"` and `DEBUG` is true. Add a guard:

```python
    if settings.DEBUG and settings.ENVIRONMENT == "development":
        return AuthenticatedUser(...)
```

**Acceptance:** with `DEBUG=False` and no token, `GET /api/v1/users/` returns `401`, not the demo admin.

---

## 11. Phase 7 — Emergency Pass Integration

### 11.1 Make the backend pass URL configurable

**File:** `backend/app/core/config.py`

```python
    PUBLIC_API_BASE_URL: str = "http://localhost:18000"
```

**File:** `backend/app/api/v1/endpoints/health.py`

**Change:** replace the hardcoded `https://familyvault.internal/...` with:

```python
from app.core.config import settings

"signedTokenPassUrl": (
    f"{settings.PUBLIC_API_BASE_URL}/api/v1/health/emergency-pass/{pass_token}"
),
```

### 11.2 Make the frontend overlay use the live pass URL

**File:** `frontend/components/family/EmergencyAlertOverlay.tsx`

**Change:** remove the hardcoded `familyvault.internal` URL and build it from the member ID.

```ts
import { API_URL } from "@/lib/config";

export function buildEmergencyPassUrl(memberId: string): string {
  return `${API_URL}/api/v1/health/emergency-pass/${memberId}`;
}

export const CANONICAL_ELEANOR_ALERT: EmergencyPayload = {
  // ...
  signedTokenPassUrl: buildEmergencyPassUrl(
    "00000000-0000-0000-0000-000000000002",
  ),
  isActive: true,
};
```

**Why:** the backend accepts a UUID token (`target_id = UUID(pass_token)`), so the member ID is a valid pass token. The pass endpoint is public and does not require auth, which is correct for first responders.

### 11.3 Add a visible pass action

**File:** `frontend/components/family/EmergencyAlertOverlay.tsx`

**Change:** replace the placeholder `[QR]` block with a link and a copyable URL.

```tsx
<a
  href={alertData.signedTokenPassUrl}
  target="_blank"
  rel="noreferrer"
  className="rounded-md border border-rose-300 bg-white px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50"
>
  Open 24h Pass
</a>
```

A real QR code is optional. If the capstone demo needs a scannable code, add `qrcode.react` and render `alertData.signedTokenPassUrl`. Do not add a third-party QR image service (it would leak the pass URL).

### 11.4 Fetch the live pass payload

**File:** `frontend/components/family/EmergencyAlertOverlay.tsx`

**Optional but recommended:** when the modal opens, fetch `alertData.signedTokenPassUrl` and replace the static payload with the live response. The backend already returns the full `EmergencyPayload` shape inside `data`.

```ts
useEffect(() => {
  if (!isOpen) return;
  let cancelled = false;
  fetch(alertData.signedTokenPassUrl)
    .then((res) => res.json())
    .then((json) => {
      if (!cancelled && json?.data) {
        // setLivePayload(json.data)
      }
    })
    .catch(() => {});
  return () => {
    cancelled = true;
  };
}, [isOpen, alertData.signedTokenPassUrl]);
```

**Acceptance:**

```powershell
curl.exe "http://localhost:18000/api/v1/health/emergency-pass/00000000-0000-0000-0000-000000000002"
```

Returns `success: true` and a `signedTokenPassUrl` pointing at `http://localhost:18000/...`, not `familyvault.internal`.

---

## 12. Phase 8 — Tests and CI

### 12.1 Add the integration test job

**File:** `.github/workflows/ci.yml`

**Change:** add a new job after `backend`.

```yaml
  integration:
    name: Integration (Postgres + services)
    runs-on: ubuntu-latest
    needs: backend
    services:
      postgres:
        image: postgres:16
        env:
          POSTGRES_USER: postgres
          POSTGRES_PASSWORD: postgres
          POSTGRES_DB: postgres
        ports:
          - 5432:5432
        options: >-
          --health-cmd "pg_isready -U postgres"
          --health-interval 5s
          --health-timeout 5s
          --health-retries 10
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: "3.12"
      - name: Install root test deps
        run: |
          python -m pip install --upgrade pip
          pip install -r backend/requirements.txt
          pip install pytest pytest-asyncio
      - name: Run integration tests
        env:
          DATABASE_URL: postgresql+asyncpg://postgres:postgres@localhost:5432/postgres
        run: python -m pytest tests/ -v
```

> **Note:** the root tests import `biometrics/main.py`, which imports `insightface` and `cv2`. If the runner does not have those, the biometrics tests will fail at import. Either install the biometrics requirements in this job or split the tests into `tests/biometrics` with mocked imports. The existing `tests/conftest.py` already isolates `BIOMETRICS_DATA_DIR`; extend it to set `BIOMETRICS_PRELOAD_MODEL=0` so the model is not loaded at import/startup.

### 12.2 Add a biometrics-only job

```yaml
  biometrics:
    name: Biometrics edge cases
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: "3.12"
      - name: Install biometrics deps
        run: |
          python -m pip install --upgrade pip
          pip install -r biometrics/requirements.txt
          pip install pytest
      - name: Run biometrics tests
        env:
          BIOMETRICS_PRELOAD_MODEL: "0"
          BIOMETRICS_DATA_DIR: ${{ runner.temp }}/biometrics-test
        run: python -m pytest tests/test_biometric_edgecases.py tests/test_face_bank_enrolment.py -v
```

### 12.3 Add a Playwright E2E job (follow-up)

The repo has `frontend/tests/tree-canvas.perf.ts` and a `test:perf` script, but no `test:e2e` script. Add:

```json
"test:e2e": "playwright test"
```

and a `frontend/playwright.config.ts` that starts the frontend against the Docker stack. This is heavier; schedule it as a separate follow-up once phases 1–7 are stable.

### 12.4 Add the contract parity check

**File:** `tests/test_contract_parity.py` (new)

Assert that:

- `contracts/MATCH_CONSTANTS.json` has `MATCH_THRESHOLD = 0.85` and `EMBEDDING_DIMENSION = 512`.
- `backend/app/core/config.py` defaults `MATCH_THRESHOLD` to `0.85`.
- `biometrics/config.py` reads the contract and reports parity.
- `contracts/media-match-response.json` and the biometrics `MatchResponse` model agree on the top-level keys.

This is the guardrail against silent threshold drift.

---

## 13. Phase 9 — Hardening and Release Checklist

### 13.1 Security

- [ ] Set `DEBUG=False` in the production environment.
- [ ] Set `BIOMETRICS_API_KEY` and pass it as `X-API-Key` from the backend ingest call.
- [ ] Set `SUPABASE_JWT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, and the public Supabase envs.
- [ ] Restrict `BACKEND_CORS_ORIGINS`, `GRAPH_CORS_ORIGINS`, and `BIOMETRICS_CORS_ORIGINS` to the real frontend origin in production.
- [ ] Remove `service-role-key-placeholder` from the accepted key set in `backend/app/core/security.py` for production.
- [ ] Ensure `biometrics/data/face_bank.json`, `media_store.json`, uploads, and fixtures are git-ignored.
- [ ] Do not expose the raw biometrics service publicly; keep it behind the backend or a private network if possible.

### 13.2 Reliability

- [ ] Add a health check for every service in `docker-compose.yml`.
- [ ] Add retries/timeouts to the backend → biometrics call (already `httpx` timeout; add a `try/except` that still creates an inbox row).
- [ ] Add a `GET /api/v1/media/inbox?status=PENDING_INBOX` filter so the frontend does not rely on the implicit default.
- [ ] Add pagination to the inbox endpoint if the seed grows.
- [ ] Add structured logging for `media_id`, `media_type`, `status`, `face_count`, and `best_confidence`.

### 13.3 Data quality

- [ ] Seed media rows use the same deterministic UUID style as the personas.
- [ ] `uploader_name` is populated for seeded and ingested rows.
- [ ] `thumbnail_url` is set for images; empty for audio/video.
- [ ] `biometric_result.faces` matches the UI’s expected shape.
- [ ] Triage updates `status`, `approved_by`, and `approval_timestamp`.
- [ ] Rejected media is archived in biometrics and `REJECTED` in Postgres.

### 13.4 Release gate

- [ ] `docker compose up -d --build` succeeds.
- [ ] `docker compose exec -T backend python scripts/seed.py` succeeds.
- [ ] `docker compose exec -T backend python scripts/seed_auth.py` succeeds (if Supabase is configured).
- [ ] `docker compose exec -T biometrics python scripts/enroll_face_bank.py` succeeds.
- [ ] `docker compose exec -T -e GRAPH_SERVICE_URL=http://graph-service:8001 backend python scripts/sync_postgres_to_neo4j.py` succeeds.
- [ ] `pytest backend/tests/ -v` passes.
- [ ] `pytest tests/ -v` passes.
- [ ] `npm run lint`, `npm run typecheck`, `npm run build` pass.
- [ ] The inbox shows real rows, with face boxes and confidence bands.
- [ ] The nuclear-family page shows live members, pets, records, and vaccinations.
- [ ] The family tree shows "Live Neo4j Graph".
- [ ] The emergency pass opens at `http://localhost:18000/api/v1/health/emergency-pass/...`.

---

## 14. Acceptance Criteria by Feature

| Feature | Acceptance |
|---|---|
| Internal/external URLs | Server-rendered inbox and nuclear-family pages show live data, not mock warnings |
| CORS | Browser calls to graph-service and biometrics return `access-control-allow-origin` |
| Biometrics upload | A photo uploads, detects faces, and returns a 512D match result |
| 0.85 threshold | A score `>= 0.85` auto-publishes; `< 0.85` goes to the inbox |
| Face bank | All supplied personas are enrolled and list with `embedding_dim: 512` |
| Media bridge | A successful match creates a `media_contributions` row with `biometric_result` |
| Inbox UI | Shows thumbnail, face boxes, names, suggestions, and confidence bands |
| Triage | Accept → `AUTO_PUBLISHED`; reject → `REJECTED`; both persist |
| Nuclear family | Members, pets, records, and vaccinations come from live endpoints |
| Auth | A real Supabase session returns the correct `users.id` and membership |
| Emergency pass | The overlay and backend use `PUBLIC_API_BASE_URL`, not `familyvault.internal` |
| CI | Integration and biometrics tests run on every push/PR |
| Security | Production has no DEBUG fallback and no placeholder service keys |

---

## 15. Verification Command Sheet

```powershell
# --- Stack ---
$env:Path = "C:\Program Files\Docker\Docker\resources\bin;$env:Path"
docker compose up -d --build
docker compose ps

# --- Seed ---
docker compose exec -T backend python scripts/seed.py
docker compose exec -T backend python scripts/seed_auth.py

# --- Graph sync ---
docker compose exec -T -e GRAPH_SERVICE_URL=http://graph-service:8001 backend python scripts/sync_postgres_to_neo4j.py

# --- Face bank ---
docker compose exec -T biometrics python scripts/enroll_face_bank.py
curl.exe "http://localhost:18002/api/v1/biometrics/face-bank"
curl.exe "http://localhost:18002/health"

# --- Live data ---
curl.exe "http://localhost:18000/api/v1/users/"
curl.exe "http://localhost:18000/api/v1/household/members"
curl.exe "http://localhost:18000/api/v1/pets/"
curl.exe "http://localhost:18000/api/v1/vault/"
curl.exe "http://localhost:18000/api/v1/media/inbox"
curl.exe "http://localhost:18001/api/graph/persons"
curl.exe "http://localhost:18001/api/graph/tree?person_id=00000000-0000-0000-0000-000000000001&max_depth=4"

# --- Biometrics match (local upload) ---
# 1. Ask for an upload URL
curl.exe -X POST "http://localhost:18002/api/v1/biometrics/upload-url" `
  -H "Content-Type: application/json" `
  -d '{"file_name":"group1.jpg","content_type":"image/jpeg"}'
# 2. PUT the file to the returned upload_url
# 3. Run the backend ingest
curl.exe -X POST "http://localhost:18000/api/v1/media/ingest" `
  -H "Content-Type: application/json" `
  -d '{"media_title":"group1.jpg","media_type":"image","r2_storage_key":"<public_url>","source_media_id":"manual_test_1"}'

# --- Emergency pass ---
curl.exe "http://localhost:18000/api/v1/health/emergency-pass/00000000-0000-0000-0000-000000000002"

# --- Tests ---
docker compose exec -T backend python -m pytest tests/ -v
python -m pytest tests/ -v
cd frontend
npm run lint
npm run typecheck
npm run build
```

---

## 16. Risks and Open Questions

1. **No individual portrait fixtures.** The repo has `frontend/public/group1.jpg` and `group2.jpg`, but no per-person portraits. The face-bank script is ready, but the fixtures must be supplied or cropped and labelled. Until then, only Arthur and Eleanor remain enrolled.
2. **Supabase is optional in local Docker.** Without Supabase envs, the demo fallback login works but does not create a real session. The plan supports both modes; production must use real Supabase.
3. **Health reminders have no schema.** `health_records` has no reminder/due-date table. The plan keeps the mock and documents the gap. If reminders are required for the capstone, add a `health_reminders` table and a `GET /api/v1/health/reminders` endpoint.
4. **The graph tree root is hardcoded** to Arthur (`...0001`). For a multi-tenant system, the root should come from the session or the selected clan. This is a follow-up, not a blocker for the Vance demo.
5. **The `sync_postgres_to_neo4j.py` script reads `contracts/graph-tree-response.json` from outside the backend image.** The current workaround is to copy it into `/contracts` or adjust the script. Consider mounting `./contracts` into the backend for the sync script, or moving the file into the backend image.
6. **Biometrics storage is local in dev.** The `media_contributions.r2_storage_key` may point at `http://frontend:1111/...` or a biometrics local URL. In production, this must be an R2 public URL or a signed URL.
7. **The frontend production build inlines `NEXT_PUBLIC_*` at build time.** If you build a production image for a different host, pass the public URLs as build args. The dev Dockerfile runs `next dev`, so runtime envs work there.
8. **CORS `allow_credentials=True` with wildcard origins is invalid.** The plan uses explicit origins, so it is safe. Do not switch to `"*"` while credentials are enabled.

---

## 17. Recommended Commit Sequence

Keep each phase reviewable:

1. `chore: add internal service URLs and CORS`
2. `feat(db): add biometric result columns and seed media`
3. `feat(biometrics): face-bank enrolment script and contract tests`
4. `feat(backend): media ingest bridge`
5. `feat(frontend): wire nuclear-family and inbox to live services`
6. `feat(auth): session context and membership enrichment`
7. `feat(emergency): configurable pass URL`
8. `ci: add integration and biometrics jobs`
9. `docs: update architecture and end-to-end plan`

Each commit should pass its own verification step. Do not bundle the auth changes with the frontend wiring; if something breaks, you want to know which layer caused it.

---

## 18. Appendix — Biometrics Quick Reference

### A. Enrolment checklist

- [ ] Fixture image is a clear, front-facing portrait.
- [ ] Exactly one face is detected (or the largest face is the intended person).
- [ ] `embedding.shape == (512,)`.
- [ ] `person_id` is the Postgres `users.id`.
- [ ] `name` is the display name.
- [ ] `GET /api/v1/biometrics/face-bank` shows the person.
- [ ] A self-match returns confidence `>= 0.85`.

### B. Match checklist

- [ ] `media_type == "image"`.
- [ ] At least one face is detected.
- [ ] Each face has a `bbox` and `face_id`.
- [ ] A confident match has `match.confidence >= 0.85`.
- [ ] A review item has `action_required: true` and `suggested_persons`.
- [ ] The backend row has `matched_face_ids`, `confidence_scores`, and `biometric_result`.
- [ ] The inbox card shows the correct band: `high`, `review`, or `low`.

### C. Routing checklist

- [ ] Single confident face + image → `AUTO_PUBLISHED` / timeline.
- [ ] Multiple faces → `PENDING_INBOX`.
- [ ] No face → `PENDING_INBOX`.
- [ ] Score between `0.70` and `0.85` → `PENDING_INBOX` with suggestions.
- [ ] Score below `0.70` → `PENDING_INBOX` with no suggestions.
- [ ] Audio/video → `PENDING_INBOX`.
- [ ] Rejected → `REJECTED` in Postgres and archived in biometrics.
- [ ] Nothing is silently deleted.

### D. Threshold semantics

```
score >= 0.85  → confident match; eligible for auto-publish
0.70 <= score < 0.85 → suggestion; human review
score < 0.70  → unknown; human review
```

The threshold is defined once in `contracts/MATCH_CONSTANTS.json`. The biometrics service reads it, the backend reads `settings.MATCH_THRESHOLD`, and the frontend uses `AUTO_THRESHOLD = 0.85` for display bands. A contract parity test guards against drift.

---

*End of plan.*
