use std::path::Path;

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};

pub fn utc_now_iso() -> String {
    Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

pub fn open_db(db_path: &str) -> Result<Connection, rusqlite::Error> {
    if let Some(parent) = Path::new(db_path).parent() {
        if !parent.as_os_str().is_empty() {
            let _ = std::fs::create_dir_all(parent);
        }
    }

    let conn = Connection::open(db_path)?;
    conn.execute_batch(
        "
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
        ",
    )?;
    Ok(conn)
}

pub fn default_empty_ledger() -> Value {
    json!({
        "version": 1,
        "settings": {
            "workspaceName": "My Ledger",
            "currency": "USD"
        },
        "accounts": [],
        "transactions": [],
        "recurring": [],
        "updatedAt": utc_now_iso()
    })
}

pub fn load_ledger(conn: &Connection, user_id: &str) -> Result<Option<Value>, String> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT state_json FROM ledgers WHERE user_id = ?1",
            params![user_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    match raw {
        None => Ok(None),
        Some(text) => serde_json::from_str(&text).map(Some).map_err(|e| e.to_string()),
    }
}

pub fn load_or_init_ledger(conn: &Connection, user_id: &str) -> Result<Value, String> {
    Ok(load_ledger(conn, user_id)?.unwrap_or_else(default_empty_ledger))
}

pub fn save_ledger(conn: &Connection, user_id: &str, state: &mut Value) -> Result<String, String> {
    let now = utc_now_iso();
    if let Some(obj) = state.as_object_mut() {
        obj.insert("updatedAt".to_string(), Value::String(now.clone()));
    }
    let serialized = serde_json::to_string(state).map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO ledgers (user_id, state_json, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(user_id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at",
        params![user_id, serialized, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(now)
}
