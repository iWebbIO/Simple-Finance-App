#!/usr/bin/env python3
"""
FlatLedger API Conformance Test Suite
Runs end-to-end tests against any FlatLedger backend (Python, Rust, Go, or PHP).

Usage:
  python3 scripts/test_api.py --base-url http://localhost:8080
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.request
import uuid


def req(base_url: str, method: str, path: str, body=None, token: str | None = None):
    url = base_url.rstrip("/") + path
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=10) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8")
        try:
            parsed = json.loads(raw) if raw else {}
        except Exception:
            parsed = {"raw": raw}
        return err.code, parsed


def assert_eq(actual, expected, label: str):
    if actual != expected:
        raise AssertionError(f"[FAIL] {label}: expected {expected!r}, got {actual!r}")
    print(f"  [OK] {label}")


def main() -> int:
    parser = argparse.ArgumentParser(description="FlatLedger API Conformance Test Suite")
    parser.add_argument("--base-url", default="http://localhost:8080")
    args = parser.parse_args()
    base = args.base_url

    email = f"test-{uuid.uuid4().hex[:8]}@example.com"
    password = "SuperSecurePassword123!"
    name = "FlatLedger Test User"

    print(f"Testing FlatLedger API at {base} ...")

    # 1. Health check
    status, data = req(base, "GET", "/api/health")
    assert_eq(status, 200, "GET /api/health returns 200")
    assert_eq(data.get("status"), "ok", "health.status == 'ok'")
    print(f"  -> Detected backend: {data.get('backend')} v{data.get('version')}")

    # 2. Unauthenticated ledger access blocked
    status, _ = req(base, "GET", "/api/ledger")
    assert_eq(status, 401, "GET /api/ledger without token returns 401")

    # 3. Register
    status, reg = req(
        base, "POST", "/api/auth/register", {"name": name, "email": email, "password": password}
    )
    assert_eq(status, 201, "POST /api/auth/register returns 201")
    token = reg.get("token")
    assert_eq(bool(token), True, "register returns JWT token")
    assert_eq(reg.get("user", {}).get("email"), email, "register returns normalized email")

    # 4. Duplicate registration rejected
    status, _ = req(
        base, "POST", "/api/auth/register", {"name": name, "email": email, "password": password}
    )
    assert_eq(status, 409, "duplicate registration returns 409")

    # 5. Login with wrong password rejected
    status, _ = req(base, "POST", "/api/auth/login", {"email": email, "password": "wrong-password"})
    assert_eq(status, 401, "login with wrong password returns 401")

    # 6. Login with valid credentials
    status, login_res = req(base, "POST", "/api/auth/login", {"email": email, "password": password})
    assert_eq(status, 200, "POST /api/auth/login returns 200")
    token = login_res["token"]

    # 7. /api/auth/me
    status, me = req(base, "GET", "/api/auth/me", token=token)
    assert_eq(status, 200, "GET /api/auth/me returns 200")
    assert_eq(me["user"]["email"], email, "GET /api/auth/me returns user profile")

    # 8. Initial empty ledger returns null
    status, ledger_res = req(base, "GET", "/api/ledger", token=token)
    assert_eq(status, 200, "GET /api/ledger returns 200")
    assert_eq(ledger_res.get("ledger"), None, "new user starts with ledger: null")

    # 9. PUT /api/ledger & read back
    sample_ledger = {
        "version": 1,
        "settings": {"workspaceName": "Conformance Co.", "currency": "USD"},
        "accounts": [
            {
                "id": "acc-main",
                "name": "Operating",
                "note": "Primary checking",
                "openingBalance": 10000,
                "createdAt": "2026-01-01T00:00:00Z",
            }
        ],
        "transactions": [],
        "recurring": [],
        "updatedAt": "2026-01-01T00:00:00Z",
    }
    status, put_res = req(base, "PUT", "/api/ledger", sample_ledger, token=token)
    assert_eq(status, 200, "PUT /api/ledger returns 200")
    assert_eq(put_res.get("ok"), True, "PUT /api/ledger ok == true")

    status, ledger_res = req(base, "GET", "/api/ledger", token=token)
    assert_eq(
        ledger_res["ledger"]["settings"]["workspaceName"],
        "Conformance Co.",
        "GET /api/ledger returns saved workspaceName",
    )

    # 10. Granular accounts & transactions CRUD
    status, acc_res = req(
        base,
        "POST",
        "/api/accounts",
        {"name": "Savings", "openingBalance": 5000, "note": "Reserve"},
        token=token,
    )
    assert_eq(status, 201, "POST /api/accounts returns 201")
    savings_id = acc_res["account"]["id"]

    status, tx_res = req(
        base,
        "POST",
        "/api/transactions",
        {
            "type": "out",
            "amount": 250.5,
            "description": "Cloud Hosting",
            "category": "Infrastructure",
            "accountId": "acc-main",
        },
        token=token,
    )
    assert_eq(status, 201, "POST /api/transactions returns 201")
    tx_id = tx_res["transaction"]["id"]

    status, tx_list = req(base, "GET", "/api/transactions?type=out", token=token)
    assert_eq(status, 200, "GET /api/transactions?type=out returns 200")
    assert_eq(len(tx_list["transactions"]), 1, "filtered transaction list has 1 item")

    status, upd = req(
        base, "PUT", f"/api/transactions/{tx_id}", {"description": "Cloud Hosting (Updated)"}, token=token
    )
    assert_eq(status, 200, "PUT /api/transactions/:id returns 200")
    assert_eq(upd["transaction"]["description"], "Cloud Hosting (Updated)", "transaction updated")

    status, _ = req(base, "DELETE", f"/api/transactions/{tx_id}", token=token)
    assert_eq(status, 200, "DELETE /api/transactions/:id returns 200")

    status, _ = req(base, "DELETE", f"/api/accounts/{savings_id}", token=token)
    assert_eq(status, 200, "DELETE /api/accounts/:id returns 200")

    # 11. Recurring CRUD
    status, rec_res = req(
        base,
        "POST",
        "/api/recurring",
        {
            "type": "out",
            "amount": 99.0,
            "description": "GitHub Team",
            "category": "Software",
            "accountId": "acc-main",
            "dayOfMonth": 15,
        },
        token=token,
    )
    assert_eq(status, 201, "POST /api/recurring returns 201")
    rec_id = rec_res["item"]["id"]

    status, _ = req(base, "DELETE", f"/api/recurring/{rec_id}", token=token)
    assert_eq(status, 200, "DELETE /api/recurring/:id returns 200")

    # 12. Logout revokes token
    status, _ = req(base, "POST", "/api/auth/logout", token=token)
    assert_eq(status, 200, "POST /api/auth/logout returns 200")

    status, _ = req(base, "GET", "/api/auth/me", token=token)
    assert_eq(status, 401, "revoked token rejected on GET /api/auth/me")

    print("\nAll FlatLedger API conformance tests passed!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
