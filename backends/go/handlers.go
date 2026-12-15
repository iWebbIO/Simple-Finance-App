package main

import (
	"database/sql"
	"encoding/json"
	"math"
	"net/http"
	"net/mail"
	"strings"
	"time"
)

const appVersion = "1.0.0"

type Server struct {
	db              *sql.DB
	jwtSecret       string
	jwtExpiresHours int
	corsOrigin      string
}

type authContext struct {
	User User
	JTI  string
	EXP  int64
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func (s *Server) withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", s.corsOrigin)
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) authenticate(r *http.Request) (*authContext, bool) {
	header := r.Header.Get("Authorization")
	if !strings.HasPrefix(header, "Bearer ") {
		return nil, false
	}
	token := strings.TrimSpace(strings.TrimPrefix(header, "Bearer "))
	claims, err := verifyJWT(token, s.jwtSecret)
	if err != nil {
		return nil, false
	}

	var dummy int
	err = s.db.QueryRow("SELECT 1 FROM revoked_tokens WHERE jti = ?", claims.JTI).Scan(&dummy)
	if err == nil {
		return nil, false
	}

	var u User
	err = s.db.QueryRow(
		"SELECT id, email, name, created_at FROM users WHERE id = ?",
		claims.Sub,
	).Scan(&u.ID, &u.Email, &u.Name, &u.CreatedAt)
	if err != nil {
		return nil, false
	}

	return &authContext{User: u, JTI: claims.JTI, EXP: claims.EXP}, true
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{
		"status":  "ok",
		"backend": "go",
		"version": appVersion,
	})
}

func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Email    string `json:"email"`
		Password string `json:"password"`
		Name     string `json:"name"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}

	email := strings.ToLower(strings.TrimSpace(body.Email))
	name := strings.TrimSpace(body.Name)
	if _, err := mail.ParseAddress(email); err != nil || !strings.Contains(email, ".") {
		writeError(w, http.StatusBadRequest, "Please enter a valid email address")
		return
	}
	if len(body.Password) < 8 {
		writeError(w, http.StatusBadRequest, "Password must be at least 8 characters")
		return
	}
	if name == "" {
		writeError(w, http.StatusBadRequest, "Name is required")
		return
	}

	var exists int
	if err := s.db.QueryRow("SELECT 1 FROM users WHERE email = ?", email).Scan(&exists); err == nil {
		writeError(w, http.StatusConflict, "An account with this email already exists")
		return
	}

	pwHash, err := hashPassword(body.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to hash password")
		return
	}

	user := User{
		ID:        randomID("usr", 6),
		Email:     email,
		Name:      name,
		CreatedAt: utcNowISO(),
	}
	_, err = s.db.Exec(
		"INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
		user.ID, user.Email, user.Name, pwHash, user.CreatedAt,
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to create user")
		return
	}

	token, err := createJWT(user, s.jwtSecret, s.jwtExpiresHours)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to create session token")
		return
	}

	writeJSON(w, http.StatusCreated, map[string]any{"user": user, "token": token})
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}

	email := strings.ToLower(strings.TrimSpace(body.Email))
	var user User
	var pwHash string
	err := s.db.QueryRow(
		"SELECT id, email, name, password_hash, created_at FROM users WHERE email = ?",
		email,
	).Scan(&user.ID, &user.Email, &user.Name, &pwHash, &user.CreatedAt)
	if err != nil || !verifyPassword(body.Password, pwHash) {
		writeError(w, http.StatusUnauthorized, "Invalid email or password")
		return
	}

	token, err := createJWT(user, s.jwtSecret, s.jwtExpiresHours)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to create session token")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": user, "token": token})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	ctx, ok := s.authenticate(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": ctx.User})
}

func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	ctx, ok := s.authenticate(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	_, _ = s.db.Exec("DELETE FROM revoked_tokens WHERE expires_at < ?", time.Now().Unix())
	_, _ = s.db.Exec("INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)", ctx.JTI, ctx.EXP)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleGetLedger(w http.ResponseWriter, r *http.Request) {
	ctx, ok := s.authenticate(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	var raw string
	err := s.db.QueryRow("SELECT state_json FROM ledgers WHERE user_id = ?", ctx.User.ID).Scan(&raw)
	if err == sql.ErrNoRows {
		writeJSON(w, http.StatusOK, map[string]any{"ledger": nil})
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load ledger")
		return
	}
	var state any
	_ = json.Unmarshal([]byte(raw), &state)
	writeJSON(w, http.StatusOK, map[string]any{"ledger": state})
}

func (s *Server) handlePutLedger(w http.ResponseWriter, r *http.Request) {
	ctx, ok := s.authenticate(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	var state map[string]any
	if err := json.NewDecoder(r.Body).Decode(&state); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	for _, field := range []string{"version", "settings", "accounts", "transactions", "recurring"} {
		if _, exists := state[field]; !exists {
			writeError(w, http.StatusBadRequest, "Missing required ledger field: "+field)
			return
		}
	}
	updatedAt, err := saveLedgerState(s.db, ctx.User.ID, state)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to save ledger")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "updatedAt": updatedAt})
}

func (s *Server) handleListAccounts(w http.ResponseWriter, r *http.Request) {
	ctx, ok := s.authenticate(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	state, err := loadOrInitLedger(s.db, ctx.User.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load accounts")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"accounts": state["accounts"]})
}

func (s *Server) handleCreateAccount(w http.ResponseWriter, r *http.Request) {
	ctx, ok := s.authenticate(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	var body map[string]any
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	name, _ := body["name"].(string)
	name = strings.TrimSpace(name)
	if name == "" {
		writeError(w, http.StatusBadRequest, "Account name is required")
		return
	}
	id, _ := body["id"].(string)
	if id == "" {
		id = randomID("acc", 4)
	}
	note, _ := body["note"].(string)
	opening, _ := body["openingBalance"].(float64)
	createdAt, _ := body["createdAt"].(string)
	if createdAt == "" {
		createdAt = utcNowISO()
	}

	account := map[string]any{
		"id":             id,
		"name":           name,
		"note":           strings.TrimSpace(note),
		"openingBalance": opening,
		"createdAt":      createdAt,
	}

	state, err := loadOrInitLedger(s.db, ctx.User.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load ledger")
		return
	}
	existing, _ := state["accounts"].([]any)
	filtered := make([]any, 0, len(existing)+1)
	for _, item := range existing {
		if m, ok := item.(map[string]any); ok && m["id"] != id {
			filtered = append(filtered, item)
		}
	}
	filtered = append(filtered, account)
	state["accounts"] = filtered
	if _, err := saveLedgerState(s.db, ctx.User.ID, state); err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to save account")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"account": account})
}

func (s *Server) handleDeleteAccount(w http.ResponseWriter, r *http.Request) {
	ctx, ok := s.authenticate(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	accountID := r.PathValue("id")
	state, err := loadOrInitLedger(s.db, ctx.User.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load ledger")
		return
	}
	existing, _ := state["accounts"].([]any)
	filtered := make([]any, 0, len(existing))
	for _, item := range existing {
		if m, ok := item.(map[string]any); ok && m["id"] != accountID {
			filtered = append(filtered, item)
		}
	}
	if len(filtered) == len(existing) {
		writeError(w, http.StatusNotFound, "Account not found")
		return
	}
	state["accounts"] = filtered
	_, _ = saveLedgerState(s.db, ctx.User.ID, state)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleListTransactions(w http.ResponseWriter, r *http.Request) {
	ctx, ok := s.authenticate(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	state, err := loadOrInitLedger(s.db, ctx.User.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load transactions")
		return
	}
	txType := r.URL.Query().Get("type")
	accountID := r.URL.Query().Get("accountId")

	existing, _ := state["transactions"].([]any)
	result := make([]any, 0, len(existing))
	for _, item := range existing {
		m, ok := item.(map[string]any)
		if !ok {
			continue
		}
		if txType != "" && m["type"] != txType {
			continue
		}
		if accountID != "" && m["accountId"] != accountID && m["toAccountId"] != accountID {
			continue
		}
		result = append(result, m)
	}
	writeJSON(w, http.StatusOK, map[string]any{"transactions": result})
}

func (s *Server) handleCreateTransaction(w http.ResponseWriter, r *http.Request) {
	ctx, ok := s.authenticate(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	var body map[string]any
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	txType, _ := body["type"].(string)
	if txType != "in" && txType != "out" && txType != "transfer" {
		writeError(w, http.StatusBadRequest, "type must be 'in', 'out', or 'transfer'")
		return
	}
	amount, _ := body["amount"].(float64)
	if amount <= 0 {
		writeError(w, http.StatusBadRequest, "amount must be greater than 0")
		return
	}
	desc, _ := body["description"].(string)
	desc = strings.TrimSpace(desc)
	if desc == "" {
		writeError(w, http.StatusBadRequest, "description is required")
		return
	}

	id, _ := body["id"].(string)
	if id == "" {
		id = randomID("tx", 4)
	}
	dateStr, _ := body["date"].(string)
	if dateStr == "" {
		dateStr = time.Now().UTC().Format("2006-01-02")
	}
	category, _ := body["category"].(string)
	if category == "" {
		if txType == "transfer" {
			category = "Transfer"
		} else {
			category = "General"
		}
	}
	accountID, _ := body["accountId"].(string)
	note, _ := body["note"].(string)
	createdAt, _ := body["createdAt"].(string)
	if createdAt == "" {
		createdAt = utcNowISO()
	}

	tx := map[string]any{
		"id":          id,
		"date":        dateStr,
		"type":        txType,
		"amount":      math.Round(amount*100) / 100,
		"description": desc,
		"category":    category,
		"accountId":   accountID,
		"note":        note,
		"createdAt":   createdAt,
	}
	if toAcc, ok := body["toAccountId"].(string); ok && toAcc != "" {
		tx["toAccountId"] = toAcc
	}

	state, err := loadOrInitLedger(s.db, ctx.User.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load ledger")
		return
	}
	existing, _ := state["transactions"].([]any)
	state["transactions"] = append([]any{tx}, existing...)
	if _, err := saveLedgerState(s.db, ctx.User.ID, state); err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to save transaction")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"transaction": tx})
}

func (s *Server) handleUpdateTransaction(w http.ResponseWriter, r *http.Request) {
	ctx, ok := s.authenticate(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	txID := r.PathValue("id")
	var body map[string]any
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	state, err := loadOrInitLedger(s.db, ctx.User.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load ledger")
		return
	}
	existing, _ := state["transactions"].([]any)
	var updated map[string]any
	for i, item := range existing {
		if m, ok := item.(map[string]any); ok && m["id"] == txID {
			for k, v := range body {
				m[k] = v
			}
			m["id"] = txID
			existing[i] = m
			updated = m
			break
		}
	}
	if updated == nil {
		writeError(w, http.StatusNotFound, "Transaction not found")
		return
	}
	state["transactions"] = existing
	_, _ = saveLedgerState(s.db, ctx.User.ID, state)
	writeJSON(w, http.StatusOK, map[string]any{"transaction": updated})
}

func (s *Server) handleDeleteTransaction(w http.ResponseWriter, r *http.Request) {
	ctx, ok := s.authenticate(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	txID := r.PathValue("id")
	state, err := loadOrInitLedger(s.db, ctx.User.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load ledger")
		return
	}
	existing, _ := state["transactions"].([]any)
	filtered := make([]any, 0, len(existing))
	for _, item := range existing {
		if m, ok := item.(map[string]any); ok && m["id"] != txID {
			filtered = append(filtered, item)
		}
	}
	if len(filtered) == len(existing) {
		writeError(w, http.StatusNotFound, "Transaction not found")
		return
	}
	state["transactions"] = filtered
	_, _ = saveLedgerState(s.db, ctx.User.ID, state)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleListRecurring(w http.ResponseWriter, r *http.Request) {
	ctx, ok := s.authenticate(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	state, err := loadOrInitLedger(s.db, ctx.User.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load recurring items")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"recurring": state["recurring"]})
}

func (s *Server) handleCreateRecurring(w http.ResponseWriter, r *http.Request) {
	ctx, ok := s.authenticate(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	var body map[string]any
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	recType, _ := body["type"].(string)
	if recType != "in" && recType != "out" {
		writeError(w, http.StatusBadRequest, "type must be 'in' or 'out'")
		return
	}
	id, _ := body["id"].(string)
	if id == "" {
		id = randomID("rec", 4)
	}
	amount, _ := body["amount"].(float64)
	desc, _ := body["description"].(string)
	category, _ := body["category"].(string)
	if category == "" {
		category = "General"
	}
	accountID, _ := body["accountId"].(string)
	dayFloat, _ := body["dayOfMonth"].(float64)
	day := int(dayFloat)
	if day < 1 {
		day = 1
	} else if day > 28 {
		day = 28
	}

	item := map[string]any{
		"id":          id,
		"type":        recType,
		"amount":      math.Round(amount*100) / 100,
		"description": strings.TrimSpace(desc),
		"category":    category,
		"accountId":   accountID,
		"dayOfMonth":  day,
	}
	if lm, ok := body["lastLoggedMonth"].(string); ok && lm != "" {
		item["lastLoggedMonth"] = lm
	}

	state, err := loadOrInitLedger(s.db, ctx.User.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load ledger")
		return
	}
	existing, _ := state["recurring"].([]any)
	state["recurring"] = append(existing, item)
	_, _ = saveLedgerState(s.db, ctx.User.ID, state)
	writeJSON(w, http.StatusCreated, map[string]any{"item": item})
}

func (s *Server) handleDeleteRecurring(w http.ResponseWriter, r *http.Request) {
	ctx, ok := s.authenticate(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	itemID := r.PathValue("id")
	state, err := loadOrInitLedger(s.db, ctx.User.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load ledger")
		return
	}
	existing, _ := state["recurring"].([]any)
	filtered := make([]any, 0, len(existing))
	for _, item := range existing {
		if m, ok := item.(map[string]any); ok && m["id"] != itemID {
			filtered = append(filtered, item)
		}
	}
	if len(filtered) == len(existing) {
		writeError(w, http.StatusNotFound, "Recurring item not found")
		return
	}
	state["recurring"] = filtered
	_, _ = saveLedgerState(s.db, ctx.User.ID, state)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
