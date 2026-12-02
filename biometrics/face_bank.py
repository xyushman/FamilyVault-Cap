"""Persistent face bank: the registry of known family-member face embeddings.

A person is identified by the *same* UUID used in Postgres ``users.id`` and the
Neo4j ``Person.id`` node. This service never mints its own identifier
(``.context/agent-rules.md``). Embeddings are 512D ArcFace vectors.

Each person can hold several samples (different photos / angles). Matching uses
the *best* cosine similarity across that person's samples, which is markedly
more robust than comparing every face against a single template.

State is kept in memory for fast matching and written through to a JSON file so
enrolments survive a restart (``data/face_bank.json`` inside the container).
Every mutation is also appended to ``data/face_bank_audit.jsonl`` so enrolments
and deletions are reviewable after the fact.
"""

import json
import threading
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

from config import DATA_DIR, EMBEDDING_DIMENSION, MAX_SAMPLES_PER_PERSON

FACE_BANK_PATH = DATA_DIR / "face_bank.json"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _vector(value) -> list[float]:
    """Coerce a candidate embedding into a validated 512D float list."""
    if value is None:
        raise ValueError("embedding must not be null")
    try:
        vector = [float(x) for x in value]
    except (TypeError, ValueError) as exc:
        raise ValueError(f"embedding must be numeric: {exc}") from exc
    if len(vector) != EMBEDDING_DIMENSION:
        raise ValueError(
            f"embedding must be {EMBEDDING_DIMENSION}-dimensional, got {len(vector)}"
        )
    return vector


def _samples_of(entry: dict) -> list[list[float]]:
    """Return a person's samples, tolerating the legacy single-embedding shape."""
    samples = entry.get("embeddings")
    if isinstance(samples, list) and samples:
        return samples
    legacy = entry.get("embedding")
    if isinstance(legacy, list) and legacy:
        return [legacy]
    return []


class FaceBank:
    def __init__(self, path: Path | None = None):
        self.path = Path(path) if path is not None else FACE_BANK_PATH
        self.audit_path = self.path.with_name(f"{self.path.stem}_audit.jsonl")
        self._lock = threading.Lock()
        self._persons: dict[str, dict] = {}
        self._load()

    # -- persistence ---------------------------------------------------------
    def _load(self) -> None:
        try:
            if self.path.is_file():
                payload = json.loads(self.path.read_text(encoding="utf-8"))
                persons = payload.get("persons", {})
                if isinstance(persons, dict):
                    self._persons = {
                        pid: self._normalise(entry) for pid, entry in persons.items()
                    }
                    for pid, entry in self._persons.items():
                        if not entry.get("name"):
                            entry["name"] = pid
        except (OSError, ValueError) as exc:  # corrupt file -> start clean
            print(f"[FaceBank] Could not load {self.path}: {exc}")
            self._persons = {}

    @staticmethod
    def _normalise(entry: dict) -> dict:
        """Upgrade a legacy ``{"embedding": [...]}`` entry in place."""
        samples = _samples_of(entry)
        entry["embeddings"] = samples
        entry.setdefault("name", "")
        entry.setdefault("source", "unknown")
        entry.setdefault("enrolled_at", entry.get("updated_at"))
        # Mirror the first sample for older readers; never used for matching.
        if samples:
            entry["embedding"] = samples[0]
        return entry

    def _persist(self) -> None:
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(
                json.dumps({"persons": self._persons}, indent=2),
                encoding="utf-8",
            )
            tmp.replace(self.path)
        except OSError as exc:
            print(f"[FaceBank] Could not persist {self.path}: {exc}")

    def _audit(self, event: dict) -> None:
        """Append one mutation to the append-only enrolment audit log."""
        record = {"timestamp": _now(), **event}
        try:
            self.audit_path.parent.mkdir(parents=True, exist_ok=True)
            with self.audit_path.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(record) + "\n")
        except OSError as exc:
            print(f"[FaceBank] Could not write audit log {self.audit_path}: {exc}")

    # -- mutation ------------------------------------------------------------
    def enroll(
        self,
        person_id: str,
        name: str,
        embedding=None,
        *,
        embeddings=None,
        merge: bool = False,
        source: str = "api",
        max_samples: int | None = None,
    ) -> dict:
        """Enrol one or more 512D samples for ``person_id``.

        ``merge=True`` appends new samples to an existing person (deduplicated,
        capped at ``max_samples``); otherwise the person's samples are replaced.
        """
        person_id = str(person_id).strip()
        if not person_id:
            raise ValueError("person_id is required")

        if embeddings is None:
            embeddings = [embedding]
        if embedding is not None and embeddings and embeddings[0] is not embedding:
            # Allow callers to pass both; combine deterministically.
            embeddings = [embedding, *embeddings]
        if not embeddings or embeddings == [None]:
            raise ValueError("at least one embedding is required")

        vectors: list[list[float]] = []
        for candidate in embeddings:
            vector = _vector(candidate)
            if vector not in vectors:
                vectors.append(vector)

        limit = max(1, int(max_samples or MAX_SAMPLES_PER_PERSON))

        with self._lock:
            existing = self._persons.get(person_id)
            if merge and existing is not None:
                existing = self._normalise(existing)
                combined = [list(v) for v in existing["embeddings"]]
                for vector in vectors:
                    if vector not in combined:
                        combined.append(vector)
                combined = combined[-limit:]
                enrolled_at = existing.get("enrolled_at") or _now()
            else:
                combined = vectors[-limit:]
                enrolled_at = _now()

            entry = {
                "name": name or person_id,
                "embeddings": combined,
                "embedding": combined[0],
                "source": source,
                "enrolled_at": enrolled_at,
                "updated_at": _now(),
            }
            self._persons[person_id] = entry

        self._persist()
        self._audit(
            {
                "action": "enroll",
                "person_id": person_id,
                "name": entry["name"],
                "samples": len(combined),
                "added": len(vectors),
                "embedding_dim": EMBEDDING_DIMENSION,
                "source": source,
                "merge": merge,
            }
        )
        return self._summary(person_id, entry)

    def remove(self, person_id: str, source: str = "api") -> bool:
        with self._lock:
            existed = self._persons.pop(str(person_id), None) is not None
        if existed:
            self._persist()
            self._audit(
                {"action": "remove", "person_id": str(person_id), "source": source}
            )
        return existed

    def clear(self, source: str = "api") -> None:
        with self._lock:
            self._persons = {}
        self._persist()
        self._audit({"action": "clear", "source": source})

    # -- reads ---------------------------------------------------------------
    def size(self) -> int:
        with self._lock:
            return len(self._persons)

    def sample_count(self) -> int:
        with self._lock:
            return sum(len(_samples_of(entry)) for entry in self._persons.values())

    @staticmethod
    def _summary(person_id: str, entry: dict) -> dict:
        samples = _samples_of(entry)
        return {
            "person_id": person_id,
            "name": entry.get("name", person_id),
            "samples": len(samples),
            "embedding_dim": len(samples[0]) if samples else 0,
            "source": entry.get("source"),
            "enrolled_at": entry.get("enrolled_at"),
            "updated_at": entry.get("updated_at"),
        }

    def list_persons(self) -> list[dict]:
        with self._lock:
            return [
                self._summary(pid, entry) for pid, entry in self._persons.items()
            ]

    def get(self, person_id: str) -> dict | None:
        with self._lock:
            entry = self._persons.get(str(person_id))
            return self._summary(person_id, entry) if entry else None

    def read_audit(self, limit: int = 100) -> list[dict]:
        """Return the most recent audit events (oldest first)."""
        try:
            lines = self.audit_path.read_text(encoding="utf-8").splitlines()
        except OSError:
            return []
        events: list[dict] = []
        for line in lines:
            line = line.strip()
            if not line:
                continue
            try:
                events.append(json.loads(line))
            except ValueError:
                continue
        return events[-max(1, int(limit)):]

    def match(self, embedding, threshold: float, floor: float = 0.70) -> dict:
        """Rank every enrolled person against ``embedding`` by cosine similarity.

        Each person's score is the *maximum* similarity across their samples.
        Returns ``{"match": best_or_None, "suggestions": [...]}`` where
        ``match`` is populated only when the best score reaches ``threshold``
        and ``suggestions`` holds every candidate at or above ``floor``.
        """
        query = np.asarray([float(x) for x in embedding], dtype=np.float64)
        query_norm = np.linalg.norm(query)
        if query_norm == 0:
            return {"match": None, "suggestions": []}

        ranked: list[dict] = []
        with self._lock:
            snapshot = list(self._persons.items())

        for person_id, data in snapshot:
            best_similarity = None
            for sample in _samples_of(data):
                candidate = np.asarray(sample, dtype=np.float64)
                if candidate.shape != query.shape:
                    continue
                candidate_norm = np.linalg.norm(candidate)
                if candidate_norm == 0:
                    continue
                similarity = float(
                    np.dot(query, candidate) / (query_norm * candidate_norm)
                )
                if best_similarity is None or similarity > best_similarity:
                    best_similarity = similarity

            if best_similarity is not None and best_similarity >= floor:
                ranked.append(
                    {
                        "person_id": person_id,
                        "name": data.get("name", person_id),
                        "confidence": round(best_similarity, 4),
                        # Keep the unrounded score for ranking and threshold
                        # decisions, then strip it from the public response.
                        "_similarity": best_similarity,
                    }
                )

        ranked.sort(key=lambda item: item["_similarity"], reverse=True)

        best = None
        if ranked and ranked[0]["_similarity"] >= threshold:
            best = {
                key: value
                for key, value in ranked[0].items()
                if key != "_similarity"
            }
        suggestions = [
            {key: value for key, value in item.items() if key != "_similarity"}
            for item in ranked
        ]
        return {"match": best, "suggestions": suggestions}


face_bank = FaceBank()
