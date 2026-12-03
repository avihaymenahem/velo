import { getGmailClient } from "./tokenManager";
import { initialSync, deltaSync, type SyncProgress } from "./sync";
import { getAccount, clearAccountHistoryId } from "../db/accounts";
import { getSetting } from "../db/settings";
import { getThreadCountForAccount, deleteAllThreadsForAccount } from "../db/threads";
import { deleteAllMessagesForAccount } from "../db/messages";
import { imapInitialSync, imapDeltaSync } from "../imap/imapSync";
import { buildImapConfig } from "../imap/imapConfigBuilder";
import { imapStartWatch, imapStopWatch } from "../imap/tauriCommands";
import { clearAllFolderSyncStates } from "../db/folderSyncState";
import { ensureFreshToken } from "../oauth/oauthTokenManager";
import { hasCalendarSupport, getCalendarProvider } from "../calendar/providerFactory";
import { pruneMissingCalendars } from "../calendar/calendarActions";
import { getVisibleCalendars, upsertCalendar, updateCalendarSyncToken } from "../db/calendars";
import { upsertCalendarEvent, deleteEventByRemoteId } from "../db/calendarEvents";

const SYNC_INTERVAL_MS = 60_000; // 60 seconds — delta syncs are lightweight (single API call when idle)

/** Map IMAP sync phases to the SyncProgress phases the UI understands. */
function mapImapPhase(phase: string): "labels" | "folders" | "threads" | "messages" | "checking" | "done" {
  if (phase === "folders") return "folders";
  if (phase === "threading" || phase === "storing_threads") return "threads";
  if (phase === "messages") return "messages";
  if (phase === "checking") return "checking";
  if (phase === "done") return "done";
  return phase as "labels" | "folders" | "threads" | "messages" | "checking" | "done";
}

let syncTimer: ReturnType<typeof setInterval> | null = null;
let syncPromise: Promise<void> | null = null;
let pendingAccountIds: string[] | null = null;
// Accounts in the active run. Used to drop duplicate re-queues of an account
// that is already syncing (the 60s timer would otherwise restart a long
// initial sync on every tick).
let activeAccountIds = new Set<string>();

export type SyncStatusCallback = (
  accountId: string,
  status: "syncing" | "done" | "error",
  progress?: SyncProgress,
  error?: string,
) => void;

let statusCallback: SyncStatusCallback | null = null;

export function onSyncStatus(cb: SyncStatusCallback): () => void {
  statusCallback = cb;
  return () => {
    statusCallback = null;
  };
}

/**
 * Run a sync for a single Gmail API account (initial or delta).
 */
async function syncGmailAccount(accountId: string): Promise<void> {
  const client = await getGmailClient(accountId);
  const account = await getAccount(accountId);

  if (!account) {
    throw new Error("Account not found");
  }

  // Per-account range wins; a null value follows the global window.
  const syncPeriodStr = await getSetting("sync_period_days");
  const globalSyncDays = parseInt(syncPeriodStr ?? "90", 10) || 90;
  const syncDays = account.sync_period_days ?? globalSyncDays;

  if (account.history_id) {
    // Delta sync
    try {
      await deltaSync(client, accountId, account.history_id, (progress) => {
        statusCallback?.(accountId, "syncing", progress);
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err ?? "");
      if (message === "HISTORY_EXPIRED") {
        // Fallback to full sync
        await initialSync(client, accountId, syncDays, (progress) => {
          statusCallback?.(accountId, "syncing", progress);
        });
      } else {
        throw err;
      }
    }
  } else {
    // First time — full initial sync
    await initialSync(client, accountId, syncDays, (progress) => {
      statusCallback?.(accountId, "syncing", progress);
    });
  }
}

/**
 * Run a sync for a single IMAP account (initial or delta).
 */
async function syncImapAccount(accountId: string): Promise<void> {
  const account = await getAccount(accountId);

  if (!account) {
    throw new Error("Account not found");
  }

  // Refresh OAuth2 token before syncing (if applicable)
  if (account.auth_method === "oauth2") {
    await ensureFreshToken(account);
  }

  // Per-account range wins; a null value follows the global window.
  const syncPeriodStr = await getSetting("sync_period_days");
  const globalSyncDays = parseInt(syncPeriodStr ?? "90", 10) || 90;
  const syncDays = account.sync_period_days ?? globalSyncDays;

  if (account.history_id) {
    // Delta sync — IMAP uses folder-level UID tracking
    const result = await imapDeltaSync(accountId, syncDays, (progress) => {
      statusCallback?.(accountId, "syncing", {
        phase: mapImapPhase(progress.phase),
        current: progress.current,
        total: progress.total,
        fraction: progress.fraction,
      });
    });

    // Recovery: if delta sync found nothing new but the DB has no threads,
    // the previous initial sync likely failed or stored data incorrectly.
    // Force a full re-sync to recover.
    if (result.messages.length === 0) {
      const threadCount = await getThreadCountForAccount(accountId);
      if (threadCount === 0) {
        console.warn(`[syncManager] IMAP delta sync returned 0 new messages and DB has 0 threads for ${accountId} — forcing full re-sync`);
        await clearAccountHistoryId(accountId);
        await clearAllFolderSyncStates(accountId);
        await imapInitialSync(accountId, syncDays, (progress) => {
          statusCallback?.(accountId, "syncing", {
            phase: mapImapPhase(progress.phase),
            current: progress.current,
            total: progress.total,
            fraction: progress.fraction,
          });
        });
      }
    }
  } else {
    // First time — full initial sync
    await imapInitialSync(accountId, syncDays, (progress) => {
      statusCallback?.(accountId, "syncing", {
        phase: mapImapPhase(progress.phase),
        current: progress.current,
        total: progress.total,
        fraction: progress.fraction,
      });
    });
  }
}

/**
 * Sync calendars for a single account via the CalendarProvider abstraction.
 * Discovers calendars, syncs events for each visible calendar, stores results in DB.
 */
async function syncCalendarForAccount(accountId: string): Promise<void> {
  try {
    const supported = await hasCalendarSupport(accountId);
    if (!supported) return;

    const provider = await getCalendarProvider(accountId);

    // Discover/update calendars
    const calendarInfos = await provider.listCalendars();
    for (const cal of calendarInfos) {
      await upsertCalendar({
        accountId,
        provider: provider.type,
        remoteId: cal.remoteId,
        displayName: cal.displayName,
        color: cal.color,
        isPrimary: cal.isPrimary,
      });
    }

    // Reconcile: calendars removed on the server (another client, the web UI)
    // are dropped locally, or the next pass would keep them around forever.
    // An empty listing is treated as "no answer", never as "delete everything".
    if (calendarInfos.length > 0) {
      await pruneMissingCalendars(
        accountId,
        calendarInfos.map((cal) => cal.remoteId),
      );
    }

    // Sync events for each visible calendar
    const visibleCals = await getVisibleCalendars(accountId);
    for (const cal of visibleCals) {
      try {
        const syncResult = await provider.syncEvents(cal.remote_id, cal.sync_token ?? undefined);

        // Upsert created/updated events
        for (const event of [...syncResult.created, ...syncResult.updated]) {
          await upsertCalendarEvent({
            accountId,
            googleEventId: event.remoteEventId,
            summary: event.summary,
            description: event.description,
            location: event.location,
            startTime: event.startTime,
            endTime: event.endTime,
            isAllDay: event.isAllDay,
            status: event.status,
            organizerEmail: event.organizerEmail,
            attendeesJson: event.attendeesJson,
            htmlLink: event.htmlLink,
            calendarId: cal.id,
            remoteEventId: event.remoteEventId,
            etag: event.etag,
            icalData: event.icalData,
            uid: event.uid,
            rrule: event.rrule,
            reminderMinutes: event.reminderMinutes,
          });
        }

        // Delete removed events
        for (const remoteId of syncResult.deletedRemoteIds) {
          await deleteEventByRemoteId(cal.id, remoteId);
        }

        // Update sync token
        if (syncResult.newSyncToken || syncResult.newCtag) {
          await updateCalendarSyncToken(cal.id, syncResult.newSyncToken, syncResult.newCtag);
        }
      } catch (err) {
        console.warn(`[syncManager] Calendar sync failed for ${cal.display_name ?? cal.remote_id}:`, err);
      }
    }

    // Emit event for UI update
    window.dispatchEvent(new CustomEvent("velo-calendar-sync-done"));
  } catch (err) {
    console.warn(`[syncManager] Calendar sync failed for account ${accountId}:`, err);
  }
}

/**
 * Run a sync for a single account (initial or delta).
 * Routes to Gmail or IMAP sync based on account provider.
 */
async function syncAccountInternal(accountId: string): Promise<void> {
  try {
    const account = await getAccount(accountId);

    if (!account) {
      throw new Error("Account not found");
    }

    statusCallback?.(accountId, "syncing");

    console.log(`[syncManager] Syncing account ${accountId} (provider=${account.provider}, history_id=${account.history_id ?? "null"})`);

    if (account.provider === "caldav") {
      // CalDAV-only accounts — skip email sync, only sync calendar
      await syncCalendarForAccount(accountId);
      statusCallback?.(accountId, "done");
      return;
    }

    if (account.provider === "imap") {
      await syncImapAccount(accountId);
    } else {
      await syncGmailAccount(accountId);
    }

    // Always emit "done" when an initial sync completes (clears the bar).
    // Also emit for delta syncs that fell back to initial (recovery re-sync)
    // since those emit progress via statusCallback inside syncImapAccount.
    statusCallback?.(accountId, "done");

    // Fire-and-forget post-sync passes:
    // 0. IMAP only: one-time repair of labels/aggregates left wrong by older
    //    sync versions (runs before categorization so repaired INBOX labels
    //    are visible to it).
    // 1. Rule-categorize any new inbox thread that has no category yet (cheap,
    //    runs every sync so mid-session IMAP mail never stays in Primary by
    //    accident).
    // 2. Let the AI refine those rule categories (no-op without an AI provider).
    // 3. Classify processing priority.
    // 4. IMAP only: AI auto-file new inbox threads into user folders
    //    (local labels only — never moves server mail; `ai_auto_file` setting).
    const repairStep =
      account.provider === "imap"
        ? import("@/services/imap/repairThreads").then(({ repairImapThreadsIfNeeded }) =>
            repairImapThreadsIfNeeded(accountId),
          )
        : Promise.resolve();

    repairStep
      .then(() => import("@/services/categorization/backfillService"))
      .then(({ backfillUncategorizedThreads }) => backfillUncategorizedThreads(accountId))
      .then(() => import("@/services/ai/categorizationManager"))
      .then(({ categorizeNewThreads }) => categorizeNewThreads(accountId))
      .then(() => import("@/services/priority/prioritizeManager"))
      .then(({ prioritizeNewThreads }) => prioritizeNewThreads(accountId))
      .then(async () => {
        if (account.provider === "imap") {
          await import("@/services/imap/autoFileService").then(({ autoFileNewThreads }) =>
            autoFileNewThreads(accountId),
          );
        }
      })
      .catch((err) => console.error("Post-sync AI pass failed:", err));

    // Sync calendar alongside email (non-blocking — calendar errors don't affect email sync)
    syncCalendarForAccount(accountId).catch((err) => {
      console.warn(`[syncManager] Calendar sync error for ${accountId}:`, err);
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err ?? "Unknown error");
    console.error(`[syncManager] Sync failed for account ${accountId}:`, message);
    statusCallback?.(accountId, "error", undefined, message);
  }
}

async function runSync(accountIds: string[]): Promise<void> {
  if (syncPromise) {
    // Queue only accounts that are NOT already being synced. Re-requesting an
    // account that is currently running must not queue a duplicate re-run —
    // otherwise a long initial sync gets restarted every timer tick.
    const existing = new Set(pendingAccountIds ?? []);
    for (const id of accountIds) {
      if (!activeAccountIds.has(id)) existing.add(id);
    }
    pendingAccountIds = existing.size > 0 ? [...existing] : null;
    return syncPromise;
  }

  syncPromise = (async () => {
    activeAccountIds = new Set(accountIds);
    try {
      // Sync accounts in parallel — a slow account no longer delays the
      // others. Per-account errors are caught inside syncAccountInternal,
      // so one failure never rejects this Promise.all.
      await Promise.all(accountIds.map((id) => syncAccountInternal(id)));
    } finally {
      syncPromise = null;
      activeAccountIds = new Set();
    }

    // Drain the queue — if something was queued while we were syncing, run it now
    if (pendingAccountIds) {
      const queued = pendingAccountIds;
      pendingAccountIds = null;
      await runSync(queued);
    }
  })();

  return syncPromise;
}

/**
 * Run sync for a single account, queuing if already running.
 */
export async function syncAccount(accountId: string): Promise<void> {
  return runSync([accountId]);
}

/**
 * Start the background sync timer for all accounts.
 * When `skipImmediateSync` is true the first periodic sync is deferred to the
 * next interval tick — useful when the caller already triggered a sync for a
 * newly-added account and doesn't want existing accounts to block it.
 */
export function startBackgroundSync(accountIds: string[], skipImmediateSync = false): void {
  stopBackgroundSync();

  if (!skipImmediateSync) {
    // Immediate sync
    runSync(accountIds);
  }

  // Periodic sync
  syncTimer = setInterval(() => {
    runSync(accountIds);
  }, SYNC_INTERVAL_MS);
}

/**
 * Stop the background sync timer.
 */
export function stopBackgroundSync(): void {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
}

// ---------------------------------------------------------------------------
// IMAP IDLE push watchers
//
// Background polling stays in place as a safety net; the watcher makes new
// mail arrive near-instantly by emitting `imap-new-mail` from Rust. We debounce
// bursts (a single delivery can raise several server responses) and reuse the
// existing `syncAccount` delta path.
// ---------------------------------------------------------------------------

let idleUnlisten: (() => void) | null = null;
const idleStartedAccountIds = new Set<string>();
const idleDebounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
const IDLE_DEBOUNCE_MS = 800;

interface NewMailPayload {
  accountId?: string;
  mailbox?: string;
}

async function ensureIdleListener(): Promise<void> {
  if (idleUnlisten) return;
  const { listen } = await import("@tauri-apps/api/event");
  idleUnlisten = await listen<NewMailPayload>("imap-new-mail", (event) => {
    const accountId = event.payload?.accountId;
    if (!accountId) return;
    const existing = idleDebounceTimers.get(accountId);
    if (existing) clearTimeout(existing);
    idleDebounceTimers.set(
      accountId,
      setTimeout(() => {
        idleDebounceTimers.delete(accountId);
        void syncAccount(accountId);
      }, IDLE_DEBOUNCE_MS),
    );
  });
}

/**
 * Start an IDLE watcher for every active IMAP account. Gmail/CalDAV accounts
 * are skipped — they keep using the existing polling path until push support
 * is added. Safe to call repeatedly: Rust ignores an already-running watcher.
 */
export async function startIdleWatchers(accountIds: string[]): Promise<void> {
  try {
    await ensureIdleListener();
    for (const accountId of accountIds) {
      try {
        const account = await getAccount(accountId);
        if (!account || account.provider !== "imap" || !account.imap_host) continue;
        const config = buildImapConfig(account);
        await imapStartWatch(config, accountId);
        idleStartedAccountIds.add(accountId);
      } catch (err) {
        console.warn(`Failed to start IMAP IDLE watcher for ${accountId}:`, err);
      }
    }
  } catch (err) {
    console.warn("Failed to initialise IMAP IDLE watchers:", err);
  }
}

/** Stop all IDLE watchers and clear the event listener. */
export async function stopIdleWatchers(): Promise<void> {
  for (const timer of idleDebounceTimers.values()) clearTimeout(timer);
  idleDebounceTimers.clear();
  try {
    for (const accountId of idleStartedAccountIds) {
      try {
        await imapStopWatch(accountId);
      } catch {
        /* watcher may already be gone */
      }
    }
  } finally {
    idleStartedAccountIds.clear();
    if (idleUnlisten) {
      idleUnlisten();
      idleUnlisten = null;
    }
  }
}

/**
 * Trigger an immediate sync for all provided accounts.
 * Waits for completion even if a background sync is in progress.
 */
export async function triggerSync(accountIds: string[]): Promise<void> {
  await runSync(accountIds);
}

/**
 * Clear history IDs and perform a full re-sync for all provided accounts.
 * This re-downloads all threads from scratch.
 */
export async function forceFullSync(accountIds: string[]): Promise<void> {
  for (const id of accountIds) {
    await clearAccountHistoryId(id);
  }
  await runSync(accountIds);
}

/**
 * Delete all local data for a single account and re-sync from scratch.
 * Removes all threads, messages, history ID, and IMAP folder sync states,
 * then runs a fresh initial sync.
 */
export async function resyncAccount(accountId: string): Promise<void> {
  await deleteAllThreadsForAccount(accountId);
  await deleteAllMessagesForAccount(accountId);
  await clearAccountHistoryId(accountId);
  await clearAllFolderSyncStates(accountId);
  await runSync([accountId]);
}
