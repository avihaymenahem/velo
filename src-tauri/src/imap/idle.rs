//! IMAP IDLE watcher (RFC 2177).
//!
//! One independent connection per watched mailbox. The connection lives outside
//! the shared `ImapPool` because an IDLE session cannot serve other commands
//! while it is idling. When the server reports new data we emit a Tauri event
//! and let the frontend run the existing delta-sync path — this module never
//! fetches messages itself.
//!
//! Reconnections: servers drop idle connections (sleep, network change, login
//! timeout). We reconnect with exponential backoff and re-issue IDLE every 25
//! minutes as RFC 2177 recommends (terminate and re-enter before ~29 min).

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

use async_imap::extensions::idle::IdleResponse;
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use super::client;
use super::types::ImapConfig;

/// Re-issue IDLE before the server's inactivity timeout (~29 min per RFC 2177).
const IDLE_REISSUE_INTERVAL: Duration = Duration::from_secs(25 * 60);
const SELECT_TIMEOUT: Duration = Duration::from_secs(30);
const INITIAL_BACKOFF: Duration = Duration::from_secs(1);
const MAX_BACKOFF: Duration = Duration::from_secs(60);

/// Payload emitted to the frontend when the watched mailbox changes.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NewMailEvent {
    pub account_id: String,
    pub mailbox: String,
}

/// Registry of running watcher tasks, keyed by account id.
pub struct Watchers(pub Mutex<HashMap<String, tauri::async_runtime::JoinHandle<()>>>);

impl Default for Watchers {
    fn default() -> Self {
        Self(Mutex::new(HashMap::new()))
    }
}

/// Spawn a watcher task for one account + mailbox.
pub fn spawn_watch(
    app: AppHandle,
    account_id: String,
    config: ImapConfig,
    mailbox: String,
) -> tauri::async_runtime::JoinHandle<()> {
    tauri::async_runtime::spawn(async move {
        watch_loop(app, account_id, config, mailbox).await;
    })
}

async fn watch_loop(app: AppHandle, account_id: String, config: ImapConfig, mailbox: String) {
    let mut backoff = INITIAL_BACKOFF;
    loop {
        match run_idle_session(&app, &account_id, &config, &mailbox).await {
            // Return only when the server cannot do IDLE; polling remains active.
            Err(err) if err == NO_IDLE => {
                log::warn!(
                    "IMAP server for {account_id} does not support IDLE; watcher stopped, falling back to polling"
                );
                return;
            }
            Ok(()) => {
                log::info!("IMAP IDLE watcher for {account_id}/{mailbox} stopped");
                return;
            }
            Err(err) => {
                log::warn!(
                    "IMAP IDLE watcher for {account_id}/{mailbox} failed: {err}; reconnecting in {:?}",
                    backoff
                );
                tokio::time::sleep(backoff).await;
                backoff = std::cmp::min(backoff * 2, MAX_BACKOFF);
            }
        }
    }
}

const NO_IDLE: &str = "NO_IDLE";

/// Connect, verify IDLE support, then idle forever (re-issuing periodically).
async fn run_idle_session(
    app: &AppHandle,
    account_id: &str,
    config: &ImapConfig,
    mailbox: &str,
) -> Result<(), String> {
    let mut session = client::connect(config).await?;

    let caps = session
        .capabilities()
        .await
        .map_err(|e| format!("CAPABILITY failed: {e}"))?;
    if !caps.has_str("IDLE") {
        return Err(NO_IDLE.to_string());
    }

    tokio::time::timeout(SELECT_TIMEOUT, session.select(mailbox))
        .await
        .map_err(|_| format!("SELECT {mailbox} timed out"))?
        .map_err(|e| format!("SELECT {mailbox} failed: {e}"))?;

    loop {
        let mut handle = session.idle();
        handle
            .init()
            .await
            .map_err(|e| format!("IDLE init failed: {e}"))?;

        let (wait_fut, _stop) = handle.wait_with_timeout(IDLE_REISSUE_INTERVAL);
        let outcome = wait_fut
            .await
            .map_err(|e| format!("IDLE wait failed: {e}"))?;

        // Always terminate IDLE (DONE) before touching the session again.
        session = handle
            .done()
            .await
            .map_err(|e| format!("IDLE done failed: {e}"))?;

        match outcome {
            IdleResponse::NewData(_) => {
                log::debug!("IMAP IDLE: change in {account_id}/{mailbox}");
                let _ = app.emit(
                    "imap-new-mail",
                    NewMailEvent {
                        account_id: account_id.to_string(),
                        mailbox: mailbox.to_string(),
                    },
                );
            }
            IdleResponse::Timeout => {
                // No traffic within the interval — re-issue IDLE to stay alive.
                log::trace!("IMAP IDLE keepalive re-issue for {account_id}/{mailbox}");
            }
            IdleResponse::ManualInterrupt => {}
        }
    }
}
