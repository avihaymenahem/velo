import type {
  ImapConfig,
  ImapFolder,
  ImapMessage,
  DeltaCheckRequest,
  DeltaCheckResult,
} from "./tauriCommands";
import {
  imapListFolders,
  imapGetFolderStatus,
  imapFetchMessages,
  imapFetchNewUids,
  imapSearchFolder,
  imapSearchAllUids,
  imapDeltaCheck,
  imapFetchFlagUpdates,
} from "./tauriCommands";
import { buildImapConfig } from "./imapConfigBuilder";
import {
  mapFolderToLabel,
  getLabelsForMessage,
  syncFoldersToLabels,
  getSyncableFolders,
  isInboxSubfolder,
  isEagerSyncFolder,
  sortFoldersBySyncPriority,
} from "./folderMapper";
import type { ParsedMessage, ParsedAttachment } from "../gmail/messageParser";
import type { SyncResult } from "../email/types";
import {
  upsertMessage,
  updateMessageThreadIds,
  getMessagesForThread,
  getImapMessagesByUids,
  updateMessageFlags,
  getLocalImapMessagesForFolder,
  deleteMessagesByAccountAndIds,
} from "../db/messages";
import {
  upsertThread,
  setThreadLabels,
  addThreadLabels,
  setThreadLabelPresence,
  getThreadReadState,
  recomputeThreadAggregates,
  recomputeThreadFlags,
  deleteThread,
  getMutedThreadIds,
} from "../db/threads";
import { upsertAttachment } from "../db/attachments";
import { getAccount, updateAccountSyncState } from "../db/accounts";
import { withTransaction, getDb } from "../db/connection";
import {
  upsertFolderSyncState,
  getAllFolderSyncStates,
} from "../db/folderSyncState";
import {
  buildThreads,
  type ThreadableMessage,
  type ThreadGroup,
} from "../threading/threadBuilder";
import { getPendingOpsForResource } from "../db/pendingOperations";
import { getSetting, setSetting } from "../db/settings";
import { getVipSenders } from "../db/notificationVips";
import { getThreadCategory } from "../db/threadCategories";
import { getThreadPriority } from "../db/threadPriorities";
import {
  shouldNotifyForNewMessage,
  queueNewEmailNotification,
} from "../notifications/notificationManager";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const BATCH_SIZE = 50;
/** Number of messages to fetch per IPC call during initial sync. */
const CHUNK_SIZE = 50;
/** Number of thread groups to process per transaction in Phase 4. */
const THREAD_BATCH_SIZE = 100;

// ---------------------------------------------------------------------------
// Circuit breaker for connection storms
// ---------------------------------------------------------------------------

/** After this many consecutive connection failures, add a cooldown delay. */
const CIRCUIT_BREAKER_THRESHOLD = 3;
/** Delay (ms) to wait after hitting the circuit breaker threshold. */
const CIRCUIT_BREAKER_DELAY_MS = 15_000;
/** After this many consecutive failures, skip remaining folders entirely. */
const CIRCUIT_BREAKER_MAX_FAILURES = 5;
/** Delay (ms) between folder syncs during initial sync to avoid connection bursts. */
const INTER_FOLDER_DELAY_MS = 250;
/**
 * Minimum interval (ms) between per-folder expunge reconciliations. A full
 * `UID SEARCH ALL` is comparatively expensive, so we only run it for eager
 * folders and no more than once every few minutes per folder.
 */
const EXPUNGE_CHECK_INTERVAL_MS = 5 * 60 * 1000;
/** Last time (ms) we ran an expunge reconciliation, keyed by `${accountId}:${folderPath}`. */
const expungeCheckedAt = new Map<string, number>();

// ---------------------------------------------------------------------------
// Folder list cache
// ---------------------------------------------------------------------------

/**
 * Delta sync runs every 60s but folder structure changes rarely. Within this
 * TTL, the delta tick skips the LIST+STATUS round-trip (and the folder→label
 * DB sync) entirely and relies on the cached folder list.
 */
const FOLDER_LIST_CACHE_TTL_MS = 5 * 60 * 1000;

const folderListCache = new Map<string, { folders: ImapFolder[]; fetchedAt: number }>();

/** Get cached folders for an account, or null when missing/stale. */
function getCachedFolders(accountId: string): ImapFolder[] | null {
  const cached = folderListCache.get(accountId);
  if (cached && Date.now() - cached.fetchedAt < FOLDER_LIST_CACHE_TTL_MS) {
    return cached.folders;
  }
  return null;
}

/** Store a freshly fetched folder list in the cache. */
export function setCachedFolders(accountId: string, folders: ImapFolder[]): void {
  folderListCache.set(accountId, { folders, fetchedAt: Date.now() });
}

/** Drop cached folder lists (one account, or all when omitted). */
export function invalidateFolderListCache(accountId?: string): void {
  if (accountId) {
    folderListCache.delete(accountId);
  } else {
    folderListCache.clear();
  }
}

export function isConnectionError(err: unknown): boolean {
  const msg = String(err).toLowerCase();
  return (
    msg.includes("timed out") ||
    msg.includes("connection") ||
    msg.includes("tcp") ||
    msg.includes("tls") ||
    msg.includes("dns") ||
    msg.includes("econnrefused") ||
    msg.includes("network") ||
    msg.includes("socket")
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// IMAP SINCE date helpers
// ---------------------------------------------------------------------------

const IMAP_MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

/**
 * Format a Date as `DD-Mon-YYYY` for the IMAP SINCE search criterion (RFC 3501 §6.4.4).
 */
export function formatImapDate(date: Date): string {
  const day = date.getUTCDate();
  const month = IMAP_MONTH_NAMES[date.getUTCMonth()];
  const year = date.getUTCFullYear();
  return `${day}-${month}-${year}`;
}

/**
 * Compute a `DD-Mon-YYYY` SINCE date string for the given `daysBack` value.
 * Subtracts an extra day as a safety margin for timezone differences
 * (IMAP SINCE has date-only granularity, no time component).
 */
export function computeSinceDate(daysBack: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - daysBack - 1);
  return formatImapDate(date);
}

// ---------------------------------------------------------------------------
// Progress reporting
// ---------------------------------------------------------------------------

export interface ImapSyncProgress {
  phase: "folders" | "messages" | "threading" | "storing_threads" | "checking" | "done";
  current: number;
  total: number;
  folder?: string;
  /** Overall progress for this account, 0–1 (true phase ordering). */
  fraction?: number;
}

export type ImapSyncProgressCallback = (progress: ImapSyncProgress) => void;

// ---------------------------------------------------------------------------
// Message conversion
// ---------------------------------------------------------------------------

/**
 * Generate a synthetic Message-ID for messages that lack one.
 */
function syntheticMessageId(accountId: string, folder: string, uid: number): string {
  return `synthetic-${accountId}-${folder}-${uid}@velo.local`;
}

/**
 * Convert an ImapMessage (from Tauri backend) to the ParsedMessage format
 * used throughout the app.
 */
export function imapMessageToParsedMessage(
  msg: ImapMessage,
  accountId: string,
  folderLabelId: string,
): { parsed: ParsedMessage; threadable: ThreadableMessage } {
  const messageId = `imap-${accountId}-${msg.folder}-${msg.uid}`;
  const rfc2822MessageId =
    msg.message_id ?? syntheticMessageId(accountId, msg.folder, msg.uid);

  const folderMapping = { labelId: folderLabelId, labelName: "", type: "" };
  const labelIds = getLabelsForMessage(
    folderMapping,
    msg.is_read,
    msg.is_starred,
    msg.is_draft,
  );

  const snippet = msg.snippet ?? (msg.body_text ? msg.body_text.slice(0, 200) : "");

  const attachments: ParsedAttachment[] = msg.attachments.map((att) => ({
    filename: att.filename,
    mimeType: att.mime_type,
    size: att.size,
    gmailAttachmentId: att.part_id, // reuse field for IMAP part ID
    contentId: att.content_id,
    isInline: att.is_inline,
  }));

  const parsed: ParsedMessage = {
    id: messageId,
    threadId: "", // will be assigned after threading
    fromAddress: msg.from_address,
    fromName: msg.from_name,
    toAddresses: msg.to_addresses,
    ccAddresses: msg.cc_addresses,
    bccAddresses: msg.bcc_addresses,
    replyTo: msg.reply_to,
    subject: msg.subject,
    snippet,
    date: msg.date * 1000,
    isRead: msg.is_read,
    isStarred: msg.is_starred,
    bodyHtml: msg.body_html,
    bodyText: msg.body_text,
    rawSize: msg.raw_size,
    internalDate: msg.date * 1000,
    labelIds,
    hasAttachments: attachments.length > 0,
    attachments,
    listUnsubscribe: msg.list_unsubscribe,
    listUnsubscribePost: msg.list_unsubscribe_post,
    authResults: msg.auth_results,
  };

  const threadable: ThreadableMessage = {
    id: messageId,
    messageId: rfc2822MessageId,
    inReplyTo: msg.in_reply_to,
    references: msg.references,
    subject: msg.subject,
    date: msg.date * 1000,
  };

  return { parsed, threadable };
}

// ---------------------------------------------------------------------------
// Thread storage
// ---------------------------------------------------------------------------

/**
 * Build a map from a raw IMAP folder path (messages.imap_folder) to its label
 * ID (labels.imap_folder_path -> labels.id). Lets us rebuild a thread's folder
 * labels from all of its stored messages.
 */
async function buildFolderLabelMap(accountId: string): Promise<Map<string, string>> {
  const db = await getDb();
  const rows = await db.select<{ id: string; imap_folder_path: string }[]>(
    "SELECT id, imap_folder_path FROM labels WHERE account_id = $1 AND imap_folder_path IS NOT NULL",
    [accountId],
  );
  const map = new Map<string, string>();
  for (const row of rows) {
    map.set(row.imap_folder_path, row.id);
  }
  return map;
}

/**
 * Derive a thread's folder labels from ALL of its messages currently in the
 * DB. INBOX subfolders also contribute the INBOX label. This is what lets
 * incremental sync recover labels that came from messages stored in an
 * earlier sync.
 */
async function collectDerivedLabels(
  accountId: string,
  threadId: string,
  folderLabelMap: Map<string, string>,
): Promise<Set<string>> {
  const labels = new Set<string>();

  const messages = await getMessagesForThread(accountId, threadId);
  for (const m of messages) {
    const folder = m.imap_folder;
    if (folder) {
      const labelId = folderLabelMap.get(folder) ?? `folder-${folder}`;
      labels.add(labelId);
      if (isInboxSubfolder(folder)) labels.add("INBOX");
    }
  }

  return labels;
}

/**
 * Store threads and their messages into the local DB.
 */
async function storeThreadsAndMessages(
  accountId: string,
  threadGroups: ThreadGroup[],
  parsedByLocalId: Map<string, ParsedMessage>,
  imapMsgByLocalId: Map<string, ImapMessage>,
  labelsByRfcId?: Map<string, Set<string>>,
): Promise<ParsedMessage[]> {
  const storedMessages: ParsedMessage[] = [];
  const folderLabelMap = await buildFolderLabelMap(accountId);

  // Pre-check pending ops OUTSIDE any transaction
  const skippedThreadIds = new Set<string>();
  for (const group of threadGroups) {
    const pendingOps = await getPendingOpsForResource(accountId, group.threadId);
    if (pendingOps.length > 0) {
      console.log(`[imapSync] Skipping thread ${group.threadId}: has ${pendingOps.length} pending local ops`);
      skippedThreadIds.add(group.threadId);
    }
  }

  // Process in batches within transactions to avoid long-held locks
  for (let i = 0; i < threadGroups.length; i += THREAD_BATCH_SIZE) {
    const batch = threadGroups.slice(i, i + THREAD_BATCH_SIZE);

    await withTransaction(async () => {
      for (const group of batch) {
        if (skippedThreadIds.has(group.threadId)) continue;

        const messages = group.messageIds
          .map((id) => parsedByLocalId.get(id))
          .filter((m): m is ParsedMessage => m !== undefined);

        if (messages.length === 0) continue;

        // Assign threadId to each message
        for (const msg of messages) {
          msg.threadId = group.threadId;
        }

        // Sort by date ascending
        messages.sort((a, b) => a.date - b.date);

        const firstMessage = messages[0]!;
        const lastMessage = messages[messages.length - 1]!;

        // Collect label IDs known from this batch: labels carried by the parsed
        // messages plus labels of duplicate folder copies (same RFC Message-ID
        // in multiple folders) present in this batch.
        const batchLabelIds = new Set<string>();
        for (const msg of messages) {
          for (const lid of msg.labelIds) {
            batchLabelIds.add(lid);
          }
          const imapMsg = imapMsgByLocalId.get(msg.id);
          const rfcId = imapMsg?.message_id;
          if (rfcId && labelsByRfcId) {
            const extraLabels = labelsByRfcId.get(rfcId);
            if (extraLabels) {
              for (const lid of extraLabels) {
                batchLabelIds.add(lid);
              }
            }
          }
        }

        // Insert the thread row first so the messages below have a valid FK.
        // Read/starred are merged monotonically with the thread's existing
        // state: a delta that only carries already-read messages must not mark
        // a still-unread thread as read, and per-message flags can be stale.
        const existingState = await getThreadReadState(accountId, group.threadId);
        const batchAllRead = messages.every((m) => m.isRead);
        const batchAnyStarred = messages.some((m) => m.isStarred);
        const isRead = existingState ? existingState.isRead && batchAllRead : batchAllRead;
        const isStarred = existingState
          ? existingState.isStarred || batchAnyStarred
          : batchAnyStarred;
        const hasAttachments = messages.some((m) => m.hasAttachments);

        await upsertThread({
          id: group.threadId,
          accountId,
          subject: firstMessage.subject,
          snippet: lastMessage.snippet,
          lastMessageAt: lastMessage.date,
          messageCount: messages.length,
          isRead,
          isStarred,
          isImportant: false,
          hasAttachments,
        });

        // Store messages sequentially to avoid concurrent DB writes
        for (const parsed of messages) {
          const imapMsg = imapMsgByLocalId.get(parsed.id);

          await upsertMessage({
            id: parsed.id,
            accountId,
            threadId: parsed.threadId,
            fromAddress: parsed.fromAddress,
            fromName: parsed.fromName,
            toAddresses: parsed.toAddresses,
            ccAddresses: parsed.ccAddresses,
            bccAddresses: parsed.bccAddresses,
            replyTo: parsed.replyTo,
            subject: parsed.subject,
            snippet: parsed.snippet,
            date: parsed.date,
            isRead: parsed.isRead,
            isStarred: parsed.isStarred,
            bodyHtml: parsed.bodyHtml,
            bodyText: parsed.bodyText,
            rawSize: parsed.rawSize,
            internalDate: parsed.internalDate,
            listUnsubscribe: parsed.listUnsubscribe,
            listUnsubscribePost: parsed.listUnsubscribePost,
            authResults: parsed.authResults,
            messageIdHeader: imapMsg?.message_id ?? null,
            referencesHeader: imapMsg?.references ?? null,
            inReplyToHeader: imapMsg?.in_reply_to ?? null,
            imapUid: imapMsg?.uid ?? null,
            imapFolder: imapMsg?.folder ?? null,
          });

          for (const att of parsed.attachments) {
            await upsertAttachment({
              id: `${parsed.id}_${att.gmailAttachmentId}`,
              messageId: parsed.id,
              accountId,
              filename: att.filename,
              mimeType: att.mimeType,
              size: att.size,
              gmailAttachmentId: att.gmailAttachmentId,
              contentId: att.contentId,
              isInline: att.isInline,
            });
          }

          storedMessages.push(parsed);
        }

        // Recompute metadata from ALL messages of this thread now in the DB,
        // so incremental sync never shrinks counts or flips read state based
        // on this batch alone.
        await recomputeThreadAggregates(accountId, group.threadId);

        // Rebuild the thread's folder labels from every stored message (not
        // just this batch) so labels learned in earlier syncs are preserved.
        // ADD labels rather than overwriting. UNREAD/STARRED follow the merged
        // thread-level flags (per-message flags may be stale).
        const derivedLabels = await collectDerivedLabels(accountId, group.threadId, folderLabelMap);
        const finalLabels = new Set<string>([...batchLabelIds, ...derivedLabels]);
        await addThreadLabels(accountId, group.threadId, [...finalLabels]);
        await setThreadLabelPresence(accountId, group.threadId, "UNREAD", !isRead);
        await setThreadLabelPresence(accountId, group.threadId, "STARRED", isStarred);
      }
    });
  }

  return storedMessages;
}

// ---------------------------------------------------------------------------
// Fetch messages from a folder in batches
// ---------------------------------------------------------------------------

/**
 * Fetch messages from a folder in batches of BATCH_SIZE.
 */
async function fetchMessagesInBatches(
  config: ImapConfig,
  folder: string,
  uids: number[],
  onBatch?: (fetched: number, total: number) => void,
): Promise<{ messages: ImapMessage[]; lastUid: number; uidvalidity: number }> {
  const allMessages: ImapMessage[] = [];
  let lastUid = 0;
  let uidvalidity = 0;

  for (let i = 0; i < uids.length; i += BATCH_SIZE) {
    const batch = uids.slice(i, i + BATCH_SIZE);
    const result = await imapFetchMessages(config, folder, batch);

    allMessages.push(...result.messages);
    uidvalidity = result.folder_status.uidvalidity;

    for (const msg of result.messages) {
      if (msg.uid > lastUid) lastUid = msg.uid;
    }

    onBatch?.(Math.min(i + BATCH_SIZE, uids.length), uids.length);
  }

  return { messages: allMessages, lastUid, uidvalidity };
}

// ---------------------------------------------------------------------------
// Initial sync
// ---------------------------------------------------------------------------

/**
 * Perform initial sync for an IMAP account.
 * Fetches messages from all folders for the past N days.
 */
export async function imapInitialSync(
  accountId: string,
  daysBack = 90,
  onProgress?: ImapSyncProgressCallback,
): Promise<SyncResult> {
  const account = await getAccount(accountId);
  if (!account) {
    throw new Error(`Account ${accountId} not found`);
  }

  const config = buildImapConfig(account);

  // Phase 1: List and sync folders
  onProgress?.({ phase: "folders", current: 0, total: 0 });
  const allFolders = await imapListFolders(config);
  setCachedFolders(accountId, allFolders);
  // Priority order: INBOX → Sent/Drafts/Junk → user folders → Trash/Archive.
  // New mail lands in the DB before the big slow folders are walked.
  const syncableFolders = sortFoldersBySyncPriority(getSyncableFolders(allFolders));
  await syncFoldersToLabels(accountId, syncableFolders, (current, total) => {
    onProgress?.({ phase: "folders", current, total });
  });
  console.log(`[imapSync] Initial sync for account ${accountId}: ${syncableFolders.length} syncable folders`);

  // Lazy sync (default on): only live-mail folders (INBOX, Sent, Drafts, Junk
  // and INBOX subfolders) are fetched during initial sync. Labels for ALL
  // folders were created above so the sidebar still shows everything; the
  // remaining folders get a sync state only when synced on demand via
  // syncImapFolderNow (folder opened / "Sync this folder" / search hit).
  const lazySync = (await getSetting("imap_lazy_sync")) !== "false";
  const foldersToFetch = lazySync
    ? syncableFolders.filter((f) => isEagerSyncFolder(f))
    : syncableFolders;
  if (foldersToFetch.length < syncableFolders.length) {
    console.log(
      `[imapSync] Lazy sync on: fetching ${foldersToFetch.length}/${syncableFolders.length} folders eagerly, ` +
        `${syncableFolders.length - foldersToFetch.length} stay on demand`,
    );
  }

  // ---------------------------------------------------------------------------
  // Phase 2: Streaming fetch & store
  // ---------------------------------------------------------------------------
  // For each folder, for each batch: fetch → parse → store to DB immediately
  // (with placeholder threadId = messageId). Only lightweight metadata is kept
  // in memory for the subsequent threading pass.
  // This avoids accumulating all message bodies in memory (OOM on large mailboxes).

  interface MessageMeta {
    id: string;
    rfcMessageId: string;
    labelIds: string[];
    isRead: boolean;
    isStarred: boolean;
    hasAttachments: boolean;
    subject: string | null;
    snippet: string;
    date: number;
  }

  const allThreadable: ThreadableMessage[] = [];
  const allMeta = new Map<string, MessageMeta>();

  // Track RFC Message-ID → all label IDs from every folder copy.
  // This ensures labels aren't lost when the threading algorithm deduplicates
  // messages that exist in multiple IMAP folders (e.g., INBOX + Sent).
  const labelsByRfcId = new Map<string, Set<string>>();

  // Discover which folders actually contain date-limited mail. We SEARCH each
  // folder first (UIDs only, no bodies) so the progress denominator is the *real*
  // number of messages we will fetch. `folder.exists` counts the whole mailbox,
  // which hugely overestimates a 365-day initial sync and previously left the
  // bar crawling at a few percent.
  interface FolderPlan {
    folder: ImapFolder;
    uids: number[];
    uidvalidity: number;
  }

  const foldersToProcess = foldersToFetch.filter((f) => f.exists > 0).length;
  const plans: FolderPlan[] = [];
  let exactTotal = 0;
  let searchedFolders = 0;
  let consecutiveFailures = 0;
  const folderErrors: string[] = [];

  for (let folderIdx = 0; folderIdx < foldersToFetch.length; folderIdx++) {
    const folder = foldersToFetch[folderIdx]!;
    if (folder.exists === 0) continue;

    // Circuit breaker: skip remaining folders after too many consecutive failures
    if (consecutiveFailures >= CIRCUIT_BREAKER_MAX_FAILURES) {
      console.warn(
        `[imapSync] Circuit breaker: ${consecutiveFailures} consecutive connection failures, ` +
        `skipping remaining ${foldersToFetch.length - folderIdx} folders`,
      );
      break;
    }

    // Circuit breaker: add cooldown delay after threshold failures
    if (consecutiveFailures >= CIRCUIT_BREAKER_THRESHOLD) {
      console.warn(
        `[imapSync] Circuit breaker: ${consecutiveFailures} consecutive failures, ` +
        `waiting ${CIRCUIT_BREAKER_DELAY_MS / 1000}s before next folder`,
      );
      await delay(CIRCUIT_BREAKER_DELAY_MS);
    }

    try {
      // Lightweight search — get UIDs only (no message bodies over IPC)
      const sinceDate = computeSinceDate(daysBack);
      const searchResult = await imapSearchFolder(config, folder.raw_path, sinceDate);

      // Reset circuit breaker on success
      consecutiveFailures = 0;

      if (searchResult.uids.length > 0) {
        plans.push({
          folder,
          uids: searchResult.uids,
          uidvalidity: searchResult.folder_status.uidvalidity,
        });
        exactTotal += searchResult.uids.length;
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err ?? "Unknown error");
      console.error(`[imapSync] Failed to search folder ${folder.path}:`, err);
      folderErrors.push(`${folder.path}: ${errMsg}`);
      if (isConnectionError(err)) {
        consecutiveFailures++;
      }
    }

    searchedFolders++;
    // 5%–10% of the overall bar while we discover how much there is to fetch.
    onProgress?.({
      phase: "messages",
      current: 0,
      total: 0,
      folder: folder.path,
      fraction:
        foldersToProcess > 0 ? 0.05 + 0.05 * (searchedFolders / foldersToProcess) : 0.1,
    });
  }

  // ---------------------------------------------------------------------------
  // Phase 2b: Stream-fetch & store message bodies, folder by folder
  // ---------------------------------------------------------------------------
  let fetchedTotal = 0;
  let totalMessagesFound = 0;
  let storedCount = 0;

  for (let planIdx = 0; planIdx < plans.length; planIdx++) {
    const plan = plans[planIdx]!;
    const folder = plan.folder;
    const uidsToFetch = plan.uids;
    const folderMapping = mapFolderToLabel(folder);

    // Inter-folder delay to avoid connection bursts (skip before first folder)
    if (planIdx > 0) {
      await delay(INTER_FOLDER_DELAY_MS);
    }

    // Emit at folder start so the bar advances the moment the next folder begins.
    const fetchFraction = () =>
      exactTotal > 0 ? 0.1 + 0.75 * (fetchedTotal / exactTotal) : 0.85;
    onProgress?.({
      phase: "messages",
      current: fetchedTotal,
      total: exactTotal,
      folder: folder.path,
      fraction: fetchFraction(),
    });

    // Progress/error state that must survive a folder-level failure so we can
    // persist a durable checkpoint and the exact error afterwards.
    let lastUid = 0;
    let folderSkippedCount = 0;
    const syncErrors: string[] = [];
    const uidvalidity = plan.uidvalidity;

    const persistSyncError = async (detail: string) => {
      try {
        await setSetting("imap_sync_last_error", detail);
      } catch {
        /* best-effort diagnostics only */
      }
    };

    try {
      // Date filter config
      const cutoffDate = Math.floor(Date.now() / 1000) - daysBack * 86400;
      const nowSeconds = Math.floor(Date.now() / 1000);
      let dateFallbackCount = 0;
      let folderFetchedCount = 0;
      let folderStoredCount = 0;

      // Store a single parsed message (thread placeholder + message + attachments).
      // Extracted so a chunk-wide write failure can fall back to per-message writes.
      const storeOneMessage = async ({
        parsed,
        msg,
      }: {
        parsed: ParsedMessage;
        msg: ImapMessage;
      }) => {
        // Create placeholder thread first to satisfy FK constraint
        await upsertThread({
          id: parsed.id,
          accountId,
          subject: parsed.subject,
          snippet: parsed.snippet,
          lastMessageAt: parsed.date,
          messageCount: 1,
          isRead: parsed.isRead,
          isStarred: parsed.isStarred,
          isImportant: false,
          hasAttachments: parsed.hasAttachments,
        });
        await upsertMessage({
          id: parsed.id,
          accountId,
          threadId: parsed.id,
          fromAddress: parsed.fromAddress,
          fromName: parsed.fromName,
          toAddresses: parsed.toAddresses,
          ccAddresses: parsed.ccAddresses,
          bccAddresses: parsed.bccAddresses,
          replyTo: parsed.replyTo,
          subject: parsed.subject,
          snippet: parsed.snippet,
          date: parsed.date,
          isRead: parsed.isRead,
          isStarred: parsed.isStarred,
          bodyHtml: parsed.bodyHtml,
          bodyText: parsed.bodyText,
          rawSize: parsed.rawSize,
          internalDate: parsed.internalDate,
          listUnsubscribe: parsed.listUnsubscribe,
          listUnsubscribePost: parsed.listUnsubscribePost,
          authResults: parsed.authResults,
          messageIdHeader: msg.message_id ?? null,
          referencesHeader: msg.references ?? null,
          inReplyToHeader: msg.in_reply_to ?? null,
          imapUid: msg.uid ?? null,
          imapFolder: msg.folder ?? null,
        });
        for (const att of parsed.attachments) {
          await upsertAttachment({
            id: `${parsed.id}_${att.gmailAttachmentId}`,
            messageId: parsed.id,
            accountId,
            filename: att.filename,
            mimeType: att.mimeType,
            size: att.size,
            gmailAttachmentId: att.gmailAttachmentId,
            contentId: att.contentId,
            isInline: att.isInline,
          });
        }
      };

      // Phase 2b: Fetch messages in small IPC-friendly chunks
      for (let chunkStart = 0; chunkStart < uidsToFetch.length; chunkStart += CHUNK_SIZE) {
        const chunkUids = uidsToFetch.slice(chunkStart, chunkStart + CHUNK_SIZE);
        // Absolute number of messages "processed" once this chunk is done.
        const chunkEnd = Math.min(chunkStart + chunkUids.length, uidsToFetch.length);

        // Advance the bar the moment a chunk starts downloading, so a large
        // folder doesn't leave the bar frozen at the previous value until the
        // whole batch returns.
        const chunkStartProgress = () =>
          onProgress?.({
            phase: "messages",
            current: fetchedTotal + chunkStart,
            total: exactTotal,
            folder: folder.path,
            fraction:
              exactTotal > 0
                ? 0.1 + 0.75 * ((fetchedTotal + chunkStart) / exactTotal)
                : 0.85,
          });
        const chunkEndProgress = () =>
          onProgress?.({
            phase: "messages",
            current: fetchedTotal + chunkEnd,
            total: exactTotal,
            folder: folder.path,
            fraction:
              exactTotal > 0
                ? 0.1 + 0.75 * ((fetchedTotal + chunkEnd) / exactTotal)
                : 0.85,
          });
        chunkStartProgress();

        let chunkResult;
        try {
          chunkResult = await imapFetchMessages(config, folder.raw_path, chunkUids);
        } catch (chunkErr) {
          // Retry once for transient connection errors
          if (isConnectionError(chunkErr)) {
            console.warn(`[imapSync] Chunk fetch failed in ${folder.path}, retrying in 2s:`, chunkErr);
            await delay(2_000);
            try {
              chunkResult = await imapFetchMessages(config, folder.raw_path, chunkUids);
            } catch (retryErr) {
              const msg = retryErr instanceof Error ? retryErr.message : String(retryErr ?? "Unknown error");
              console.error(`[imapSync] Chunk retry failed in ${folder.path} (${chunkStart}-${chunkEnd}), skipping ${chunkUids.length} messages: ${msg}`);
              folderSkippedCount += chunkUids.length;
              chunkEndProgress();
              continue;
            }
          } else {
            const msg = chunkErr instanceof Error ? chunkErr.message : String(chunkErr ?? "Unknown error");
            console.error(`[imapSync] Failed to fetch chunk ${chunkStart}-${chunkEnd} in ${folder.path}, skipping ${chunkUids.length} messages: ${msg}`);
            folderSkippedCount += chunkUids.length;
            chunkEndProgress();
            continue;
          }
        }
        if (!chunkResult) {
          chunkEndProgress();
          continue;
        }

        // Collect parsed data for this chunk to write in a single transaction
        const chunkParsed: { parsed: ParsedMessage; msg: ImapMessage; threadable: ThreadableMessage }[] = [];

        for (const msg of chunkResult.messages) {
          if (msg.uid > lastUid) lastUid = msg.uid;
          folderFetchedCount++;

          // Date filter
          if (msg.date === 0) {
            dateFallbackCount++;
            msg.date = nowSeconds;
          }
          if (msg.date < cutoffDate) continue;

          try {
            const { parsed, threadable } = imapMessageToParsedMessage(
              msg,
              accountId,
              folderMapping.labelId,
            );

            parsed.threadId = parsed.id; // placeholder — updated after threading
            chunkParsed.push({ parsed, msg, threadable });
          } catch (parseErr) {
            // One malformed message must not abort the whole folder.
            const m = parseErr instanceof Error ? parseErr.message : String(parseErr ?? "Unknown error");
            console.error(`[imapSync] Skipping unparseable message UID ${msg.uid} in ${folder.path}: ${m}`);
            syncErrors.push(`UID ${msg.uid} parse: ${m}`);
            folderSkippedCount++;
          }
        }

        // Write entire chunk to DB in a single transaction (fast path), but fall
        // back to per-message writes if the batch transaction fails so a single
        // bad row can't lose the whole chunk or abort the folder.
        const failedIds = new Set<string>();
        if (chunkParsed.length > 0) {
          try {
            await withTransaction(async () => {
              for (const item of chunkParsed) {
                await storeOneMessage(item);
              }
            });
          } catch (chunkStoreErr) {
            const m = chunkStoreErr instanceof Error ? chunkStoreErr.message : String(chunkStoreErr ?? "Unknown error");
            console.error(
              `[imapSync] Chunk DB write failed in ${folder.path} (${chunkStart}-${chunkEnd}); retrying message-by-message: ${m}`,
            );
            for (const item of chunkParsed) {
              try {
                await withTransaction(async () => {
                  await storeOneMessage(item);
                });
              } catch (oneErr) {
                const om = oneErr instanceof Error ? oneErr.message : String(oneErr ?? "Unknown error");
                console.error(
                  `[imapSync] Skipping message ${item.parsed.id} in ${folder.path} (store failed): ${om}`,
                );
                syncErrors.push(`message ${item.parsed.id} store: ${om}`);
                failedIds.add(item.parsed.id);
                folderSkippedCount++;
              }
            }
          }
        }

        // Keep only lightweight data in memory for threading
        for (const { parsed, threadable } of chunkParsed) {
          if (failedIds.has(parsed.id)) continue;
          const meta: MessageMeta = {
            id: parsed.id,
            rfcMessageId: threadable.messageId,
            labelIds: parsed.labelIds,
            isRead: parsed.isRead,
            isStarred: parsed.isStarred,
            hasAttachments: parsed.hasAttachments,
            subject: parsed.subject,
            snippet: parsed.snippet,
            date: parsed.date,
          };
          allMeta.set(parsed.id, meta);
          allThreadable.push(threadable);

          // Build cross-folder label map
          let labels = labelsByRfcId.get(threadable.messageId);
          if (!labels) {
            labels = new Set();
            labelsByRfcId.set(threadable.messageId, labels);
          }
          for (const lid of parsed.labelIds) {
            labels.add(lid);
          }
        }

        const storedThisChunk = chunkParsed.length - failedIds.size;
        folderStoredCount += storedThisChunk;
        storedCount += storedThisChunk;

        // Report progress after each chunk completes. `current` is the real
        // count against the real total, so the bar advances by the actual work
        // done instead of crawling against a whole-mailbox estimate.
        chunkEndProgress();

        // Durable per-chunk checkpoint: save how far we've gotten so a failure
        // in a later chunk of this folder can't reset progress back to zero.
        if (lastUid > 0) {
          try {
            await upsertFolderSyncState({
              account_id: accountId,
              folder_path: folder.raw_path,
              uidvalidity,
              last_uid: lastUid,
              modseq: null,
              last_sync_at: Math.floor(Date.now() / 1000),
            });
          } catch (ckErr) {
            console.warn(
              `[imapSync] Failed to persist chunk checkpoint for ${folder.path}:`,
              ckErr,
            );
          }
        }
      }

      totalMessagesFound += folderFetchedCount;
      fetchedTotal += uidsToFetch.length;

      if (folderSkippedCount > 0) {
        console.warn(
          `[imapSync] Folder ${folder.path}: skipped ${folderSkippedCount} messages after fetch errors`,
        );
      }

      if (dateFallbackCount > 0) {
        console.warn(
          `[imapSync] Folder ${folder.path}: ${dateFallbackCount}/${folderFetchedCount} messages had unparseable dates, using current time as fallback`,
        );
      }

      console.log(
        `[imapSync] Folder ${folder.path}: ${uidsToFetch.length} UIDs, ${folderFetchedCount} fetched, ${folderStoredCount} after date filter`,
      );

      if (syncErrors.length > 0) {
        await persistSyncError(
          JSON.stringify({
            at: Date.now(),
            folder: folder.path,
            skipped: folderSkippedCount,
            errors: syncErrors.slice(0, 5),
          }),
        );
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err ?? "Unknown error");
      console.error(`[imapSync] Failed to sync folder ${folder.path}:`, err);
      folderErrors.push(`${folder.path}: ${errMsg}`);
      if (isConnectionError(err)) {
        consecutiveFailures++;
      }
      await persistSyncError(
        JSON.stringify({
          at: Date.now(),
          folder: folder.path,
          error: errMsg,
          skipped: folderSkippedCount,
          details: syncErrors.slice(0, 5),
        }),
      );
      // Continue with next folder
    }

    // Durable checkpoint: persist whatever progress we actually reached, even if
    // the folder above threw. Together with the per-chunk checkpoints this means
    // a single bad message can never force a full re-download of the folder.
    if (lastUid > 0) {
      try {
        await upsertFolderSyncState({
          account_id: accountId,
          folder_path: folder.raw_path,
          uidvalidity,
          last_uid: lastUid,
          modseq: null,
          last_sync_at: Math.floor(Date.now() / 1000),
        });
      } catch (ckErr) {
        console.warn(
          `[imapSync] Failed to persist folder checkpoint for ${folder.path}:`,
          ckErr,
        );
      }
    }
  }

  // If no messages were stored and every folder failed, propagate the error
  if (storedCount === 0 && folderErrors.length > 0) {
    throw new Error(`All folders failed to sync: ${folderErrors[0]}`);
  }

  // ---------------------------------------------------------------------------
  // Phase 3: Thread messages (lightweight — only IDs + headers in memory)
  // ---------------------------------------------------------------------------
  onProgress?.({ phase: "threading", current: 0, total: allThreadable.length, fraction: 0.85 });
  const threadGroups = buildThreads(allThreadable);
  console.log(
    `[imapSync] Threading: ${allThreadable.length} messages → ${threadGroups.length} thread groups`,
  );

  // ---------------------------------------------------------------------------
  // Phase 4: Create thread records + batch-update message thread IDs
  // ---------------------------------------------------------------------------
  onProgress?.({ phase: "storing_threads", current: 0, total: threadGroups.length, fraction: 0.95 });

  for (let batchStart = 0; batchStart < threadGroups.length; batchStart += THREAD_BATCH_SIZE) {
    const batch = threadGroups.slice(batchStart, batchStart + THREAD_BATCH_SIZE);

    // Pre-check pending ops OUTSIDE the transaction to avoid nested DB issues
    const skippedThreadIds = new Set<string>();
    for (const group of batch) {
      const pendingOps = await getPendingOpsForResource(accountId, group.threadId);
      if (pendingOps.length > 0) {
        console.log(`[imapSync] Skipping thread ${group.threadId}: has ${pendingOps.length} pending local ops`);
        skippedThreadIds.add(group.threadId);
      }
    }

    await withTransaction(async () => {
      for (const group of batch) {
        if (skippedThreadIds.has(group.threadId)) continue;

        const messages = group.messageIds
          .map((id) => allMeta.get(id))
          .filter((m): m is MessageMeta => m !== undefined);

        if (messages.length === 0) continue;

        // Sort by date ascending
        messages.sort((a, b) => a.date - b.date);

        const firstMessage = messages[0]!;
        const lastMessage = messages[messages.length - 1]!;

        // Collect all label IDs including cross-folder copies
        const allLabelIds = new Set<string>();
        for (const msg of messages) {
          for (const lid of msg.labelIds) {
            allLabelIds.add(lid);
          }
          const extraLabels = labelsByRfcId.get(msg.rfcMessageId);
          if (extraLabels) {
            for (const lid of extraLabels) {
              allLabelIds.add(lid);
            }
          }
        }

        const isRead = messages.every((m) => m.isRead);
        const isStarred = messages.some((m) => m.isStarred);
        const hasAttachments = messages.some((m) => m.hasAttachments);

        await upsertThread({
          id: group.threadId,
          accountId,
          subject: firstMessage.subject,
          snippet: lastMessage.snippet,
          lastMessageAt: lastMessage.date,
          messageCount: messages.length,
          isRead,
          isStarred,
          isImportant: false,
          hasAttachments,
        });

        await setThreadLabels(accountId, group.threadId, [...allLabelIds]);

        // Batch-update thread IDs for all messages in this thread
        const messageIds = messages.map((m) => m.id);
        await updateMessageThreadIds(accountId, messageIds, group.threadId);
      }
    });

    onProgress?.({
      phase: "storing_threads",
      current: Math.min(batchStart + THREAD_BATCH_SIZE, threadGroups.length),
      total: threadGroups.length,
      fraction:
        threadGroups.length > 0
          ? 0.95 +
            0.05 * (Math.min(batchStart + THREAD_BATCH_SIZE, threadGroups.length) / threadGroups.length)
          : 1,
    });
  }

  // ---------------------------------------------------------------------------
  // Phase 5: Clean up orphaned placeholder threads
  // ---------------------------------------------------------------------------
  // Phase 2 created a placeholder thread per message (threadId = messageId).
  // Phase 4 merged messages into real threads and updated message thread IDs.
  // Placeholder threads that are no longer referenced by any final thread group
  // should be deleted to avoid ghost threads in the UI.
  const finalThreadIds = new Set(threadGroups.map((g) => g.threadId));
  const allMessageIds = new Set(allMeta.keys());
  let orphanCount = 0;
  for (const msgId of allMessageIds) {
    // If this message's placeholder ID isn't a final thread ID, it's orphaned
    if (!finalThreadIds.has(msgId)) {
      await deleteThread(accountId, msgId);
      orphanCount++;
    }
  }
  if (orphanCount > 0) {
    console.log(`[imapSync] Cleaned up ${orphanCount} orphaned placeholder threads`);
  }

  console.log(
    `[imapSync] Stored ${storedCount} messages in ${threadGroups.length} threads (found ${totalMessagesFound} on server)`,
  );

  // Only mark sync as complete if messages were stored OR no messages exist on server.
  if (storedCount > 0 || totalMessagesFound === 0) {
    await updateAccountSyncState(accountId, `imap-synced-${Date.now()}`);
    // Clear the durable error marker on a successful sync.
    try {
      await setSetting("imap_sync_last_error", "");
    } catch {
      /* best-effort diagnostics only */
    }
  } else {
    console.warn(
      `[imapSync] Found ${totalMessagesFound} messages on server but stored 0 — NOT marking sync as complete so it will be retried`,
    );
  }

  onProgress?.({
    phase: "done",
    current: storedCount,
    total: storedCount,
    fraction: 1,
  });

  return { messages: [] };
}

// ---------------------------------------------------------------------------
// Delta sync
// ---------------------------------------------------------------------------

/**
 * Apply CONDSTORE flag changes (read/starred/draft) reported for a folder to
 * the local message rows, then refresh the affected threads' read/star state.
 *
 * Threads with pending local operations are skipped so an in-flight optimistic
 * change (e.g. the user just marked something read offline) is not clobbered by
 * a slightly older server state.
 */
async function applyFlagUpdatesToFolder(
  accountId: string,
  folderPath: string,
  updates: { uid: number; is_read: boolean; is_starred: boolean; is_draft: boolean }[],
): Promise<void> {
  if (updates.length === 0) return;

  const rows = await getImapMessagesByUids(
    accountId,
    folderPath,
    updates.map((u) => u.uid),
  );
  if (!rows || rows.length === 0) return;

  const rowByUid = new Map(rows.map((r) => [r.imap_uid, r]));

  // Determine which affected threads have pending local ops (skip those).
  const affectedThreadIds = new Set(rows.map((r) => r.thread_id));
  const pendingThreads = new Set<string>();
  for (const threadId of affectedThreadIds) {
    try {
      const pending = await getPendingOpsForResource(accountId, threadId);
      if (pending.length > 0) pendingThreads.add(threadId);
    } catch {
      // If we can't check, be conservative and skip the thread.
      pendingThreads.add(threadId);
    }
  }

  // Group message ids by their target flag combination for one UPDATE each.
  const groups = new Map<string, { ids: string[]; isRead: boolean; isStarred: boolean }>();
  const touchedThreads = new Set<string>();
  for (const u of updates) {
    const row = rowByUid.get(u.uid);
    if (!row) continue; // message not cached locally (outside sync window)
    if (pendingThreads.has(row.thread_id)) continue;
    const key = `${u.is_read ? 1 : 0}:${u.is_starred ? 1 : 0}`;
    let group = groups.get(key);
    if (!group) {
      group = { ids: [], isRead: u.is_read, isStarred: u.is_starred };
      groups.set(key, group);
    }
    group.ids.push(row.id);
    touchedThreads.add(row.thread_id);
  }

  for (const group of groups.values()) {
    await updateMessageFlags(accountId, group.ids, group.isRead, group.isStarred);
  }
  for (const threadId of touchedThreads) {
    await recomputeThreadFlags(accountId, threadId);
  }

  if (touchedThreads.size > 0) {
    console.log(
      `[imapSync] CONDSTORE: applied flag updates to ${touchedThreads.size} thread(s) in ${folderPath}`,
    );
  }
}

/**
 * Expunge reconciliation: any local message whose UID no longer exists on the
 * server was deleted elsewhere (another device/client). We delete those rows
 * locally, then drop now-empty threads or recompute the survivors.
 *
 * `UID SEARCH ALL` returns every server UID (not just the sync window), so
 * local rows older than the window are preserved — only genuinely deleted mail
 * is removed.
 */
async function reconcileExpungedMessages(
  config: ImapConfig,
  accountId: string,
  folderPath: string,
): Promise<void> {
  const serverUidsRaw = await imapSearchAllUids(config, folderPath);
  const serverUids = new Set(Array.isArray(serverUidsRaw) ? serverUidsRaw : []);

  const localRows = (await getLocalImapMessagesForFolder(accountId, folderPath)) ?? [];
  if (localRows.length === 0) return;

  // Safety: never wipe a folder when the server returned no UIDs at all. An
  // empty `UID SEARCH ALL` can come from a transient/partial server response;
  // deleting everything on that would destroy local mail. A folder that was
  // genuinely emptied server-side simply has nothing left to reconcile.
  if (serverUids.size === 0) return;

  const missing = localRows.filter((r) => !serverUids.has(r.imap_uid));
  if (missing.length === 0) return;

  const affectedThreads = new Set(missing.map((r) => r.thread_id));
  const messageIds = missing.map((r) => r.id);
  await deleteMessagesByAccountAndIds(accountId, messageIds);

  for (const threadId of affectedThreads) {
    const remaining = await getMessagesForThread(accountId, threadId);
    if (remaining.length === 0) {
      await deleteThread(accountId, threadId);
    } else {
      await recomputeThreadAggregates(accountId, threadId);
      await recomputeThreadFlags(accountId, threadId);
    }
  }

  console.log(
    `[imapSync] Expunge reconcile ${folderPath}: removed ${missing.length} message(s) deleted on the server`,
  );
}

/**
 * Perform delta sync for an IMAP account.
 * Fetches only new messages since the last sync using stored UID state.
 */
export async function imapDeltaSync(
  accountId: string,
  daysBack = 90,
  onProgress?: ImapSyncProgressCallback,
): Promise<SyncResult> {
  const account = await getAccount(accountId);
  if (!account) {
    throw new Error(`Account ${accountId} not found`);
  }

  const config = buildImapConfig(account);

  onProgress?.({ phase: "checking", current: 0, total: 0 });

  // Get all folders we've synced before
  const syncStates = await getAllFolderSyncStates(accountId);

  // Also check for any new folders. Folder structure changes rarely, so
  // within the cache TTL we skip the LIST+STATUS round-trip and the
  // folder→label DB sync; imapDeltaCheck still reports new mail in the
  // already-known folders.
  let syncableFolders;
  const cachedFolders = getCachedFolders(accountId);
  if (cachedFolders) {
    syncableFolders = sortFoldersBySyncPriority(getSyncableFolders(cachedFolders));
  } else {
    onProgress?.({ phase: "folders", current: 0, total: 0 });
    const allFolders = await imapListFolders(config);
    setCachedFolders(accountId, allFolders);
    syncableFolders = sortFoldersBySyncPriority(getSyncableFolders(allFolders));
    await syncFoldersToLabels(accountId, syncableFolders, (current, total) => {
      onProgress?.({ phase: "folders", current, total });
    });
  }

  const syncStateMap = new Map(syncStates.map((s) => [s.folder_path, s]));

  const allParsed = new Map<string, ParsedMessage>();
  const allThreadable: ThreadableMessage[] = [];
  const allImapMsgs = new Map<string, ImapMessage>();
  const storedMessages: ParsedMessage[] = [];
  const notifiableMessages: ParsedMessage[] = [];
  let totalThreadable = 0;

  // Stream results into the DB instead of holding everything until the end:
  // when a priority folder (INBOX/Sent/Drafts/Junk) finishes, or once enough
  // messages accumulate, thread + store what we have right away. A slow
  // full-resync folder (e.g. UIDVALIDITY-changed Archive) then can't delay
  // new INBOX mail. Thread IDs are deterministic (root Message-ID based), so
  // flushing in batches never fragments conversations more than separate
  // delta runs already do.
  const flush = async (): Promise<void> => {
    if (allThreadable.length === 0) return;
    totalThreadable += allThreadable.length;

    // Build RFC Message-ID → labels map for cross-folder label merging
    const labelsByRfcId = new Map<string, Set<string>>();
    for (const threadable of allThreadable) {
      const parsed = allParsed.get(threadable.id);
      if (!parsed) continue;
      let labels = labelsByRfcId.get(threadable.messageId);
      if (!labels) {
        labels = new Set();
        labelsByRfcId.set(threadable.messageId, labels);
      }
      for (const lid of parsed.labelIds) {
        labels.add(lid);
      }
    }

    const threadGroups = buildThreads(allThreadable);
    const stored = await storeThreadsAndMessages(
      accountId,
      threadGroups,
      allParsed,
      allImapMsgs,
      labelsByRfcId,
    );
    storedMessages.push(...stored);

    allParsed.clear();
    allThreadable.length = 0;
    allImapMsgs.clear();
  };

  // Persist a folder's freshly-fetched messages and return the highest UID that
  // was actually WRITTEN to the DB. Callers advance the folder's high-water mark
  // (last_uid) only up to this value, so a message that was skipped (its thread
  // has pending local ops) or failed to store is re-fetched on the next cycle
  // instead of being silently dropped and skipped forever.
  const persistFolderMessages = async (
    labelId: string,
    messages: ImapMessage[],
  ): Promise<{ maxStoredUid: number; storedCount: number }> => {
    if (messages.length === 0) return { maxStoredUid: 0, storedCount: 0 };

    const uidByParsedId = new Map<string, number>();
    for (const msg of messages) {
      const { parsed, threadable } = imapMessageToParsedMessage(msg, accountId, labelId);
      allParsed.set(parsed.id, parsed);
      allThreadable.push(threadable);
      allImapMsgs.set(parsed.id, msg);
      uidByParsedId.set(parsed.id, msg.uid);
    }

    const before = storedMessages.length;
    await flush();
    const newlyStored = storedMessages.slice(before);

    let maxStoredUid = 0;
    for (const parsed of newlyStored) {
      const uid = uidByParsedId.get(parsed.id);
      if (uid !== undefined && uid > maxStoredUid) maxStoredUid = uid;
    }

    deltaFetched += messages.length;
    reportDeltaMessages();

    return { maxStoredUid, storedCount: newlyStored.length };
  };

  // Separate folders into new (no saved state) vs existing (have saved state)
  const newFolders = syncableFolders.filter((f) => !syncStateMap.has(f.raw_path));
  const existingFolders = syncableFolders.filter((f) => syncStateMap.has(f.raw_path));

  // Lazy sync (default on): new non-priority folders stay unsynced (no
  // folder_sync_state row) until the user opens them — syncImapFolderNow then
  // fetches them on demand. Folders that already have a sync state always
  // keep delta-syncing below.
  const lazySync = (await getSetting("imap_lazy_sync")) !== "false";

  // Handle new folders: search for UIDs then fetch in chunks
  let consecutiveFailures = 0;
  const deltaFolderErrors: string[] = [];
  let deltaFetched = 0;
  const reportDeltaMessages = () =>
    onProgress?.({ phase: "messages", current: deltaFetched, total: 0 });
  for (const folder of newFolders) {
    // Lazy sync: non-priority folders wait until the user opens them.
    if (lazySync && !isEagerSyncFolder(folder)) {
      continue;
    }

    // Circuit breaker: skip remaining new folders after too many failures
    if (consecutiveFailures >= CIRCUIT_BREAKER_MAX_FAILURES) {
      console.warn(
        `[imapSync] Delta sync circuit breaker: ${consecutiveFailures} consecutive failures, skipping remaining new folders`,
      );
      break;
    }
    if (consecutiveFailures >= CIRCUIT_BREAKER_THRESHOLD) {
      await delay(CIRCUIT_BREAKER_DELAY_MS);
    }

    const folderMapping = mapFolderToLabel(folder);
    try {
      const sinceDate = computeSinceDate(daysBack);
      const searchResult = await imapSearchFolder(config, folder.raw_path, sinceDate);
      consecutiveFailures = 0;

      if (searchResult.uids.length === 0) continue;

      const { messages, uidvalidity } = await fetchMessagesInBatches(
        config,
        folder.raw_path,
        searchResult.uids,
      );
      if (messages.length === 0) continue;

      const { maxStoredUid } = await persistFolderMessages(
        folderMapping.labelId,
        messages,
      );

      await upsertFolderSyncState({
        account_id: accountId,
        folder_path: folder.raw_path,
        uidvalidity: uidvalidity ?? searchResult.folder_status.uidvalidity,
        last_uid: maxStoredUid,
        modseq: searchResult.folder_status.highest_modseq ?? null,
        last_sync_at: Math.floor(Date.now() / 1000),
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err ?? "Unknown error");
      console.error(`Delta sync failed for new folder ${folder.path}:`, err);
      deltaFolderErrors.push(`${folder.path}: ${errMsg}`);
      if (isConnectionError(err)) {
        consecutiveFailures++;
      }
    }
  }

  // Batch-check existing folders in a single IMAP connection.
  // Falls back to per-folder checks if the batch command fails.
  if (existingFolders.length > 0) {
    const deltaRequests: DeltaCheckRequest[] = existingFolders.map((folder) => {
      const savedState = syncStateMap.get(folder.raw_path)!;
      return {
        folder: folder.raw_path,
        last_uid: savedState.last_uid,
        uidvalidity: savedState.uidvalidity ?? 0,
      };
    });

    let deltaResultMap: Map<string, DeltaCheckResult>;
    try {
      const deltaResults = await imapDeltaCheck(config, deltaRequests);
      deltaResultMap = new Map(deltaResults.map((r) => [r.folder, r]));
      console.log(`[imapSync] Batch delta check: ${deltaResults.length}/${existingFolders.length} folders checked`);
    } catch (err) {
      // Batch check failed — fall back to per-folder checks
      console.warn(`[imapSync] Batch delta check failed, falling back to per-folder:`, err);
      deltaResultMap = new Map();
      for (const folder of existingFolders) {
        const savedState = syncStateMap.get(folder.raw_path)!;
        try {
          const currentStatus = await imapGetFolderStatus(config, folder.raw_path);
          const uidvalidityChanged =
            savedState.uidvalidity !== null &&
            currentStatus.uidvalidity !== savedState.uidvalidity;

          if (uidvalidityChanged) {
            deltaResultMap.set(folder.raw_path, {
              folder: folder.raw_path,
              uidvalidity: currentStatus.uidvalidity,
              new_uids: [],
              uidvalidity_changed: true,
            });
          } else {
            const newUids = await imapFetchNewUids(config, folder.raw_path, savedState.last_uid);
            deltaResultMap.set(folder.raw_path, {
              folder: folder.raw_path,
              uidvalidity: currentStatus.uidvalidity,
              new_uids: newUids,
              uidvalidity_changed: false,
            });
          }
        } catch (folderErr) {
          console.error(`[imapSync] Per-folder check failed for ${folder.path}:`, folderErr);
        }
      }
    }

    for (const folder of existingFolders) {
      const folderMapping = mapFolderToLabel(folder);
      const savedState = syncStateMap.get(folder.raw_path)!;
      const deltaResult = deltaResultMap.get(folder.raw_path);

      if (!deltaResult) continue;

      // Expunge reconciliation: remove local rows for mail deleted on the
      // server by another client. Throttled per folder, eager folders only.
      // Runs before the delta handling so the various `continue` paths below
      // (no-change / UIDVALIDITY resync) don't skip it.
      if (isEagerSyncFolder(folder)) {
        const key = `${accountId}:${folder.raw_path}`;
        const now = Date.now();
        const lastCheck = expungeCheckedAt.get(key) ?? 0;
        if (now - lastCheck >= EXPUNGE_CHECK_INTERVAL_MS) {
          expungeCheckedAt.set(key, now);
          try {
            await reconcileExpungedMessages(config, accountId, folder.raw_path);
          } catch (expErr) {
            console.warn(
              `[imapSync] Expunge reconcile failed for ${folder.path}:`,
              expErr,
            );
          }
        }
      }

      try {
        if (deltaResult.uidvalidity_changed) {
          // UIDVALIDITY changed — full resync of this folder
          console.warn(
            `UIDVALIDITY changed for folder ${folder.path} ` +
              `(was ${savedState.uidvalidity}, now ${deltaResult.uidvalidity}). ` +
              `Doing full resync of this folder.`,
          );
          const sinceDate = computeSinceDate(daysBack);
          const searchResult = await imapSearchFolder(config, folder.raw_path, sinceDate);
          if (searchResult.uids.length === 0) continue;

          const { messages, uidvalidity } = await fetchMessagesInBatches(
            config,
            folder.raw_path,
            searchResult.uids,
          );

          const { maxStoredUid } = await persistFolderMessages(
            folderMapping.labelId,
            messages,
          );

          await upsertFolderSyncState({
            account_id: accountId,
            folder_path: folder.raw_path,
            uidvalidity: uidvalidity ?? searchResult.folder_status.uidvalidity,
            last_uid: maxStoredUid,
            modseq: searchResult.folder_status.highest_modseq ?? null,
            last_sync_at: Math.floor(Date.now() / 1000),
          });
          continue;
        }

        // Normal delta: apply CONDSTORE flag changes (independent of new UIDs)
        // then fetch the new UIDs returned by the delta check.
        const highestModseq = deltaResult.highest_modseq ?? null;
        const sinceModseq = savedState.modseq;
        // Flag changes only apply when we already have a baseline modseq to
        // compare against. When modseq is null we instead bootstrap the
        // baseline below (so flag sync starts from the next cycle onward).
        const modseqAdvanced =
          sinceModseq !== null && highestModseq !== null && highestModseq > sinceModseq;
        const modseqBootstrap = sinceModseq === null && highestModseq !== null;

        if (modseqAdvanced) {
          try {
            const flagResult = await imapFetchFlagUpdates(
              config,
              folder.raw_path,
              sinceModseq,
            );
            if (flagResult.condstore_supported) {
              await applyFlagUpdatesToFolder(
                accountId,
                folder.raw_path,
                flagResult.updates,
              );
            }
          } catch (flagErr) {
            console.warn(
              `[imapSync] CONDSTORE flag sync failed for ${folder.path}:`,
              flagErr,
            );
          }
        }

        if (deltaResult.new_uids.length === 0 && !modseqAdvanced && !modseqBootstrap) {
          continue;
        }

        let nextLastUid = savedState.last_uid;
        let nextUidvalidity = savedState.uidvalidity ?? deltaResult.uidvalidity;

        if (deltaResult.new_uids.length > 0) {
          const { messages, uidvalidity } = await fetchMessagesInBatches(
            config,
            folder.raw_path,
            deltaResult.new_uids,
          );

          const beforePersist = storedMessages.length;
          const { maxStoredUid } = await persistFolderMessages(
            folderMapping.labelId,
            messages,
          );

          // New unread INBOX mail is a notification candidate. Other folders
          // (Sent, Archive, user folders) never notify.
          if (folderMapping.labelId === "INBOX") {
            for (const stored of storedMessages.slice(beforePersist)) {
              if (!stored.isRead) notifiableMessages.push(stored);
            }
          }

          nextLastUid = Math.max(savedState.last_uid, maxStoredUid);
          nextUidvalidity = uidvalidity ?? nextUidvalidity;
        }

        await upsertFolderSyncState({
          account_id: accountId,
          folder_path: folder.raw_path,
          uidvalidity: nextUidvalidity,
          last_uid: nextLastUid,
          modseq: highestModseq ?? savedState.modseq ?? null,
          last_sync_at: Math.floor(Date.now() / 1000),
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err ?? "Unknown error");
        console.error(`Delta sync failed for folder ${folder.path}:`, err);
        deltaFolderErrors.push(`${folder.path}: ${errMsg}`);
      }
    }
  }

  // If no new messages found and every folder errored, propagate the error
  if (totalThreadable === 0 && deltaFolderErrors.length > 0) {
    throw new Error(`All folders failed to sync: ${deltaFolderErrors[0]}`);
  }

  // Final flush for everything accumulated after the last per-folder flush.
  await flush();

  if (notifiableMessages.length > 0) {
    await notifyNewImapMessages(accountId, notifiableMessages).catch((err) => {
      console.error("[imapSync] Failed to send new-mail notifications:", err);
    });
  }

  if (totalThreadable === 0) {
    return { messages: [] };
  }

  // Update sync state timestamp
  await updateAccountSyncState(accountId, `imap-synced-${Date.now()}`);

  return { messages: storedMessages };
}

/**
 * Decide and send desktop notifications for freshly synced unread INBOX mail.
 * Uses the same Jet-aware policy as the Gmail delta sync.
 */
async function notifyNewImapMessages(
  accountId: string,
  messages: ParsedMessage[],
): Promise<void> {
  if (messages.length === 0) return;

  const smartEnabled = (await getSetting("smart_notifications")) !== "false";
  const allowedCategories = new Set(
    ((await getSetting("notify_categories")) ?? "Primary")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const useJet = (await getSetting("smart_notify_use_jet")) !== "false";
  const vipSenders = smartEnabled ? await getVipSenders(accountId) : new Set<string>();
  const mutedThreadIds = await getMutedThreadIds(accountId);

  const seen = new Set<string>();
  for (const message of messages) {
    if (seen.has(message.id)) continue;
    seen.add(message.id);

    if (!message.threadId || mutedThreadIds.has(message.threadId)) continue;

    const threadPriority = await getThreadPriority(accountId, message.threadId)
      .then((p) => p?.priority ?? null)
      .catch(() => null);
    const threadCategory = await getThreadCategory(accountId, message.threadId);

    const shouldNotify = await shouldNotifyForNewMessage({
      accountId,
      threadId: message.threadId,
      fromAddress: message.fromAddress ?? undefined,
      fromName: message.fromName ?? undefined,
      subject: message.subject ?? undefined,
      snippet: message.snippet ?? undefined,
      threadCategory,
      threadPriority,
      smartEnabled,
      allowedCategories,
      vipSenders,
      useJet,
    });

    if (shouldNotify) {
      const sender = message.fromName ?? message.fromAddress ?? "Unknown";
      queueNewEmailNotification(
        sender,
        message.subject ?? "",
        message.threadId,
        accountId,
        message.fromAddress ?? undefined,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// On-demand single-folder sync (lazy sync)
// ---------------------------------------------------------------------------

/** In-flight on-demand folder syncs, keyed by `${accountId}:${folderPath}`. */
const folderSyncInFlight = new Map<string, Promise<{ stored: number }>>();

/**
 * Sync a single IMAP folder on demand (lazy sync trigger): search → fetch →
 * thread → store, then write the folder's sync state so future delta syncs
 * keep it fresh. Concurrent calls for the same folder share one run. The
 * folder's label is expected to exist already (created for every folder
 * during LIST/syncFoldersToLabels).
 */
export function syncImapFolderNow(
  accountId: string,
  folderPath: string,
): Promise<{ stored: number }> {
  const key = `${accountId}:${folderPath}`;
  const existing = folderSyncInFlight.get(key);
  if (existing) return existing;
  const run = syncImapFolderNowInternal(accountId, folderPath).finally(() => {
    folderSyncInFlight.delete(key);
  });
  folderSyncInFlight.set(key, run);
  return run;
}

async function syncImapFolderNowInternal(
  accountId: string,
  folderPath: string,
): Promise<{ stored: number }> {
  const account = await getAccount(accountId);
  if (!account || account.provider !== "imap") {
    throw new Error(`Account ${accountId} is not an IMAP account`);
  }
  const config = buildImapConfig(account);
  const syncPeriodStr = await getSetting("sync_period_days");
  const globalSyncDays = syncPeriodStr ? parseInt(syncPeriodStr, 10) : 90;
  const daysBack = account.sync_period_days ?? globalSyncDays;

  // Resolve the folder object (with real special-use flags) from the folder
  // list so label mapping stays consistent with the full sync.
  let folder = (getCachedFolders(accountId) ?? []).find(
    (f) => f.raw_path === folderPath || f.path === folderPath,
  );
  if (!folder) {
    const allFolders = await imapListFolders(config);
    setCachedFolders(accountId, allFolders);
    folder = allFolders.find((f) => f.raw_path === folderPath || f.path === folderPath);
  }
  if (!folder) {
    throw new Error(`Folder not found: ${folderPath}`);
  }

  const folderMapping = mapFolderToLabel(folder);
  const searchResult = await imapSearchFolder(
    config,
    folder.raw_path,
    computeSinceDate(daysBack),
  );

  const allParsed = new Map<string, ParsedMessage>();
  const allThreadable: ThreadableMessage[] = [];
  const allImapMsgs = new Map<string, ImapMessage>();
  let lastUid = 0;

  if (searchResult.uids.length > 0) {
    const { messages } = await fetchMessagesInBatches(
      config,
      folder.raw_path,
      searchResult.uids,
    );

    for (const msg of messages) {
      const { parsed, threadable } = imapMessageToParsedMessage(
        msg,
        accountId,
        folderMapping.labelId,
      );
      allParsed.set(parsed.id, parsed);
      allThreadable.push(threadable);
      allImapMsgs.set(parsed.id, msg);
    }
  }

  let stored = 0;
  if (allThreadable.length > 0) {
    // Same cross-folder label merging the full syncs use.
    const labelsByRfcId = new Map<string, Set<string>>();
    for (const threadable of allThreadable) {
      const parsed = allParsed.get(threadable.id);
      if (!parsed) continue;
      let labels = labelsByRfcId.get(threadable.messageId);
      if (!labels) {
        labels = new Set();
        labelsByRfcId.set(threadable.messageId, labels);
      }
      for (const lid of parsed.labelIds) {
        labels.add(lid);
      }
    }

    const threadGroups = buildThreads(allThreadable);
    const storedMessages = await storeThreadsAndMessages(
      accountId,
      threadGroups,
      allParsed,
      allImapMsgs,
      labelsByRfcId,
    );
    stored = storedMessages.length;

    // Advance the high-water mark only to the highest UID actually persisted,
    // so messages skipped this run (pending local ops) are retried next time.
    for (const parsed of storedMessages) {
      const uid = allImapMsgs.get(parsed.id)?.uid;
      if (uid !== undefined && uid > lastUid) lastUid = uid;
    }
  }

  // Mark the folder as synced so future delta syncs keep it fresh.
  await upsertFolderSyncState({
    account_id: accountId,
    folder_path: folder.raw_path,
    uidvalidity: searchResult.folder_status.uidvalidity,
    last_uid: lastUid,
    modseq: searchResult.folder_status.highest_modseq ?? null,
    last_sync_at: Math.floor(Date.now() / 1000),
  });

  // Refresh UI (thread lists listen for this event).
  window.dispatchEvent(new Event("velo-sync-done"));

  return { stored };
}
