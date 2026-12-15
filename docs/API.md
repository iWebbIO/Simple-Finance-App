# FlatLedger REST API Reference

All four FlatLedger backends (**Python**, **Rust**, **Go**, and **PHP**) implement this exact REST API contract on port `8080` by default.

## Conventions

- **Content-Type**: `application/json` for all request and response bodies.
- **Authentication**: Protected routes require `Authorization: Bearer <jwt_token>`.
- **Error Format**: Non-2xx responses return `{ "error": "Human-readable message" }`.

---

## Health

### `GET /api/health`

Public health check returning the active backend runtime and version.

```bash
curl http://localhost:8080/api/health
```

**Response `200 OK`:**

```json
{
  "status": "ok",
  "backend": "python",
  "version": "1.0.0"
}
```

---

## Authentication

### `POST /api/auth/register`

Creates a new user account and returns a signed HS256 JWT.

```bash
curl -X POST http://localhost:8080/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Acme Team","email":"team@acme.dev","password":"strong-password-123"}'
```

- Password must be at least **8 characters**.
- Returns `201 Created` with `{ "user": { "id", "email", "name", "createdAt" }, "token": "..." }`.
- Returns `400 Bad Request` on invalid email/password/name, `409 Conflict` if email already exists.

### `POST /api/auth/login`

Authenticates an existing user and returns a fresh JWT.

```bash
curl -X POST http://localhost:8080/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"team@acme.dev","password":"strong-password-123"}'
```

- Returns `200 OK` with `{ "user": {...}, "token": "..." }`, or `401 Unauthorized`.

### `GET /api/auth/me`

Returns the authenticated user's profile. Requires `Authorization: Bearer <token>`.

### `POST /api/auth/logout`

Revokes the current JWT's `jti` server-side in SQLite (`revoked_tokens`) so it cannot be reused.

**Response `200 OK`:** `{ "ok": true }`

---

## Full Ledger Sync

### `GET /api/ledger`

Returns the authenticated user's complete `LedgerState` object, or `{ "ledger": null }` for a newly registered user.

### `PUT /api/ledger`

Validates and atomically replaces the authenticated user's `LedgerState`.

Required top-level keys: `version`, `settings`, `accounts`, `transactions`, `recurring`.

**Response `200 OK`:**

```json
{
  "ok": true,
  "updatedAt": "2026-12-15T18:00:00Z"
}
```

---

## Granular Resource Endpoints

All resource endpoints require `Authorization: Bearer <token>` and update the same underlying user ledger state used by the web UI.

### Accounts

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/accounts` | List all accounts (`{ "accounts": [...] }`) |
| `POST` | `/api/accounts` | Create or upsert an account (`201 Created`) |
| `DELETE` | `/api/accounts/:id` | Delete an account by ID (`200 OK` or `404 Not Found`) |

### Transactions

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/transactions` | List transactions. Optional filters: `?type=in\|out\|transfer`, `?accountId=<id>` |
| `POST` | `/api/transactions` | Create a transaction (`type`, `amount > 0`, `description` required; `201 Created`) |
| `PUT` | `/api/transactions/:id` | Partially update a transaction by ID (`200 OK` or `404 Not Found`) |
| `DELETE` | `/api/transactions/:id` | Delete a transaction by ID (`200 OK` or `404 Not Found`) |

Example:

```bash
curl -X POST http://localhost:8080/api/transactions \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "out",
    "amount": 49.00,
    "description": "Domain Renewal",
    "category": "Infrastructure",
    "accountId": "acc-checking"
  }'
```

### Recurring Items

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/recurring` | List recurring monthly items (`{ "recurring": [...] }`) |
| `POST` | `/api/recurring` | Create a recurring item (`type: "in"\|"out"`, `dayOfMonth: 1..28`; `201 Created`) |
| `DELETE` | `/api/recurring/:id` | Delete a recurring item by ID (`200 OK` or `404 Not Found`) |
