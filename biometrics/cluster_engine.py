"""Group-photo face clustering.

Scans a group image, isolates up to ``max_faces`` distinct faces (largest
first), extracts each 512D ArcFace embedding and matches it against the face
bank. Used by ``POST /api/v1/biometrics/detect-all-faces`` and by image-based
enrolment.

Raw embeddings are internal by default: they are only attached when a caller
explicitly asks for them (enrolment), never in the public API response.
"""

import uuid
from typing import Any, Dict, List

from config import MAX_FACES, MATCH_THRESHOLD
from face_processor import face_processor


class ClusterEngine:
    def __init__(self, max_faces: int = MAX_FACES):
        self.max_faces = max_faces

    def detect_and_cluster(
        self,
        r2_url: str,
        threshold: float | None = None,
        *,
        include_embeddings: bool = False,
    ) -> List[Dict[str, Any]]:
        app = face_processor.ensure_model()
        img = face_processor.download_image(r2_url)
        faces = app.get(img)

        # Largest bounding box first so the main subjects win when > max_faces.
        faces_sorted = sorted(
            faces,
            key=lambda f: (f.bbox[2] - f.bbox[0]) * (f.bbox[3] - f.bbox[1]),
            reverse=True,
        )
        top_faces = faces_sorted[: self.max_faces]

        threshold = threshold if threshold is not None else MATCH_THRESHOLD
        results: List[Dict[str, Any]] = []
        for face in top_faces:
            bbox = [float(coord) for coord in face.bbox]
            embedding = face.normed_embedding
            ranking = face_processor.match_embedding(embedding, threshold)
            match = ranking["match"]
            suggestions = ranking["suggestions"]
            if match is not None:
                suggestions = [
                    item
                    for item in suggestions
                    if item["person_id"] != match["person_id"]
                ]

            result: Dict[str, Any] = {
                "face_id": f"face_{uuid.uuid4().hex[:8]}",
                "bbox": bbox,
                "match": match,
                "suggested_persons": suggestions,
                "quality": face_processor.assess_quality(img, bbox),
            }
            if include_embeddings:
                # 512D L2-normalised floats. Internal use only (enrolment).
                result["embedding"] = embedding.tolist()
            results.append(result)
        return results


cluster_engine = ClusterEngine()
