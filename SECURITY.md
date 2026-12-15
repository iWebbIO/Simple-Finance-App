# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in FlatLedger (such as an authentication bypass, JWT verification flaw, SQL injection, or XSS issue), please **do not** open a public GitHub issue.

Instead, report it privately to the maintainers via your repository's GitHub Security Advisories tab (`Security → Advisories → Report a vulnerability`). Include:

- A description of the vulnerability and affected component (`frontend` or `backends/<lang>`)
- Steps to reproduce or a proof-of-concept request
- Potential impact and any suggested remediation

## Production Hardening Checklist

Before deploying FlatLedger to a public network:

1. Generate a cryptographically random `JWT_SECRET` (at least 32 bytes / 256 bits).
2. Set `CORS_ORIGIN` to your exact frontend domain (never `*` in production).
3. Serve both the frontend and API exclusively over HTTPS behind a reverse proxy (Caddy, Nginx, or Traefik).
4. Restrict filesystem permissions on the SQLite database file (`chmod 600 flatledger.db`).
