# Face-bank portrait fixtures (local demo only)

`python scripts/enroll_face_bank.py` reads one portrait per Vance persona from
this directory:

```
arthur.jpg   eleanor.jpg  david.jpg    sarah.jpg    michael.jpg
clara.jpg    robert.jpg   lucas.jpg    sophia.jpg   emma.jpg
```

Requirements:

- One clearly visible face per file (the largest detected face is enrolled).
- Consented family photos or crops from `frontend/public/group1.jpg` /
  `group2.jpg` for the capstone demo.
- Record the face-index → person mapping here (or in `map.json`) if you crop
  group photos so the demo is reproducible.

These files are git-ignored: real face embeddings must never be committed. The
resulting `../../face_bank.json` is also git-ignored and persists on the host
through the `./biometrics:/app` bind mount in `docker-compose.yml`.
