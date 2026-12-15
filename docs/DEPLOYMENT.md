# Self-Hosting & Deployment Guide

## Option 1: Docker Compose (Recommended)

1. Copy `.env.example` to `.env` and set production values:
   ```bash
   cp .env.example .env
   openssl rand -hex 32   # paste output as JWT_SECRET in .env
   ```
2. Set `CORS_ORIGIN` and `VITE_API_URL` in `.env` to your public URLs (or route `/api` through the same domain via reverse proxy and set `VITE_API_URL=` empty).
3. Launch with your preferred backend profile (`python`, `rust`, `go`, or `php`):
   ```bash
   docker compose --profile go up -d --build
   ```

SQLite data is persisted in the named Docker volume `flatledger_data` at `/data/flatledger.db`.

## Option 2: Reverse Proxy with Caddy (Automatic HTTPS)

If you host both the frontend (`:3000`) and any backend (`:8080`) on the same server, serve them under one origin with Caddy:

```caddyfile
ledger.yourdomain.com {
    handle /api/* {
        reverse_proxy localhost:8080
    }
    handle {
        reverse_proxy localhost:3000
    }
}
```

When serving under one domain, build the frontend with `VITE_API_URL=""` so all API requests use relative `/api/*` paths with no CORS overhead.

## Backing Up SQLite Safely

Because FlatLedger uses SQLite in WAL mode, use SQLite's online backup command rather than raw `cp` while the server is writing:

```bash
sqlite3 /path/to/flatledger.db ".backup '/backups/flatledger-$(date +%F).db'"
```

Users can also export their individual workspace as CSV or JSON anytime from **Data & Settings** in the web UI.
