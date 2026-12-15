# FlatLedger Backends Comparison

Every backend implements the exact same API contract and passes `scripts/test_api.py`. Choose the stack your team is most comfortable operating.

| Backend | Framework / Stack | SQLite Driver | Password Hashing | Dependencies | Best For |
| --- | --- | --- | --- | --- | --- |
| **Python** (`backends/python`) | FastAPI + Uvicorn | Built-in `sqlite3` | `hashlib.scrypt` (stdlib) | `fastapi`, `uvicorn`, `pydantic` | Rapid customization, built-in Swagger UI (`/docs`), Python teams |
| **Rust** (`backends/rust`) | Axum + Tokio | `rusqlite` (bundled SQLite) | `argon2` (Argon2id) | Crates in `Cargo.toml` | Maximum throughput, minimal memory footprint, single static binary |
| **Go** (`backends/go`) | Stdlib `net/http` (Go 1.22+) | `modernc.org/sqlite` (pure Go, no CGO) | `golang.org/x/crypto/bcrypt` | 2 modules in `go.mod` | Simple ops, fast cross-compilation, zero C toolchain required |
| **PHP** (`backends/php`) | Pure PHP 8.1+ front controller | Built-in `PDO` (`pdo_sqlite`) | `password_hash()` (bcrypt) | **Zero** Composer deps required | Shared hosting, Nginx + PHP-FPM, drop-in deployment anywhere PHP runs |

## Switching Backends

1. Stop the currently running backend on port `8080`.
2. Start any other backend on port `8080` with the same `JWT_SECRET` and `CORS_ORIGIN`.
3. Refresh the frontend—the top bar badge automatically updates to show the newly connected runtime (`python`, `rust`, `go`, or `php`).
