# FamilyVault

A vault of countless emotions.

FamilyVault is a multi-service capstone platform for preserving a family's
media, documents, relationships, and time-locked capsules. It combines a Next.js
frontend with FastAPI services, a Neo4j family-graph service, and an InsightFace
biometrics pipeline.

## Repository layout

| Path | Purpose |
| --- | --- |
| `frontend/` | Next.js app (App Router, TypeScript, Tailwind) |
| `backend/` | Core FastAPI API (auth, media, vault, nuclear family) |
| `graph-service/` | Family-tree and kinship graph service (Neo4j) |
| `biometrics/` | Face detection, embeddings, and matching |
| `contracts/` | Shared request/response contracts between services |
| `tests/` | Cross-service integration and security tests |
| `docs/` | Architecture, collaboration protocol, sprint workflows, deliverables |
| `scripts/` | Utility and document-generation scripts |

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Collaboration protocol](docs/COLLABORATION_PROTOCOL.md)
- [Documentation index](docs/README.md)
- [Contributing](CONTRIBUTING.md)

## Local development

The full stack runs with Docker Compose:

```bash
cp .env.example .env   # fill in the required values
docker compose up --build
```

Once the stack is up:

| Service | URL |
| --- | --- |
| Frontend | http://localhost:1111 |
| Core API | http://localhost:18000 |
| Graph API | http://localhost:18001 |
| Biometrics API | http://localhost:18002 |

Frontend-only development:

```bash
cd frontend
npm install
npm run dev
```

Frontend quality gates:

```bash
cd frontend
npm run lint
npm run typecheck
npm run build
```
