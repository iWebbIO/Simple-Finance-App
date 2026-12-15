# FlatLedger — PHP Backend (PHP 8.1+ / PDO SQLite)

Zero-dependency PHP 8.1+ implementation of the FlatLedger REST API using built-in `PDO` (`pdo_sqlite`), `password_hash()` (bcrypt), and `hash_hmac('sha256')` HS256 JWTs.

## Run Locally

No `composer install` is required — only PHP 8.1+ with the `pdo_sqlite` extension enabled:

```bash
export JWT_SECRET="replace-with-a-random-32-byte-secret"
export DATABASE_PATH="./flatledger.db"
export CORS_ORIGIN="http://localhost:3000"

php -S 0.0.0.0:8080 -t public public/index.php
```

For production, point Nginx + PHP-FPM or Apache at `public/index.php` and rewrite `/api/*` requests to `index.php`.
