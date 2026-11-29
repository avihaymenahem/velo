//! Per-account IMAP session pool.
//!
//! Before the pool existed, every `imap_*` Tauri command opened a fresh
//! connection (TCP + TLS handshake + login), which costs 1–3s per command on
//! servers like 163/QQ and dominated sync time. The pool keeps at most one
//! warm session per account key and hands it to whoever asks next.
//!
//! Concurrency model: a slot holds `Option<ImapSession>` behind a tokio mutex.
//! `acquire` takes the session out (empty slot ⇒ concurrent callers connect
//! fresh, exactly the old behavior); `release` puts a healthy session back and
//! closes the loser if two tasks raced. Serial callers — the sync engine —
//! always get full reuse.
//!
//! Staleness: servers close idle sessions (RFC 3501 recommends ≥30min but
//! 163/QQ are stricter). Every pooled session is validated with a NOOP (10s
//! timeout) on checkout; dead sessions are replaced with a fresh connection.
//! A removed account can leave one dead session parked in its slot until the
///  process exits — bounded and harmless.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use super::client::{self, ImapSession};
use super::types::ImapConfig;

/// Max wait when validating a pooled session with NOOP before replacing it.
const VALIDATE_TIMEOUT: Duration = Duration::from_secs(10);
/// Best-effort timeout when logging out a session we are discarding.
const LOGOUT_TIMEOUT: Duration = Duration::from_secs(5);

type Slot = Arc<tokio::sync::Mutex<Option<ImapSession>>>;

pub struct ImapPool {
    slots: Mutex<HashMap<String, Slot>>,
}

impl Default for ImapPool {
    fn default() -> Self {
        Self::new()
    }
}

impl ImapPool {
    pub fn new() -> Self {
        Self {
            slots: Mutex::new(HashMap::new()),
        }
    }

    fn slot_for(&self, key: &str) -> Slot {
        let mut slots = self.slots.lock().expect("IMAP pool lock poisoned");
        slots
            .entry(key.to_string())
            .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(None)))
            .clone()
    }
}

fn pool() -> &'static ImapPool {
    static POOL: OnceLock<ImapPool> = OnceLock::new();
    POOL.get_or_init(ImapPool::new)
}

/// Pool key: server identity + login user. Deliberately excludes the
/// password/token so OAuth token refreshes don't orphan healthy sessions
/// (a refreshed token only matters on the next fresh connect).
fn pool_key(config: &ImapConfig) -> String {
    format!("{}:{}/{}", config.host, config.port, config.username)
}

/// Acquire a session for `config`, reusing the pooled one when it is still
/// alive. Falls back to a fresh connect whenever the slot is in use (another
/// concurrent command) or the pooled session fails NOOP validation.
pub async fn acquire(config: &ImapConfig) -> Result<ImapSession, String> {
    let slot = pool().slot_for(&pool_key(config));
    let pooled = {
        let mut guard = slot.lock().await;
        guard.take()
    };
    match pooled {
        Some(mut session) => {
            match tokio::time::timeout(VALIDATE_TIMEOUT, session.noop()).await {
                Ok(Ok(())) => Ok(session),
                _ => {
                    // Stale session: the server closed it while idle, the
                    // network changed, or the machine slept. Replace it.
                    let _ = tokio::time::timeout(LOGOUT_TIMEOUT, session.logout()).await;
                    client::connect(config).await
                }
            }
        }
        None => client::connect(config).await,
    }
}

/// Return a session after use. Healthy sessions go back into the pool;
/// unhealthy ones are logged out and dropped so the next `acquire` reconnects.
pub async fn release(config: &ImapConfig, mut session: ImapSession, healthy: bool) {
    if !healthy {
        let _ = tokio::time::timeout(LOGOUT_TIMEOUT, session.logout()).await;
        return;
    }
    let slot = pool().slot_for(&pool_key(config));
    let mut guard = slot.lock().await;
    if guard.is_none() {
        *guard = Some(session);
        return;
    }
    // A concurrent command's session already claimed the slot — close ours.
    drop(guard);
    let _ = tokio::time::timeout(LOGOUT_TIMEOUT, session.logout()).await;
}
