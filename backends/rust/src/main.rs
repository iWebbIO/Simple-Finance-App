mod auth;
mod db;
mod models;

use std::{
    env,
    net::SocketAddr,
    sync::{Arc, Mutex},
};

use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderMap, HeaderValue, Method, StatusCode},
    routing::{delete, get, post, put},
    Json, Router,
};
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use tower_http::cors::{Any, CorsLayer};
use uuid::Uuid;

use crate::models::{AuthContext, LoginRequest, RegisterRequest, TransactionQuery, User};

const APP_VERSION: &str = "1.0.0";

struct AppState {
    db: Mutex<Connection>,
    jwt_secret: String,
    jwt_expires_hours: i64,
}

type ApiResult = Result<(StatusCode, Json<Value>), (StatusCode, Json<Value>)>;

fn err(status: StatusCode, message: impl Into<String>) -> (StatusCode, Json<Value>) {
    (status, Json(json!({ "error": message.into() })))
}

fn ok(value: Value) -> ApiResult {
    Ok((StatusCode::OK, Json(value)))
}

fn created(value: Value) -> ApiResult {
    Ok((StatusCode::CREATED, Json(value)))
}

fn authenticate(state: &AppState, headers: &HeaderMap) -> Result<AuthContext, (StatusCode, Json<Value>)> {
    let raw = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| err(StatusCode::UNAUTHORIZED, "Missing Authorization header"))?;

    let token = raw
        .strip_prefix("Bearer ")
        .map(str::trim)
        .ok_or_else(|| err(StatusCode::UNAUTHORIZED, "Invalid Authorization header"))?;

    let claims = auth::verify_jwt(token, &state.jwt_secret)
        .map_err(|_| err(StatusCode::UNAUTHORIZED, "Invalid or expired token"))?;

    let conn = state
        .db
        .lock()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database lock error"))?;

    let revoked: Option<i32> = conn
        .query_row(
            "SELECT 1 FROM revoked_tokens WHERE jti = ?1",
            params![claims.jti],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database error"))?;

    if revoked.is_some() {
        return Err(err(StatusCode::UNAUTHORIZED, "Token has been revoked"));
    }

    let user: Option<User> = conn
        .query_row(
            "SELECT id, email, name, created_at FROM users WHERE id = ?1",
            params![claims.sub],
            |row| {
                Ok(User {
                    id: row.get(0)?,
                    email: row.get(1)?,
                    name: row.get(2)?,
                    created_at: row.get(3)?,
                })
            },
        )
        .optional()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database error"))?;

    let user = user.ok_or_else(|| err(StatusCode::UNAUTHORIZED, "User not found"))?;
    Ok(AuthContext {
        user,
        jti: claims.jti,
        exp: claims.exp as i64,
    })
}

async fn health() -> ApiResult {
    ok(json!({
        "status": "ok",
        "backend": "rust",
        "version": APP_VERSION
    }))
}

async fn register(
    State(state): State<Arc<AppState>>,
    Json(body): Json<RegisterRequest>,
) -> ApiResult {
    let email = body.email.trim().to_lowercase();
    let name = body.name.trim().to_string();

    if !email.contains('@') || !email.contains('.') {
        return Err(err(StatusCode::BAD_REQUEST, "Please enter a valid email address"));
    }
    if body.password.len() < 8 {
        return Err(err(StatusCode::BAD_REQUEST, "Password must be at least 8 characters"));
    }
    if name.is_empty() {
        return Err(err(StatusCode::BAD_REQUEST, "Name is required"));
    }

    let pw_hash = auth::hash_password(&body.password)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to hash password"))?;

    let user = User {
        id: format!("usr-{}", &Uuid::new_v4().simple().to_string()[..12]),
        email: email.clone(),
        name,
        created_at: db::utc_now_iso(),
    };

    {
        let conn = state
            .db
            .lock()
            .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database lock error"))?;

        let exists: Option<i32> = conn
            .query_row(
                "SELECT 1 FROM users WHERE email = ?1",
                params![email],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database error"))?;

        if exists.is_some() {
            return Err(err(
                StatusCode::CONFLICT,
                "An account with this email already exists",
            ));
        }

        conn.execute(
            "INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![user.id, user.email, user.name, pw_hash, user.created_at],
        )
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to create user"))?;
    }

    let token = auth::create_jwt(&user, &state.jwt_secret, state.jwt_expires_hours)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to create token"))?;

    created(json!({ "user": user, "token": token }))
}

async fn login(State(state): State<Arc<AppState>>, Json(body): Json<LoginRequest>) -> ApiResult {
    let email = body.email.trim().to_lowercase();

    let row: Option<(User, String)> = {
        let conn = state
            .db
            .lock()
            .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database lock error"))?;

        conn.query_row(
            "SELECT id, email, name, created_at, password_hash FROM users WHERE email = ?1",
            params![email],
            |row| {
                Ok((
                    User {
                        id: row.get(0)?,
                        email: row.get(1)?,
                        name: row.get(2)?,
                        created_at: row.get(3)?,
                    },
                    row.get(4)?,
                ))
            },
        )
        .optional()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database error"))?
    };

    let Some((user, pw_hash)) = row else {
        return Err(err(StatusCode::UNAUTHORIZED, "Invalid email or password"));
    };

    if !auth::verify_password(&body.password, &pw_hash) {
        return Err(err(StatusCode::UNAUTHORIZED, "Invalid email or password"));
    }

    let token = auth::create_jwt(&user, &state.jwt_secret, state.jwt_expires_hours)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to create token"))?;

    ok(json!({ "user": user, "token": token }))
}

async fn me(State(state): State<Arc<AppState>>, headers: HeaderMap) -> ApiResult {
    let ctx = authenticate(&state, &headers)?;
    ok(json!({ "user": ctx.user }))
}

async fn logout(State(state): State<Arc<AppState>>, headers: HeaderMap) -> ApiResult {
    let ctx = authenticate(&state, &headers)?;
    let conn = state
        .db
        .lock()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database lock error"))?;
    let _ = conn.execute(
        "DELETE FROM revoked_tokens WHERE expires_at < ?1",
        params![Utc::now().timestamp()],
    );
    let _ = conn.execute(
        "INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?1, ?2)",
        params![ctx.jti, ctx.exp],
    );
    ok(json!({ "ok": true }))
}

async fn get_ledger(State(state): State<Arc<AppState>>, headers: HeaderMap) -> ApiResult {
    let ctx = authenticate(&state, &headers)?;
    let conn = state
        .db
        .lock()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database lock error"))?;
    let ledger = db::load_ledger(&conn, &ctx.user.id)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to load ledger"))?;
    ok(json!({ "ledger": ledger }))
}

async fn put_ledger(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(mut payload): Json<Value>,
) -> ApiResult {
    let ctx = authenticate(&state, &headers)?;
    let Some(obj) = payload.as_object() else {
        return Err(err(StatusCode::BAD_REQUEST, "Ledger payload must be a JSON object"));
    };
    for key in ["version", "settings", "accounts", "transactions", "recurring"] {
        if !obj.contains_key(key) {
            return Err(err(
                StatusCode::BAD_REQUEST,
                format!("Missing required ledger field: {key}"),
            ));
        }
    }

    let conn = state
        .db
        .lock()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database lock error"))?;
    let updated_at = db::save_ledger(&conn, &ctx.user.id, &mut payload)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to save ledger"))?;
    ok(json!({ "ok": true, "updatedAt": updated_at }))
}

async fn list_accounts(State(state): State<Arc<AppState>>, headers: HeaderMap) -> ApiResult {
    let ctx = authenticate(&state, &headers)?;
    let conn = state
        .db
        .lock()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database lock error"))?;
    let ledger = db::load_or_init_ledger(&conn, &ctx.user.id)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to load ledger"))?;
    ok(json!({ "accounts": ledger.get("accounts").cloned().unwrap_or(json!([])) }))
}

async fn create_account(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(payload): Json<Value>,
) -> ApiResult {
    let ctx = authenticate(&state, &headers)?;
    let name = payload
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if name.is_empty() {
        return Err(err(StatusCode::BAD_REQUEST, "Account name is required"));
    }

    let id = payload
        .get("id")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("acc-{}", &Uuid::new_v4().simple().to_string()[..8]));

    let account = json!({
        "id": id,
        "name": name,
        "note": payload.get("note").and_then(Value::as_str).unwrap_or("").trim(),
        "openingBalance": payload.get("openingBalance").and_then(Value::as_f64).unwrap_or(0.0),
        "createdAt": payload.get("createdAt").and_then(Value::as_str).map(str::to_string).unwrap_or_else(db::utc_now_iso),
    });

    let conn = state
        .db
        .lock()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database lock error"))?;
    let mut ledger = db::load_or_init_ledger(&conn, &ctx.user.id)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to load ledger"))?;

    let accounts = ledger["accounts"].as_array_mut().unwrap();
    accounts.retain(|a| a.get("id").and_then(Value::as_str) != Some(id.as_str()));
    accounts.push(account.clone());

    db::save_ledger(&conn, &ctx.user.id, &mut ledger)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to save account"))?;
    created(json!({ "account": account }))
}

async fn delete_account(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(account_id): Path<String>,
) -> ApiResult {
    let ctx = authenticate(&state, &headers)?;
    let conn = state
        .db
        .lock()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database lock error"))?;
    let mut ledger = db::load_or_init_ledger(&conn, &ctx.user.id)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to load ledger"))?;

    let accounts = ledger["accounts"].as_array_mut().unwrap();
    let before = accounts.len();
    accounts.retain(|a| a.get("id").and_then(Value::as_str) != Some(account_id.as_str()));
    if accounts.len() == before {
        return Err(err(StatusCode::NOT_FOUND, "Account not found"));
    }

    db::save_ledger(&conn, &ctx.user.id, &mut ledger)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to save ledger"))?;
    ok(json!({ "ok": true }))
}

async fn list_transactions(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(q): Query<TransactionQuery>,
) -> ApiResult {
    let ctx = authenticate(&state, &headers)?;
    let conn = state
        .db
        .lock()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database lock error"))?;
    let ledger = db::load_or_init_ledger(&conn, &ctx.user.id)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to load ledger"))?;

    let filtered: Vec<Value> = ledger["transactions"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter(|t| {
            if let Some(ref ty) = q.tx_type {
                if t.get("type").and_then(Value::as_str) != Some(ty.as_str()) {
                    return false;
                }
            }
            if let Some(ref acc) = q.account_id {
                let primary = t.get("accountId").and_then(Value::as_str) == Some(acc.as_str());
                let dest = t.get("toAccountId").and_then(Value::as_str) == Some(acc.as_str());
                if !primary && !dest {
                    return false;
                }
            }
            true
        })
        .collect();

    ok(json!({ "transactions": filtered }))
}

async fn create_transaction(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(payload): Json<Value>,
) -> ApiResult {
    let ctx = authenticate(&state, &headers)?;
    let tx_type = payload.get("type").and_then(Value::as_str).unwrap_or("");
    if !matches!(tx_type, "in" | "out" | "transfer") {
        return Err(err(
            StatusCode::BAD_REQUEST,
            "type must be 'in', 'out', or 'transfer'",
        ));
    }
    let amount = payload.get("amount").and_then(Value::as_f64).unwrap_or(0.0);
    if amount <= 0.0 {
        return Err(err(StatusCode::BAD_REQUEST, "amount must be greater than 0"));
    }
    let desc = payload
        .get("description")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if desc.is_empty() {
        return Err(err(StatusCode::BAD_REQUEST, "description is required"));
    }

    let id = payload
        .get("id")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("tx-{}", &Uuid::new_v4().simple().to_string()[..8]));

    let mut tx = json!({
        "id": id,
        "date": payload.get("date").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| Utc::now().format("%Y-%m-%d").to_string()),
        "type": tx_type,
        "amount": (amount * 100.0).round() / 100.0,
        "description": desc,
        "category": payload.get("category").and_then(Value::as_str).unwrap_or(if tx_type == "transfer" { "Transfer" } else { "General" }),
        "accountId": payload.get("accountId").and_then(Value::as_str).unwrap_or(""),
        "note": payload.get("note").and_then(Value::as_str).unwrap_or(""),
        "createdAt": payload.get("createdAt").and_then(Value::as_str).map(str::to_string).unwrap_or_else(db::utc_now_iso),
    });
    if let Some(to_acc) = payload.get("toAccountId").and_then(Value::as_str).filter(|s| !s.is_empty()) {
        tx["toAccountId"] = Value::String(to_acc.to_string());
    }

    let conn = state
        .db
        .lock()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database lock error"))?;
    let mut ledger = db::load_or_init_ledger(&conn, &ctx.user.id)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to load ledger"))?;

    let txs = ledger["transactions"].as_array_mut().unwrap();
    txs.insert(0, tx.clone());

    db::save_ledger(&conn, &ctx.user.id, &mut ledger)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to save transaction"))?;
    created(json!({ "transaction": tx }))
}

async fn update_transaction(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(tx_id): Path<String>,
    Json(payload): Json<Value>,
) -> ApiResult {
    let ctx = authenticate(&state, &headers)?;
    let Some(updates) = payload.as_object() else {
        return Err(err(StatusCode::BAD_REQUEST, "Payload must be a JSON object"));
    };

    let conn = state
        .db
        .lock()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database lock error"))?;
    let mut ledger = db::load_or_init_ledger(&conn, &ctx.user.id)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to load ledger"))?;

    let txs = ledger["transactions"].as_array_mut().unwrap();
    let mut updated: Option<Value> = None;
    for tx in txs.iter_mut() {
        if tx.get("id").and_then(Value::as_str) == Some(tx_id.as_str()) {
            if let Some(obj) = tx.as_object_mut() {
                for (k, v) in updates {
                    obj.insert(k.clone(), v.clone());
                }
                obj.insert("id".to_string(), Value::String(tx_id.clone()));
            }
            updated = Some(tx.clone());
            break;
        }
    }

    let Some(updated) = updated else {
        return Err(err(StatusCode::NOT_FOUND, "Transaction not found"));
    };

    db::save_ledger(&conn, &ctx.user.id, &mut ledger)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to save transaction"))?;
    ok(json!({ "transaction": updated }))
}

async fn delete_transaction(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(tx_id): Path<String>,
) -> ApiResult {
    let ctx = authenticate(&state, &headers)?;
    let conn = state
        .db
        .lock()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database lock error"))?;
    let mut ledger = db::load_or_init_ledger(&conn, &ctx.user.id)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to load ledger"))?;

    let txs = ledger["transactions"].as_array_mut().unwrap();
    let before = txs.len();
    txs.retain(|t| t.get("id").and_then(Value::as_str) != Some(tx_id.as_str()));
    if txs.len() == before {
        return Err(err(StatusCode::NOT_FOUND, "Transaction not found"));
    }

    db::save_ledger(&conn, &ctx.user.id, &mut ledger)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to save ledger"))?;
    ok(json!({ "ok": true }))
}

async fn list_recurring(State(state): State<Arc<AppState>>, headers: HeaderMap) -> ApiResult {
    let ctx = authenticate(&state, &headers)?;
    let conn = state
        .db
        .lock()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database lock error"))?;
    let ledger = db::load_or_init_ledger(&conn, &ctx.user.id)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to load ledger"))?;
    ok(json!({ "recurring": ledger.get("recurring").cloned().unwrap_or(json!([])) }))
}

async fn create_recurring(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(payload): Json<Value>,
) -> ApiResult {
    let ctx = authenticate(&state, &headers)?;
    let rec_type = payload.get("type").and_then(Value::as_str).unwrap_or("");
    if !matches!(rec_type, "in" | "out") {
        return Err(err(StatusCode::BAD_REQUEST, "type must be 'in' or 'out'"));
    }
    let id = payload
        .get("id")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("rec-{}", &Uuid::new_v4().simple().to_string()[..8]));
    let amount = payload.get("amount").and_then(Value::as_f64).unwrap_or(0.0);
    let day = payload
        .get("dayOfMonth")
        .and_then(Value::as_i64)
        .unwrap_or(1)
        .clamp(1, 28);

    let mut item = json!({
        "id": id,
        "type": rec_type,
        "amount": (amount * 100.0).round() / 100.0,
        "description": payload.get("description").and_then(Value::as_str).unwrap_or("").trim(),
        "category": payload.get("category").and_then(Value::as_str).unwrap_or("General"),
        "accountId": payload.get("accountId").and_then(Value::as_str).unwrap_or(""),
        "dayOfMonth": day,
    });
    if let Some(lm) = payload.get("lastLoggedMonth").and_then(Value::as_str).filter(|s| !s.is_empty()) {
        item["lastLoggedMonth"] = Value::String(lm.to_string());
    }

    let conn = state
        .db
        .lock()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database lock error"))?;
    let mut ledger = db::load_or_init_ledger(&conn, &ctx.user.id)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to load ledger"))?;

    ledger["recurring"].as_array_mut().unwrap().push(item.clone());
    db::save_ledger(&conn, &ctx.user.id, &mut ledger)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to save recurring item"))?;
    created(json!({ "item": item }))
}

async fn delete_recurring(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(item_id): Path<String>,
) -> ApiResult {
    let ctx = authenticate(&state, &headers)?;
    let conn = state
        .db
        .lock()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Database lock error"))?;
    let mut ledger = db::load_or_init_ledger(&conn, &ctx.user.id)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to load ledger"))?;

    let items = ledger["recurring"].as_array_mut().unwrap();
    let before = items.len();
    items.retain(|r| r.get("id").and_then(Value::as_str) != Some(item_id.as_str()));
    if items.len() == before {
        return Err(err(StatusCode::NOT_FOUND, "Recurring item not found"));
    }

    db::save_ledger(&conn, &ctx.user.id, &mut ledger)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "Failed to save ledger"))?;
    ok(json!({ "ok": true }))
}

#[tokio::main]
async fn main() {
    let port: u16 = env::var("PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8080);
    let db_path = env::var("DATABASE_PATH").unwrap_or_else(|_| "./flatledger.db".to_string());
    let jwt_secret =
        env::var("JWT_SECRET").unwrap_or_else(|_| "flatledger-dev-secret-change-in-production".to_string());
    let jwt_expires_hours: i64 = env::var("JWT_EXPIRES_HOURS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(168);
    let cors_origin = env::var("CORS_ORIGIN").unwrap_or_else(|_| "*".to_string());

    let conn = db::open_db(&db_path).expect("failed to initialize SQLite database");
    let state = Arc::new(AppState {
        db: Mutex::new(conn),
        jwt_secret,
        jwt_expires_hours,
    });

    let cors = if cors_origin.trim() == "*" {
        CorsLayer::new().allow_origin(Any)
    } else {
        let origin = HeaderValue::from_str(cors_origin.trim()).expect("invalid CORS_ORIGIN");
        CorsLayer::new().allow_origin(origin)
    }
    .allow_methods([
        Method::GET,
        Method::POST,
        Method::PUT,
        Method::DELETE,
        Method::OPTIONS,
    ])
    .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE]);

    let app = Router::new()
        .route("/api/health", get(health))
        .route("/api/auth/register", post(register))
        .route("/api/auth/login", post(login))
        .route("/api/auth/me", get(me))
        .route("/api/auth/logout", post(logout))
        .route("/api/ledger", get(get_ledger).put(put_ledger))
        .route("/api/accounts", get(list_accounts).post(create_account))
        .route("/api/accounts/:id", delete(delete_account))
        .route("/api/transactions", get(list_transactions).post(create_transaction))
        .route(
            "/api/transactions/:id",
            put(update_transaction).delete(delete_transaction),
        )
        .route("/api/recurring", get(list_recurring).post(create_recurring))
        .route("/api/recurring/:id", delete(delete_recurring))
        .layer(cors)
        .with_state(state);

    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    println!("FlatLedger Rust backend listening on http://{addr} (db: {db_path})");
    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
