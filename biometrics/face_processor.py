import os
import cv2
import numpy as np
import requests
try:
    from insightface.app import FaceAnalysis
except ImportError:
    FaceAnalysis = None
from scipy.spatial.distance import cosine
import uuid

# Load from environment or use defaults
MATCH_THRESHOLD = float(os.getenv("MATCH_THRESHOLD", 0.85))

# Mock database of known faces (person_id -> 512D embedding)
# In a real scenario, this would be fetched from Supabase PostgreSQL
# We pre-populate some mock data for testing.
MOCK_DATABASE = {
    # "usr_99999999-1111-2222-3333-444455556666": { "name": "Ayushman", "embedding": np.random.rand(512) },
}

class FaceProcessor:
    _instance = None
    
    def __new__(cls):
        if cls._instance is None:
            cls._instance = super(FaceProcessor, cls).__new__(cls)
            cls._instance._initialize()
        return cls._instance
        
    def _initialize(self):
        if FaceAnalysis is None:
            print("[FaceProcessor] Notice: insightface library is not installed in this environment.")
            self.app = None
            return
        print("Initializing InsightFace model (Buffalo_L)...")
        # buffalo_l is the standard model providing 512D embeddings
        self.app = FaceAnalysis(name='buffalo_l', root='~/.insightface', providers=['CPUExecutionProvider'])
        self.app.prepare(ctx_id=0, det_size=(640, 640))
        print("InsightFace model initialized successfully.")
        
    def download_image(self, url: str) -> np.ndarray:
        """Downloads an image from a URL and converts it to OpenCV format (BGR)."""
        response = requests.get(url)
        response.raise_for_status()
        image_array = np.asarray(bytearray(response.content), dtype="uint8")
        img = cv2.imdecode(image_array, cv2.IMREAD_COLOR)
        if img is None:
            raise ValueError("Failed to decode image.")
        return img
        
    def get_matches(self, embedding: np.ndarray):
        """Compares a 512D embedding against the mock database using cosine similarity."""
        best_match = None
        best_confidence = 0.0
        
        for person_id, data in MOCK_DATABASE.items():
            db_embedding = data["embedding"]
            # scipy cosine distance returns distance, we want similarity (1 - distance)
            similarity = 1.0 - cosine(embedding, db_embedding)
            
            if similarity > best_confidence:
                best_confidence = similarity
                best_match = {
                    "person_id": person_id,
                    "confidence": round(float(similarity), 4),
                    "name": data["name"]
                }
                
        return best_match
        
    def process_image(self, image_url: str):
        """
        Downloads the image, runs multi-face detection, extracts 512D embeddings,
        and matches against known identities.
        """
        img = self.download_image(image_url)
        
        # Detect faces and extract embeddings
        faces = self.app.get(img)
        
        results = []
        
        for face in faces:
            # face.bbox is [x1, y1, x2, y2]
            bbox = [int(coord) for coord in face.bbox]
            embedding = face.normed_embedding # 512D normalized embedding
            
            match = self.get_matches(embedding)
            
            face_id = f"face_{uuid.uuid4().hex[:8]}"
            
            action_required = True
            suggested_persons = []
            
            if match and match["confidence"] >= MATCH_THRESHOLD:
                # Strong match found
                action_required = False
                matched_person = match
            elif match and match["confidence"] >= 0.70: # Arbitrary lower bound for suggestions
                # Weak match found, require action but suggest person
                matched_person = None
                suggested_persons = [match]
            else:
                # Unknown face
                matched_person = None
            
            result = {
                "face_id": face_id,
                "bbox": bbox,
                "match": matched_person,
                "action_required": action_required
            }
            if action_required and suggested_persons:
                result["suggested_persons"] = suggested_persons
                
            results.append(result)
            
        return results

# Singleton instance
face_processor = FaceProcessor()
