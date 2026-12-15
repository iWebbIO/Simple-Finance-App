# FlatLedger — Go Backend (Go 1.22+ / Pure-Go SQLite)

Fast, single-binary Go 1.22+ implementation of the FlatLedger REST API using the standard library `net/http` router, `modernc.org/sqlite` (zero CGO required), `bcrypt`, and HS256 JWTs.

## Run Locally

```bash
go mod tidy

export JWT_SECRET="replace-with-a-random-32-byte-secret"
export DATABASE_PATH="./flatledger.db"
export CORS_ORIGIN="http://localhost:3000"

go run .
```

Build a standalone static binary:

```bash
CGO_ENABLED=0 go build -o flatledger-server .
./flatledger-server
```
