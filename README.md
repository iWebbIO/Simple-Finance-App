# FlatLedger

**FlatLedger** is an open-source, self-hostable single-page financial ledger built for engineers, indie founders, and small technical teams.

It pairs a fast, minimal React + TypeScript frontend with **four interchangeable, API-compatible backends** written in **Python**, **Rust**, **Go**, and **PHP**—all backed by SQLite with full user authentication, JWT session management, and offline-first local fallback.

## Features

- **User Authentication & Multi-User Isolation**: Email/password registration, sign-in, HS256 JWT sessions, and server-side token revocation on sign-out.
- **Four Drop-In Backends**: Run the exact same frontend against **Python (FastAPI)**, **Rust (Axum)**, **Go (`net/http`)**, or **PHP 8.1+ (PDO SQLite)**.
- **Single-Page Financial Workspace**: Track cash-in, cash-out, and account-to-account transfers with running balances, monthly burn/runway metrics, accounts, and recurring items.
- **Keyboard-First UX**: Press `N` to add an entry, `/` to search, and `Esc` to close forms.
- **Local-Only Mode & Portability**: Works offline in browser storage without a server, supports instant cross-tab sync, and exports to CSV or full JSON backup anytime.
- **Docker & Conformance Tested**: Ships with `docker-compose.yml` profiles for every backend and a shared API conformance test suite (`scripts/test_api.py`).

## Repository Structure

```text
flatledger/
├── frontend/               # React 19 + TypeScript + Tailwind CSS v4 + Vite
├── backends/
│   ├── python/             # FastAPI + Uvicorn + SQLite3 (scrypt + HS256 JWT)
│   ├── rust/               # Axum + Tokio + bundled rusqlite (Argon2id + HS256 JWT)
│   ├── go/                 # Go 1.22+ net/http + modernc.org/sqlite (bcrypt + HS256 JWT)
│   └── php/                # Zero-dependency PHP 8.1+ PDO SQLite (bcrypt + HS256 JWT)
├── db/
│   └── schema.sql          # Shared canonical SQLite schema
├── docs/
│   ├── API.md              # Full REST API specification & curl examples
│   ├── ARCHITECTURE.md     # System design, auth flow & sync model
│   ├── BACKENDS.md         # Backend comparison & runtime notes
│   └── DEPLOYMENT.md       # Production self-hosting guide
├── scripts/
│   └── test_api.py         # Conformance test suite for all 4 backends
├── docker-compose.yml      # Run frontend + any backend profile
└── Makefile                # One-command local development shortcuts
```

## Quick Start

### 1. Configure Environment Variables

```bash
cp .env.example .env
# Edit .env and set a strong random JWT_SECRET before deploying
```

### 2. Start One Backend (Port `8080`)

Pick **any** of the four backends—they all expose the exact same REST API on `http://localhost:8080`:

#### Python (FastAPI)

```bash
cd backends/python
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app:app --host 0.0.0.0 --port 8080 --reload
```

#### Rust (Axum)

```bash
cd backends/rust
cargo run
```

#### Go (`net/http`)

```bash
cd backends/go
go mod tidy
go run .
```

#### PHP (8.1+, zero dependencies)

```bash
cd backends/php
php -S 0.0.0.0:8080 -t public public/index.php
```

### 3. Start the Frontend (Port `3000`)

```bash
cd frontend
npm install
npm run dev
```

Open **`http://localhost:3000`**, create an account, and start logging entries. The top bar displays which backend (`python`, `rust`, `go`, or `php`) is actively synced.

### Quick Start with Docker Compose

Run the frontend and your chosen backend in one command:

```bash
# Choose one profile: python | rust | go | php
docker compose --profile python up --build
```

Then open `http://localhost:3000`.

## Verify Any Backend with the Conformance Suite

With any backend running on `http://localhost:8080`, run:

```bash
python3 scripts/test_api.py --base-url http://localhost:8080
```

This verifies health checks, registration, duplicate rejection, login, `/api/auth/me`, ledger snapshot sync, accounts/transactions/recurring CRUD, and token revocation on logout.

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8080` | Port the backend HTTP server listens on |
| `DATABASE_PATH` | `./flatledger.db` | Path to the SQLite database file |
| `JWT_SECRET` | `flatledger-dev-secret-...` | Secret key used to sign HS256 JWTs (**change in production**) |
| `JWT_EXPIRES_HOURS` | `168` | Session token lifetime in hours (default 7 days) |
| `CORS_ORIGIN` | `*` | Allowed frontend origin (e.g., `http://localhost:3000`) |
| `VITE_API_URL` | `http://localhost:8080` | Backend base URL used by the Vite frontend |

## Documentation

- [REST API Reference](docs/API.md)
- [Architecture & Auth Flow](docs/ARCHITECTURE.md)
- [Backend Comparison & Setup](docs/BACKENDS.md)
- [Self-Hosting & Deployment](docs/DEPLOYMENT.md)
- [Contributing Guide](CONTRIBUTING.md)
- [Security Policy](SECURITY.md)

## License

MIT License — see [LICENSE](LICENSE) for details.
