package main

import (
	"log"
	"net/http"
	"os"
	"strconv"
)

func getenv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func main() {
	port := getenv("PORT", "8080")
	dbPath := getenv("DATABASE_PATH", "./flatledger.db")
	jwtSecret := getenv("JWT_SECRET", "flatledger-dev-secret-change-in-production")
	corsOrigin := getenv("CORS_ORIGIN", "*")
	jwtHours, err := strconv.Atoi(getenv("JWT_EXPIRES_HOURS", "168"))
	if err != nil || jwtHours <= 0 {
		jwtHours = 168
	}

	db, err := openDB(dbPath)
	if err != nil {
		log.Fatalf("failed to open sqlite database: %v", err)
	}
	defer db.Close()

	srv := &Server{
		db:              db,
		jwtSecret:       jwtSecret,
		jwtExpiresHours: jwtHours,
		corsOrigin:      corsOrigin,
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", srv.handleHealth)
	mux.HandleFunc("POST /api/auth/register", srv.handleRegister)
	mux.HandleFunc("POST /api/auth/login", srv.handleLogin)
	mux.HandleFunc("GET /api/auth/me", srv.handleMe)
	mux.HandleFunc("POST /api/auth/logout", srv.handleLogout)

	mux.HandleFunc("GET /api/ledger", srv.handleGetLedger)
	mux.HandleFunc("PUT /api/ledger", srv.handlePutLedger)

	mux.HandleFunc("GET /api/accounts", srv.handleListAccounts)
	mux.HandleFunc("POST /api/accounts", srv.handleCreateAccount)
	mux.HandleFunc("DELETE /api/accounts/{id}", srv.handleDeleteAccount)

	mux.HandleFunc("GET /api/transactions", srv.handleListTransactions)
	mux.HandleFunc("POST /api/transactions", srv.handleCreateTransaction)
	mux.HandleFunc("PUT /api/transactions/{id}", srv.handleUpdateTransaction)
	mux.HandleFunc("DELETE /api/transactions/{id}", srv.handleDeleteTransaction)

	mux.HandleFunc("GET /api/recurring", srv.handleListRecurring)
	mux.HandleFunc("POST /api/recurring", srv.handleCreateRecurring)
	mux.HandleFunc("DELETE /api/recurring/{id}", srv.handleDeleteRecurring)

	addr := ":" + port
	log.Printf("FlatLedger Go backend listening on http://0.0.0.0%s (db: %s)", addr, dbPath)
	if err := http.ListenAndServe(addr, srv.withCORS(mux)); err != nil {
		log.Fatal(err)
	}
}
