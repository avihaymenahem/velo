//! Custom SQLite layer: a single-writer + multi-reader pool built directly on
//! sqlx and exposed to the frontend as Tauri commands.
//!
//! This replaces `tauri-plugin-sql` so that we control the connection PRAGMAs
//! (`journal_mode=WAL`, `synchronous=NORMAL`, `busy_timeout`) and can offer
//! *real*, connection-pinned transactions. The previous plugin pooled up to 10
//! connections and left `journal_mode` at SQLite's default (DELETE), which made
//! readers/writers mutually exclusive and turned normal concurrency into
//! `SQLITE_BUSY` ("database is locked") errors under sync load.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value as JsonValue;
use sqlx::pool::PoolConnection;
use sqlx::sqlite::{
    SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous, SqliteValueRef,
};
use sqlx::{Column, Row, Sqlite, SqlitePool, TypeInfo, Value, ValueRef};
use tauri::{Manager, State};

/// A transaction that has not been touched for this long is rolled back and its
/// writer connection returned to the pool, so a dropped/stuck frontend call can
/// never wedge the single writer forever.
const IDLE_TX_TIMEOUT: Duration = Duration::from_secs(60);

/// A single SQL statement may run for at most this long. Without it, one stalled
/// statement (or a dropped frontend call awaiting it) can pin the single writer
/// connection forever and block every other write.
const STMT_TIMEOUT: Duration = Duration::from_secs(30);

pub struct DbState {
    /// Exactly one connection: all writes (and write transactions) serialise
    /// through it. WAL lets readers proceed concurrently on the reader pool.
    writer: SqlitePool,
    /// A small pool of read-only connections for `db_select`.
    reader: SqlitePool,
    tx_seq: AtomicU64,
    /// Open transactions, keyed by an opaque id handed to the frontend. Each
    /// entry pins one writer connection for the lifetime of the transaction.
    txns: tokio::sync::Mutex<HashMap<u64, TxEntry>>,
}

struct TxEntry {
    conn: PoolConnection<Sqlite>,
    last_used: Instant,
}

/// Mirrors the `{ rowsAffected, lastInsertId }` shape the old plugin returned.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecuteResult {
    pub rows_affected: u64,
    pub last_insert_id: i64,
}

/// Build both pools. Must run inside Tauri's async runtime (see `lib.rs`, which
/// calls it from `setup` via `tauri::async_runtime::block_on`).
pub fn init(app: &tauri::AppHandle) -> Result<DbState, Box<dyn std::error::Error>> {
    let dir = app.path().app_config_dir()?;
    std::fs::create_dir_all(&dir)?;
    let path = dir.join("velo.db");
    log::info!("sqlite database at {}", path.display());

    let opts = SqliteConnectOptions::new()
        .filename(&path)
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .synchronous(SqliteSynchronous::Normal)
        .busy_timeout(Duration::from_secs(10))
        .foreign_keys(true);

    let writer = tauri::async_runtime::block_on(
        SqlitePoolOptions::new()
            .max_connections(1)
            .acquire_timeout(Duration::from_secs(30))
            .connect_with(opts.clone()),
    )?;
    let reader = tauri::async_runtime::block_on(
        SqlitePoolOptions::new()
            .max_connections(3)
            .connect_with(opts),
    )?;

    Ok(DbState {
        writer,
        reader,
        tx_seq: AtomicU64::new(0),
        txns: tokio::sync::Mutex::new(HashMap::new()),
    })
}

/// Bind JSON params the same way tauri-plugin-sql did: null → NULL,
/// string → TEXT, number → REAL, anything else → its JSON text representation.
fn build_query<'q>(
    sql: &'q str,
    params: &[JsonValue],
) -> sqlx::query::Query<'q, Sqlite, sqlx::sqlite::SqliteArguments<'q>> {
    let mut q = sqlx::query(sql);
    for p in params {
        q = if p.is_null() {
            q.bind(Option::<String>::None)
        } else if let Some(s) = p.as_str() {
            q.bind(s.to_string())
        } else if let Some(n) = p.as_f64() {
            q.bind(n)
        } else {
            q.bind(p.to_string())
        };
    }
    q
}

/// Decode one SQLite value to JSON, mirroring the plugin's `decode::sqlite`.
fn sqlite_value_to_json(v: SqliteValueRef<'_>) -> JsonValue {
    if v.is_null() {
        return JsonValue::Null;
    }
    match v.type_info().name() {
        "TEXT" => v
            .to_owned()
            .try_decode::<String>()
            .map(JsonValue::String)
            .unwrap_or(JsonValue::Null),
        "REAL" => v
            .to_owned()
            .try_decode::<f64>()
            .map(JsonValue::from)
            .unwrap_or(JsonValue::Null),
        "INTEGER" | "NUMERIC" => v
            .to_owned()
            .try_decode::<i64>()
            .map(|n| JsonValue::Number(n.into()))
            .unwrap_or(JsonValue::Null),
        "BOOLEAN" => v
            .to_owned()
            .try_decode::<bool>()
            .map(JsonValue::Bool)
            .unwrap_or(JsonValue::Null),
        "BLOB" => match v.to_owned().try_decode::<Vec<u8>>() {
            Ok(bytes) => JsonValue::Array(
                bytes
                    .into_iter()
                    .map(|b| JsonValue::Number(b.into()))
                    .collect(),
            ),
            Err(_) => JsonValue::Null,
        },
        _ => JsonValue::Null,
    }
}

fn row_to_json(row: sqlx::sqlite::SqliteRow) -> JsonValue {
    let mut map = serde_json::Map::new();
    for (i, col) in row.columns().iter().enumerate() {
        let value = row
            .try_get_raw(i)
            .map(sqlite_value_to_json)
            .unwrap_or(JsonValue::Null);
        map.insert(col.name().to_string(), value);
    }
    JsonValue::Object(map)
}

/// Roll back transactions that have been idle past `IDLE_TX_TIMEOUT`.
pub(crate) async fn sweep_stale(state: &DbState) {
    let mut map = state.txns.lock().await;
    let now = Instant::now();
    let stale: Vec<u64> = map
        .iter()
        .filter(|(_, e)| now.duration_since(e.last_used) > IDLE_TX_TIMEOUT)
        .map(|(id, _)| *id)
        .collect();
    for id in stale {
        if let Some(mut entry) = map.remove(&id) {
            let _ = sqlx::query("ROLLBACK").execute(&mut *entry.conn).await;
            log::warn!("rolled back idle db transaction {id}");
        }
    }
}

#[tauri::command]
pub async fn db_select(
    state: State<'_, DbState>,
    query: String,
    params: Option<Vec<JsonValue>>,
) -> Result<Vec<JsonValue>, String> {
    let params = params.unwrap_or_default();
    let rows = build_query(&query, &params)
        .fetch_all(&state.reader)
        .await
        .map_err(|e| e.to_string())?;
    Ok(rows.into_iter().map(row_to_json).collect())
}

#[tauri::command]
pub async fn db_execute(
    state: State<'_, DbState>,
    query: String,
    params: Option<Vec<JsonValue>>,
) -> Result<ExecuteResult, String> {
    let params = params.unwrap_or_default();
    // Reclaim any transaction a dropped/hung frontend call left pinned on the
    // single writer connection, so an autocommit write can never wedge forever.
    sweep_stale(&state).await;
    let mut conn = state.writer.acquire().await.map_err(|e| e.to_string())?;
    let res = match tokio::time::timeout(
        STMT_TIMEOUT,
        build_query(&query, &params).execute(&mut *conn),
    )
    .await
    {
        Ok(r) => r.map_err(|e| e.to_string())?,
        Err(_) => {
            // Statement ran too long; drop the connection back to the pool
            // instead of pinning the writer forever.
            drop(conn);
            return Err("database statement timed out".to_string());
        }
    };
    Ok(ExecuteResult {
        rows_affected: res.rows_affected(),
        last_insert_id: res.last_insert_rowid(),
    })
}

#[tauri::command]
pub async fn db_transaction_begin(state: State<'_, DbState>) -> Result<u64, String> {
    sweep_stale(&state).await;
    let mut conn = state.writer.acquire().await.map_err(|e| e.to_string())?;
    sqlx::query("BEGIN IMMEDIATE")
        .execute(&mut *conn)
        .await
        .map_err(|e| e.to_string())?;
    let id = state.tx_seq.fetch_add(1, Ordering::SeqCst) + 1;
    state.txns.lock().await.insert(
        id,
        TxEntry {
            conn,
            last_used: Instant::now(),
        },
    );
    Ok(id)
}

#[tauri::command]
pub async fn db_transaction_execute(
    state: State<'_, DbState>,
    tx_id: u64,
    query: String,
    params: Option<Vec<JsonValue>>,
) -> Result<ExecuteResult, String> {
    let params = params.unwrap_or_default();
    // Take the entry out of the map while we await the DB, so a stalled statement
    // can never hold the `txns` mutex (which would block the sweeper and every
    // new `db_transaction_begin`). We re-insert it afterwards.
    let mut entry = {
        let mut map = state.txns.lock().await;
        map.remove(&tx_id)
            .ok_or_else(|| format!("unknown transaction {tx_id}"))?
    };
    entry.last_used = Instant::now();
    let outcome = tokio::time::timeout(
        STMT_TIMEOUT,
        build_query(&query, &params).execute(&mut *entry.conn),
    )
    .await;
    match outcome {
        Ok(Ok(res)) => {
            state.txns.lock().await.insert(tx_id, entry);
            Ok(ExecuteResult {
                rows_affected: res.rows_affected(),
                last_insert_id: res.last_insert_rowid(),
            })
        }
        Ok(Err(e)) => {
            // Statement failed but the transaction is still open; hand it back so
            // the frontend can roll it back normally.
            state.txns.lock().await.insert(tx_id, entry);
            Err(e.to_string())
        }
        Err(_) => {
            // Timed out: the connection state is unknown. Roll back and drop it so
            // the single writer is freed instead of being pinned forever.
            let _ = tokio::time::timeout(
                STMT_TIMEOUT,
                sqlx::query("ROLLBACK").execute(&mut *entry.conn),
            )
            .await;
            Err(format!("transaction statement timed out (tx {tx_id})"))
        }
    }
}

#[tauri::command]
pub async fn db_transaction_select(
    state: State<'_, DbState>,
    tx_id: u64,
    query: String,
    params: Option<Vec<JsonValue>>,
) -> Result<Vec<JsonValue>, String> {
    let params = params.unwrap_or_default();
    // Same rationale as `db_transaction_execute`: release the map lock across the
    // await and time-bound the statement.
    let mut entry = {
        let mut map = state.txns.lock().await;
        map.remove(&tx_id)
            .ok_or_else(|| format!("unknown transaction {tx_id}"))?
    };
    entry.last_used = Instant::now();
    let outcome = tokio::time::timeout(
        STMT_TIMEOUT,
        build_query(&query, &params).fetch_all(&mut *entry.conn),
    )
    .await;
    match outcome {
        Ok(Ok(rows)) => {
            state.txns.lock().await.insert(tx_id, entry);
            Ok(rows.into_iter().map(row_to_json).collect())
        }
        Ok(Err(e)) => {
            state.txns.lock().await.insert(tx_id, entry);
            Err(e.to_string())
        }
        Err(_) => {
            let _ = tokio::time::timeout(
                STMT_TIMEOUT,
                sqlx::query("ROLLBACK").execute(&mut *entry.conn),
            )
            .await;
            Err(format!("transaction statement timed out (tx {tx_id})"))
        }
    }
}

#[tauri::command]
pub async fn db_transaction_commit(state: State<'_, DbState>, tx_id: u64) -> Result<(), String> {
    let mut entry = state
        .txns
        .lock()
        .await
        .remove(&tx_id)
        .ok_or_else(|| format!("unknown transaction {tx_id}"))?;
    if let Err(e) = sqlx::query("COMMIT").execute(&mut *entry.conn).await {
        // Best-effort cleanup so a failed COMMIT doesn't leave the connection
        // mid-transaction when it returns to the pool.
        let _ = sqlx::query("ROLLBACK").execute(&mut *entry.conn).await;
        return Err(e.to_string());
    }
    Ok(())
}

#[tauri::command]
pub async fn db_transaction_rollback(state: State<'_, DbState>, tx_id: u64) -> Result<(), String> {
    let mut entry = state
        .txns
        .lock()
        .await
        .remove(&tx_id)
        .ok_or_else(|| format!("unknown transaction {tx_id}"))?;
    let _ = sqlx::query("ROLLBACK").execute(&mut *entry.conn).await;
    Ok(())
}
