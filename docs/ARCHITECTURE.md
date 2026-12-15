# FlatLedger Architecture

## High-Level Design

FlatLedger separates the single-page React client (`frontend/`) from persistence and authentication (`backends/{python,rust,go,php}`). All four backends share:

1. **One REST contract** (`docs/API.md`)
2. **One SQLite schema** (`db/schema.sql`)
3. **One JWT token format** (RFC 7519 HS256 with `sub`, `email`, `name`, `jti`, `iat`, `exp`)
4. **One conformance test suite** (`scripts/test_api.py`)

Because the contract and SQLite schema are identical, you can switch backends (for example, moving from Python during prototyping to Rust or Go in production) against the exact same SQLite database file—the only caveat is password hash algorithms differ across language standard libraries (scrypt in Python, Argon2id in Rust, bcrypt in Go/PHP), so migrate users or keep one backend per deployment.

## Data Model

The SQLite database uses WAL mode (`PRAGMA journal_mode = WAL`) and foreign keys (`PRAGMA foreign_keys = ON`) with three tables:

- **`users`**: Stores user IDs (`usr-...`), normalized lowercase emails, display names, salted password hashes, and ISO-8601 creation timestamps.
- **`ledgers`**: Stores each user's canonical `LedgerState` JSON document keyed by `user_id` (`ON DELETE CASCADE`) alongside `updated_at`.
- **`revoked_tokens`**: Tracks JWT `jti` values explicitly logged out via `POST /api/auth/logout`, pruned automatically as `expires_at` passes.

## Frontend Sync & Offline Model

- **Instant local responsiveness**: Every mutation updates React state immediately, persists to a user-scoped `localStorage` key, and broadcasts to other open tabs via `BroadcastChannel`.
- **Debounced backend sync**: Signed-in sessions debounce `PUT /api/ledger` (250ms) so rapid edits coalesce cleanly without hammering the server.
- **Session validation**: On startup, the frontend checks `GET /api/health`, validates any saved token via `GET /api/auth/me`, and fetches `GET /api/ledger`. Expired or revoked tokens (`401`) cleanly return the user to the Sign In screen.
- **Local-Only Mode**: Users can click **Continue in Local-Only Mode** on the login screen to run FlatLedger entirely in browser storage with zero backend required.
