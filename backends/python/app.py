"""
FlatLedger — Python Backend (FastAPI + SQLite)
Implements the canonical FlatLedger REST API with JWT HS256 auth and scrypt password hashing.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Generator, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

APP_VERSION = "1.0.0"
DATABASE_PATH = os.getenv("DATABASE_PATH", "./flatledger.db")
JWT_SECRET = os.getenv("JWT_SECRET", "flatledger-dev-secret-change-in-production")
JWT_EXPIRES_HOURS = int(os.getenv("JWT_EXPIRES_HOURS", "168"))
CORS_ORIGIN = os.getenv("CORS_ORIGIN", "*")

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return f"scrypt$16384$8$1${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        parts = stored_hash.split("$")
        if len(parts) != 6 or parts[0] != "scrypt":
            return False
        n, r, p = int(parts[1]), int(parts[2]), int(parts[3])
        salt = base64.b64decode(parts[4])
        expected = base64.b64decode(parts[5])
        actual = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=n, r=r, p=p, dklen=len(expected))
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_jwt(user: dict[str, str]) -> str:
    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": user["id"],
        "email": user["email"],
        "name": user["name"],
        "jti": str(uuid.uuid4()),
        "iat": now,
        "exp": now + JWT_EXPIRES_HOURS * 3600,
    }
    h_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    p_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    sig = hmac.new(JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{h_b64}.{p_b64}.{_b64url_encode(sig)}"


def decode_jwt(token: str) -> dict[str, Any]:
    parts = token.split(".")
    if len(parts) != 3:
        raise HTTPException(status_code=401, detail="Invalid token format")
    h_b64, p_b64, sig_b64 = parts
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    expected_sig = hmac.new(JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
    try:
        provided_sig = _b64url_decode(sig_b64)
        payload = json.loads(_b64url_decode(p_b64).decode("utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Malformed token") from exc

    if not hmac.compare_digest(expected_sig, provided_sig):
        raise HTTPException(status_code=401, detail="Invalid token signature")
    if int(payload.get("exp", 0)) < int(time.time()):
        raise HTTPException(status_code=401, detail="Token has expired")
    return payload


@contextmanager
def get_db() -> Generator[sqlite3.Connection, None, None]:
    conn = sqlite3.connect(DATABASE_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    db_dir = os.path.dirname(os.path.abspath(DATABASE_PATH))
    if db_dir:
        os.makedirs(db_dir, exist_ok=True)
    with get_db() as conn:
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
              id TEXT PRIMARY KEY,
              email TEXT NOT NULL UNIQUE,
              name TEXT NOT NULL,
              password_hash TEXT NOT NULL,
              created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS ledgers (
              user_id TEXT PRIMARY KEY,
              state_json TEXT NOT NULL,
              updated_at TEXT NOT NULL,
              FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS revoked_tokens (
              jti TEXT PRIMARY KEY,
              expires_at INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
            CREATE INDEX IF NOT EXISTS idx_revoked_tokens_expires ON revoked_tokens(expires_at);
            """
        )


def default_empty_ledger(workspace_name: str = "My Ledger") -> dict[str, Any]:
    return {
        "version": 1,
        "settings": {"workspaceName": workspace_name, "currency": "USD"},
        "accounts": [],
        "transactions": [],
        "recurring": [],
        "updatedAt": utc_now_iso(),
    }


def validate_ledger_state(data: dict[str, Any]) -> None:
    required = ("version", "settings", "accounts", "transactions", "recurring")
    for key in required:
        if key not in data:
            raise HTTPException(status_code=400, detail=f"Missing required ledger field: {key}")
    if not isinstance(data["settings"], dict):
        raise HTTPException(status_code=400, detail="settings must be an object")
    for list_key in ("accounts", "transactions", "recurring"):
        if not isinstance(data[list_key], list):
            raise HTTPException(status_code=400, detail=f"{list_key} must be an array")


def load_or_init_ledger(conn: sqlite3.Connection, user_id: str) -> dict[str, Any]:
    row = conn.execute("SELECT state_json FROM ledgers WHERE user_id = ?", (user_id,)).fetchone()
    if row is None:
        return default_empty_ledger()
    return json.loads(row["state_json"])


def save_ledger(conn: sqlite3.Connection, user_id: str, state: dict[str, Any]) -> str:
    now = utc_now_iso()
    state["updatedAt"] = now
    serialized = json.dumps(state, separators=(",", ":"))
    conn.execute(
        """
        INSERT INTO ledgers (user_id, state_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          state_json = excluded.state_json,
          updated_at = excluded.updated_at
        """,
        (user_id, serialized, now),
    )
    return now


app = FastAPI(title="FlatLedger Python API", version=APP_VERSION)

origins = ["*"] if CORS_ORIGIN.strip() == "*" else [o.strip() for o in CORS_ORIGIN.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.on_event("startup")
def on_startup() -> None:
    init_db()


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"error": str(exc.detail)})


class RegisterRequest(BaseModel):
    email: str
    password: str
    name: str = Field(..., min_length=1, max_length=120)


class LoginRequest(BaseModel):
    email: str
    password: str


class AuthContext(BaseModel):
    user: dict[str, str]
    jti: str
    exp: int


def require_auth(authorization: Optional[str] = Header(default=None)) -> AuthContext:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid Authorization header")
    token = authorization[7:].strip()
    payload = decode_jwt(token)
    jti = str(payload.get("jti", ""))
    user_id = str(payload.get("sub", ""))
    with get_db() as conn:
        revoked = conn.execute("SELECT 1 FROM revoked_tokens WHERE jti = ?", (jti,)).fetchone()
        if revoked:
            raise HTTPException(status_code=401, detail="Token has been revoked")
        row = conn.execute(
            "SELECT id, email, name, created_at FROM users WHERE id = ?", (user_id,)
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=401, detail="User not found")
        user = {
            "id": row["id"],
            "email": row["email"],
            "name": row["name"],
            "createdAt": row["created_at"],
        }
    return AuthContext(user=user, jti=jti, exp=int(payload.get("exp", 0)))


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "backend": "python", "version": APP_VERSION}


@app.post("/api/auth/register", status_code=201)
def register(body: RegisterRequest) -> dict[str, Any]:
    email = body.email.strip().lower()
    name = body.name.strip()
    if not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address")
    if len(body.password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters")
    if not name:
        raise HTTPException(status_code=400, detail="Name is required")

    user_id = f"usr-{uuid.uuid4().hex[:12]}"
    created_at = utc_now_iso()
    pw_hash = hash_password(body.password)

    with get_db() as conn:
        existing = conn.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone()
        if existing:
            raise HTTPException(status_code=409, detail="An account with this email already exists")
        conn.execute(
            "INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
            (user_id, email, name, pw_hash, created_at),
        )

    user = {"id": user_id, "email": email, "name": name, "createdAt": created_at}
    return {"user": user, "token": create_jwt(user)}


@app.post("/api/auth/login")
def login(body: LoginRequest) -> dict[str, Any]:
    email = body.email.strip().lower()
    with get_db() as conn:
        row = conn.execute(
            "SELECT id, email, name, password_hash, created_at FROM users WHERE email = ?",
            (email,),
        ).fetchone()
    if row is None or not verify_password(body.password, row["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    user = {
        "id": row["id"],
        "email": row["email"],
        "name": row["name"],
        "createdAt": row["created_at"],
    }
    return {"user": user, "token": create_jwt(user)}


@app.get("/api/auth/me")
def me(auth: AuthContext = Depends(require_auth)) -> dict[str, Any]:
    return {"user": auth.user}


@app.post("/api/auth/logout")
def logout(auth: AuthContext = Depends(require_auth)) -> dict[str, bool]:
    with get_db() as conn:
        conn.execute("DELETE FROM revoked_tokens WHERE expires_at < ?", (int(time.time()),))
        conn.execute(
            "INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)",
            (auth.jti, auth.exp),
        )
    return {"ok": True}


@app.get("/api/ledger")
def get_ledger(auth: AuthContext = Depends(require_auth)) -> dict[str, Any]:
    with get_db() as conn:
        row = conn.execute(
            "SELECT state_json FROM ledgers WHERE user_id = ?", (auth.user["id"],)
        ).fetchone()
    if row is None:
        return {"ledger": None}
    return {"ledger": json.loads(row["state_json"])}


@app.put("/api/ledger")
async def put_ledger(request: Request, auth: AuthContext = Depends(require_auth)) -> dict[str, Any]:
    try:
        data = await request.json()
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid JSON payload") from exc
    if not isinstance(data, dict):
        raise HTTPException(status_code=400, detail="Ledger payload must be a JSON object")
    validate_ledger_state(data)

    with get_db() as conn:
        updated_at = save_ledger(conn, auth.user["id"], data)
    return {"ok": True, "updatedAt": updated_at}


@app.get("/api/accounts")
def list_accounts(auth: AuthContext = Depends(require_auth)) -> dict[str, Any]:
    with get_db() as conn:
        state = load_or_init_ledger(conn, auth.user["id"])
    return {"accounts": state.get("accounts", [])}


@app.post("/api/accounts", status_code=201)
async def create_account(request: Request, auth: AuthContext = Depends(require_auth)) -> dict[str, Any]:
    payload = await request.json()
    name = str(payload.get("name", "")).strip()
    if not name:
        raise HTTPException(status_code=400, detail="Account name is required")
    account = {
        "id": str(payload.get("id") or f"acc-{uuid.uuid4().hex[:8]}"),
        "name": name,
        "note": str(payload.get("note", "")).strip(),
        "openingBalance": float(payload.get("openingBalance", 0)),
        "createdAt": str(payload.get("createdAt") or utc_now_iso()),
    }
    with get_db() as conn:
        state = load_or_init_ledger(conn, auth.user["id"])
        accounts = [a for a in state["accounts"] if a.get("id") != account["id"]]
        accounts.append(account)
        state["accounts"] = accounts
        save_ledger(conn, auth.user["id"], state)
    return {"account": account}


@app.delete("/api/accounts/{account_id}")
def delete_account(account_id: str, auth: AuthContext = Depends(require_auth)) -> dict[str, bool]:
    with get_db() as conn:
        state = load_or_init_ledger(conn, auth.user["id"])
        before = len(state["accounts"])
        state["accounts"] = [a for a in state["accounts"] if a.get("id") != account_id]
        if len(state["accounts"]) == before:
            raise HTTPException(status_code=404, detail="Account not found")
        save_ledger(conn, auth.user["id"], state)
    return {"ok": True}


@app.get("/api/transactions")
def list_transactions(
    tx_type: Optional[str] = Query(default=None, alias="type"),
    account_id: Optional[str] = Query(default=None, alias="accountId"),
    auth: AuthContext = Depends(require_auth),
) -> dict[str, Any]:
    with get_db() as conn:
        state = load_or_init_ledger(conn, auth.user["id"])
    txs = state.get("transactions", [])
    if tx_type:
        txs = [t for t in txs if t.get("type") == tx_type]
    if account_id:
        txs = [t for t in txs if t.get("accountId") == account_id or t.get("toAccountId") == account_id]
    return {"transactions": txs}


@app.post("/api/transactions", status_code=201)
async def create_transaction(request: Request, auth: AuthContext = Depends(require_auth)) -> dict[str, Any]:
    payload = await request.json()
    tx_type = str(payload.get("type", ""))
    if tx_type not in ("in", "out", "transfer"):
        raise HTTPException(status_code=400, detail="type must be 'in', 'out', or 'transfer'")
    amount = float(payload.get("amount", 0))
    if amount <= 0:
        raise HTTPException(status_code=400, detail="amount must be greater than 0")
    description = str(payload.get("description", "")).strip()
    if not description:
        raise HTTPException(status_code=400, detail="description is required")

    tx: dict[str, Any] = {
        "id": str(payload.get("id") or f"tx-{uuid.uuid4().hex[:8]}"),
        "date": str(payload.get("date") or datetime.now(timezone.utc).strftime("%Y-%m-%d")),
        "type": tx_type,
        "amount": round(amount, 2),
        "description": description,
        "category": str(payload.get("category") or ("Transfer" if tx_type == "transfer" else "General")),
        "accountId": str(payload.get("accountId", "")),
        "note": str(payload.get("note", "")),
        "createdAt": str(payload.get("createdAt") or utc_now_iso()),
    }
    if payload.get("toAccountId"):
        tx["toAccountId"] = str(payload["toAccountId"])

    with get_db() as conn:
        state = load_or_init_ledger(conn, auth.user["id"])
        state["transactions"].insert(0, tx)
        save_ledger(conn, auth.user["id"], state)
    return {"transaction": tx}


@app.put("/api/transactions/{tx_id}")
async def update_transaction(
    tx_id: str, request: Request, auth: AuthContext = Depends(require_auth)
) -> dict[str, Any]:
    payload = await request.json()
    with get_db() as conn:
        state = load_or_init_ledger(conn, auth.user["id"])
        updated = None
        for idx, existing in enumerate(state["transactions"]):
            if existing.get("id") == tx_id:
                merged = {**existing, **payload, "id": tx_id}
                state["transactions"][idx] = merged
                updated = merged
                break
        if updated is None:
            raise HTTPException(status_code=404, detail="Transaction not found")
        save_ledger(conn, auth.user["id"], state)
    return {"transaction": updated}


@app.delete("/api/transactions/{tx_id}")
def delete_transaction(tx_id: str, auth: AuthContext = Depends(require_auth)) -> dict[str, bool]:
    with get_db() as conn:
        state = load_or_init_ledger(conn, auth.user["id"])
        before = len(state["transactions"])
        state["transactions"] = [t for t in state["transactions"] if t.get("id") != tx_id]
        if len(state["transactions"]) == before:
            raise HTTPException(status_code=404, detail="Transaction not found")
        save_ledger(conn, auth.user["id"], state)
    return {"ok": True}


@app.get("/api/recurring")
def list_recurring(auth: AuthContext = Depends(require_auth)) -> dict[str, Any]:
    with get_db() as conn:
        state = load_or_init_ledger(conn, auth.user["id"])
    return {"recurring": state.get("recurring", [])}


@app.post("/api/recurring", status_code=201)
async def create_recurring(request: Request, auth: AuthContext = Depends(require_auth)) -> dict[str, Any]:
    payload = await request.json()
    rec_type = str(payload.get("type", ""))
    if rec_type not in ("in", "out"):
        raise HTTPException(status_code=400, detail="type must be 'in' or 'out'")
    item: dict[str, Any] = {
        "id": str(payload.get("id") or f"rec-{uuid.uuid4().hex[:8]}"),
        "type": rec_type,
        "amount": round(float(payload.get("amount", 0)), 2),
        "description": str(payload.get("description", "")).strip(),
        "category": str(payload.get("category", "General")),
        "accountId": str(payload.get("accountId", "")),
        "dayOfMonth": max(1, min(28, int(payload.get("dayOfMonth", 1)))),
    }
    if payload.get("lastLoggedMonth"):
        item["lastLoggedMonth"] = str(payload["lastLoggedMonth"])
    with get_db() as conn:
        state = load_or_init_ledger(conn, auth.user["id"])
        state["recurring"].append(item)
        save_ledger(conn, auth.user["id"], state)
    return {"item": item}


@app.delete("/api/recurring/{item_id}")
def delete_recurring(item_id: str, auth: AuthContext = Depends(require_auth)) -> dict[str, bool]:
    with get_db() as conn:
        state = load_or_init_ledger(conn, auth.user["id"])
        before = len(state["recurring"])
        state["recurring"] = [r for r in state["recurring"] if r.get("id") != item_id]
        if len(state["recurring"]) == before:
            raise HTTPException(status_code=404, detail="Recurring item not found")
        save_ledger(conn, auth.user["id"], state)
    return {"ok": True}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app:app", host="0.0.0.0", port=int(os.getenv("PORT", "8080")), reload=False)
