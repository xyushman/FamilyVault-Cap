from typing import List, Dict, Any
from face_processor import face_processor
import uuid

class ClusterEngine:
    def __init__(self, max_faces: int = 15):
        self.max_faces = max_faces
        
    def detect_and_cluster(self, r2_url: str) -> List[Dict[str, Any]]:
        """
        Scans group images, isolates up to `max_faces` distinct facial crops, 
        computes bounding boxes, extracts 512D float embeddings, and matches.
        """
        # Download image utilizing the existing download method
        img = face_processor.download_image(r2_url)
        
        # Detect faces (RetinaFace Multi-Bounding)
        faces = face_processor.app.get(img)
        
        # Sort faces by bounding box area (largest first) to prioritize main subjects if > max_faces
        faces_sorted = sorted(
            faces, 
            key=lambda f: (f.bbox[2] - f.bbox[0]) * (f.bbox[3] - f.bbox[1]), 
            reverse=True
        )
        
        top_faces = faces_sorted[:self.max_faces]
        
        results = []
        for face in top_faces:
            # bbox is [x1, y1, x2, y2]
            bbox = [float(coord) for coord in face.bbox]
            
            # ArcFace 512D L2-normalized float embeddings
            embedding = face.normed_embedding.tolist()
            
            # Cosine Distance Matrix matching against registered banks
            match = face_processor.get_matches(face.normed_embedding)
            
            face_id = f"face_{uuid.uuid4().hex[:8]}"
            
            results.append({
                "face_id": face_id,
                "bbox": bbox,
                "embedding": embedding, # 512D L2-normalized float vectors
                "match": match
            })
            
        return results

cluster_engine = ClusterEngine()
