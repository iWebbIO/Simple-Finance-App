# FlatLedger — Python Backend (FastAPI)

Lightweight Python 3.10+ implementation of the FlatLedger REST API using **FastAPI**, **Uvicorn**, and built-in **SQLite3**. Password hashing uses standard-library `hashlib.scrypt` with per-user salts, and sessions use standard HS256 JWTs with server-side logout revocation.

## Run Locally

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

export JWT_SECRET="replace-with-a-random-32-byte-secret"
export DATABASE_PATH="./flatledger.db"
export CORS_ORIGIN="http://localhost:3000"

uvicorn app:app --host 0.0.0.0 --port 8080 --reload
```

Interactive OpenAPI docs are available automatically at `http://localhost:8080/docs`.
