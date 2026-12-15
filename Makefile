# FlatLedger Makefile
# Run the frontend and your preferred backend with one command.

.PHONY: help frontend backend-python backend-rust backend-go backend-php test-api

help:
	@echo "FlatLedger Development Commands:"
	@echo "  make frontend         Start the Vite React frontend on http://localhost:3000"
	@echo "  make backend-python   Start the Python (FastAPI) backend on :8080"
	@echo "  make backend-rust     Start the Rust (Axum) backend on :8080"
	@echo "  make backend-go       Start the Go (net/http) backend on :8080"
	@echo "  make backend-php      Start the PHP 8.1+ (PDO SQLite) backend on :8080"
	@echo "  make test-api         Run the API conformance suite against http://localhost:8080"

frontend:
	cd frontend && npm install && npm run dev

backend-python:
	cd backends/python && python3 -m uvicorn app:app --host 0.0.0.0 --port $${PORT:-8080} --reload

backend-rust:
	cd backends/rust && cargo run

backend-go:
	cd backends/go && go run .

backend-php:
	cd backends/php && php -S 0.0.0.0:$${PORT:-8080} -t public public/index.php

test-api:
	python3 scripts/test_api.py --base-url $${API_URL:-http://localhost:8080}
