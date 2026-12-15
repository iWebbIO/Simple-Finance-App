package main

import (
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"time"

	_ "modernc.org/sqlite"
)

type User struct {
	ID        string `json:"id"`
	Email     string `json:"email"`
	Name      string `json:"name"`
	CreatedAt string `json:"createdAt"`
}

func openDB(dbPath string) (*sql.DB, error) {
	dir := filepath.Dir(dbPath)
	if dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return nil, err
		}
	}

	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)

	schema := `
	PRAGMA foreign_keys = ON;
	PRAGMA journal_mode = WAL;

	CREATE TABLE IF NOT EXISTS users (
	  id TEXT PRIMARY KEY,
	  email TEXT NOT NULL UNIQUE,
	  name TEXT NOT NULL,
	  password_hash TEXT NOT NULL,
	  created_at TEXT NOT NULL
	);

	CREATE TABLE IF NOT EXISTS ledgers (
	  user_id TEXT PRIMARY KEY,
	  state_json TEXT NOT NULL,
	  updated_at TEXT NOT NULL,
	  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
	);

	CREATE TABLE IF NOT EXISTS revoked_tokens (
	  jti TEXT PRIMARY KEY,
	  expires_at INTEGER NOT NULL
	);

	CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
	CREATE INDEX IF NOT EXISTS idx_revoked_tokens_expires ON revoked_tokens(expires_at);
	`
	if _, err := db.Exec(schema); err != nil {
		_ = db.Close()
		return nil, err
	}
	return db, nil
}

func utcNowISO() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func defaultEmptyLedger() map[string]any {
	return map[string]any{
		"version": 1,
		"settings": map[string]any{
			"workspaceName": "My Ledger",
			"currency":      "USD",
		},
		"accounts":     []any{},
		"transactions": []any{},
		"recurring":    []any{},
		"updatedAt":    utcNowISO(),
	}
}

func loadOrInitLedger(db *sql.DB, userID string) (map[string]any, error) {
	var raw string
	err := db.QueryRow("SELECT state_json FROM ledgers WHERE user_id = ?", userID).Scan(&raw)
	if err == sql.ErrNoRows {
		return defaultEmptyLedger(), nil
	}
	if err != nil {
		return nil, err
	}
	var state map[string]any
	if err := json.Unmarshal([]byte(raw), &state); err != nil {
		return nil, err
	}
	return state, nil
}

func saveLedgerState(db *sql.DB, userID string, state map[string]any) (string, error) {
	now := utcNowISO()
	state["updatedAt"] = now
	encoded, err := json.Marshal(state)
	if err != nil {
		return "", err
	}
	_, err = db.Exec(`
		INSERT INTO ledgers (user_id, state_json, updated_at)
		VALUES (?, ?, ?)
		ON CONFLICT(user_id) DO UPDATE SET
		  state_json = excluded.state_json,
		  updated_at = excluded.updated_at
	`, userID, string(encoded), now)
	return now, err
}
