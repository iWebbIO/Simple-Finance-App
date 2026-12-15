# Contributing to FlatLedger

Thank you for contributing to FlatLedger! Contributions across the frontend, existing backends (Python, Rust, Go, PHP), documentation, and test suite are welcome.

## Development Workflow

1. Fork the repository and create a feature branch:
   ```bash
   git checkout -b feat/your-change
   ```
2. Make your changes and keep the frontend and backend API contract synchronized.
3. Verify your changes:
   - **Frontend**: `cd frontend && npm run typecheck && npm run build`
   - **Any Backend**: Start the backend on port `8080` and run `python3 scripts/test_api.py --base-url http://localhost:8080`
4. Open a Pull Request describing what changed and why.

## Keeping All Backends in Parity

FlatLedger's core promise is that **every backend is a 100% drop-in replacement** for any other backend. If you add or modify an API route, payload field, or status code:

1. Update `docs/API.md` and `db/schema.sql` (if schema changed).
2. Implement the change in **all four backends** (`python`, `rust`, `go`, `php`), or clearly note follow-up issues if proposing a draft PR.
3. Add test coverage in `scripts/test_api.py` and verify it passes.

## Adding a New Backend Language

Want to add Node.js, Elixir, Zig, or C#? Place it under `backends/<language>/` with:
- A `README.md` with local run instructions
- A `Dockerfile`
- Full compliance with `db/schema.sql`, `docs/API.md`, and `scripts/test_api.py`
- A matching profile in `docker-compose.yml`
