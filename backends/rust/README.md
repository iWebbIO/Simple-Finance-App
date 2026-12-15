# FlatLedger — Rust Backend (Axum + Bundled SQLite)

High-performance, memory-safe Rust implementation of the FlatLedger REST API using **Axum**, **Tokio**, **rusqlite** (bundled SQLite — no system `libsqlite3` required), **Argon2id** password hashing, and **HS256 JWTs**.

## Run Locally

```bash
export JWT_SECRET="replace-with-a-random-32-byte-secret"
export DATABASE_PATH="./flatledger.db"
export CORS_ORIGIN="http://localhost:3000"

cargo run
```

Build an optimized release binary:

```bash
cargo build --release
./target/release/flatledger-server
```
