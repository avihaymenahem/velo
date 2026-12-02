import { GmailClient } from "./client";
import { parseGmailMessage, type ParsedMessage } from "./messageParser";
import { upsertLabel } from "../db/labels";
import { upsertThread, setThreadLabels } from "../db/threads";
import { upsertMessage } from "../db/messages";
import { upsertAttachment } from "../db/attachments";
import { updateAccountSyncState } from "../db/accounts";
import { withTransaction } from "../db/connection";
import { shouldNotifyForNewMessage, queueNewEmailNotification } from "../notifications/notificationManager";
import { applyFiltersToMessages } from "../filters/filterEngine";
import { getSetting } from "../db/settings";
import { getMutedThreadIds } from "../db/threads";
import { getThreadCategory } from "../db/threadCategories";
import { getThreadPriority } from "../db/threadPriorities";
import { getVipSenders } from "../db/notificationVips";
import { getPendingOpsForResource } from "../db/pendingOperations";

async function loadAutoArchiveCategories(): Promise<Set<string>> {
  const raw = await getSetting("auto_archive_categories");
  if (!raw) return new Set();
  return new Set(raw.split(",").map((s) => s.trim()).filter(Boolean));
}

export interface SyncProgress {
  phase: "labels" | "folders" | "threads" | "messages" | "checking" | "done";
  current: number;
  total: number;
  /**
   * Optional overall progress for this account, 0–1. When a sync driver knows
   * the true phase ordering and costs (e.g. IMAP: folders → messages → threads),
   * it reports this directly so the bar is monotonic. When omitted, the
   * aggregator falls back to weighting `current`/`total` by phase.
   */
  fraction?: number;
  /** Folder currently being synced (IMAP), for display. */
  folder?: string;
}

export type SyncProgressCallback = (progress: SyncProgress) => void;

/**
 * Store a fetched thread's data (messages, labels, attachments) into the local DB.
 * Optionally pass autoArchiveCategories and client to enable auto-archiving.
 */
async function processAndStoreThread(
  thread: { id: string },
  accountId: string,
  parsedMessages: ParsedMessage[],
  client?: GmailClient,
  autoArchiveCategories?: Set<string>,
): Promise<void> {
  const lastMessage = parsedMessages[parsedMessages.length - 1]!;
  const firstMessage = parsedMessages[0]!;

  const allLabelIds = new Set<string>();
  for (const msg of parsedMessages) {
    for (const lid of msg.labelIds) {
      allLabelIds.add(lid);
    }
  }

  const isRead = parsedMessages.every((m) => m.isRead);
  const isStarred = parsedMessages.some((m) => m.isStarred);
  const isImportant = allLabelIds.has("IMPORTANT");
  const hasAttachments = parsedMessages.some((m) => m.hasAttachments);

  // Store the thread, its labels, messages and attachments in a single
  // transaction — one fsync per thread instead of one per statement.
  await withTransaction(async () => {
    await upsertThread({
      id: thread.id,
      accountId,
      subject: firstMessage.subject,
      snippet: lastMessage.snippet,
      lastMessageAt: lastMessage.date,
      messageCount: parsedMessages.length,
      isRead,
      isStarred,
      isImportant,
      hasAttachments,
    });

    await setThreadLabels(accountId, thread.id, [...allLabelIds]);

    for (const parsed of parsedMessages) {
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
    }
  });

  // Rule-based categorization for inbox threads
  if (allLabelIds.has("INBOX")) {
    const { getThreadCategoryWithManual, setThreadCategory } = await import("@/services/db/threadCategories");
    const existing = await getThreadCategoryWithManual(accountId, thread.id);
    // Skip if manually categorized
    if (!existing || !existing.isManual) {
      const { classify } = await import("@/services/classifier");
      const result = classify({
        threadId: thread.id,
        labelIds: [...allLabelIds],
        fromAddress: lastMessage.fromAddress,
        listUnsubscribe: lastMessage.listUnsubscribe,
      });
      const category = result.category;
      await setThreadCategory(accountId, thread.id, category, false, {
        source: result.source,
        matchedRuleId: result.ruleId ?? null,
      });

      // Auto-archive if category matches
      if (client && autoArchiveCategories && autoArchiveCategories.has(category) && category !== "Primary") {
        try {
          await client.modifyThread(thread.id, undefined, ["INBOX"]);
          allLabelIds.delete("INBOX");
          await setThreadLabels(accountId, thread.id, [...allLabelIds]);
        } catch (err) {
          console.error(`Failed to auto-archive thread ${thread.id}:`, err);
        }
      }

      // Hold thread if delivery schedule is active for this category
      if (category !== "Primary") {
        try {
          const { getBundleRule, holdThread, getNextDeliveryTime } = await import("@/services/db/bundleRules");
          const rule = await getBundleRule(accountId, category);
          if (rule?.delivery_enabled && rule.delivery_schedule) {
            const schedule = JSON.parse(rule.delivery_schedule);
            const heldUntil = getNextDeliveryTime(schedule);
            await holdThread(accountId, thread.id, category, heldUntil);
          }
        } catch (err) {
          console.error(`Failed to check bundle rule for thread ${thread.id}:`, err);
        }
      }
    }
  }
}

/**
 * Sync all labels for an account.
 */
export async function syncLabels(
  client: GmailClient,
  accountId: string,
): Promise<void> {
  const response = await client.listLabels();
  await Promise.all(response.labels.map((label) =>
    upsertLabel({
      id: label.id,
      accountId,
      name: label.name,
      type: label.type,
      colorBg: label.color?.backgroundColor ?? null,
      colorFg: label.color?.textColor ?? null,
    }),
  ));
}

/**
 * Perform an initial full sync: fetch all threads from the last N days.
 */
export async function initialSync(
  client: GmailClient,
  accountId: string,
  daysBack = 90,
  onProgress?: SyncProgressCallback,
): Promise<void> {
  // Phase 1: Sync labels
  onProgress?.({ phase: "labels", current: 0, total: 1 });
  await syncLabels(client, accountId);
  onProgress?.({ phase: "labels", current: 1, total: 1 });

  // Phase 2: Fetch thread list
  const afterDate = new Date();
  afterDate.setDate(afterDate.getDate() - daysBack);
  const afterStr = `${afterDate.getFullYear()}/${afterDate.getMonth() + 1}/${afterDate.getDate()}`;

  const threadStubs: { id: string }[] = [];
  let pageToken: string | undefined;

  onProgress?.({ phase: "threads", current: 0, total: 0 });

  do {
    const response = await client.listThreads({
      maxResults: 100,
      pageToken,
      q: `after:${afterStr}`,
    });

    if (response.threads) {
      threadStubs.push(...response.threads.map((t) => ({ id: t.id })));
    }

    pageToken = response.nextPageToken;
    onProgress?.({
      phase: "threads",
      current: threadStubs.length,
      total: threadStubs.length + (pageToken ? 100 : 0), // estimate
    });
  } while (pageToken);

  // Phase 3: Fetch and store each thread's details
  let historyId = "0";

  // Load auto-archive categories once for the whole sync
  const autoArchiveCategories = await loadAutoArchiveCategories();

  let progress = 0;
  await parallelLimit(
    threadStubs.map((stub) => async () => {
      onProgress?.({
        phase: "messages",
        current: ++progress,
        total: threadStubs.length,
      });

      try {
        const thread = await client.getThread(stub.id, "full");

        if (BigInt(thread.historyId) > BigInt(historyId)) {
          historyId = thread.historyId;
        }

        if (!thread.messages || thread.messages.length === 0) return;

        const parsedMessages = thread.messages.map(parseGmailMessage);
        await processAndStoreThread(thread, accountId, parsedMessages, client, autoArchiveCategories);
      } catch (err) {
        console.error(`Failed to sync thread ${stub.id}:`, err);
      }
    }),
    10,
  );

  // Store the latest history ID for delta sync
  await updateAccountSyncState(accountId, historyId);

  onProgress?.({
    phase: "done",
    current: threadStubs.length,
    total: threadStubs.length,
  });
}

/**
 * Delta sync: fetch only changes since last sync using history API.
 */
/**
 * Process a batch of promises with limited concurrency.
 */
async function parallelLimit<T>(
  tasks: (() => Promise<T>)[],
  limit: number,
): Promise<T[]> {
  const results: T[] = [];
  let index = 0;

  async function next(): Promise<void> {
    while (index < tasks.length) {
      const i = index++;
      results[i] = await tasks[i]!();
    }
  }

  const workers = Array.from({ length: Math.min(limit, tasks.length) }, () => next());
  await Promise.all(workers);
  return results;
}

/**
 * Delta sync: fetch only changes since last sync using history API.
 */
export async function deltaSync(
  client: GmailClient,
  accountId: string,
  lastHistoryId: string,
  onProgress?: SyncProgressCallback,
): Promise<void> {
  try {
    onProgress?.({ phase: "checking", current: 0, total: 0 });
    // Paginate through all history pages
    const affectedThreadIds = new Set<string>();
    const newInboxMessageIds = new Set<string>();
    let latestHistoryId = lastHistoryId;
    let pageToken: string | undefined;

    do {
      const response = await client.getHistory(lastHistoryId, undefined, pageToken);
      latestHistoryId = response.historyId;

      if (response.history) {
        for (const item of response.history) {
          if (item.messagesAdded) {
            for (const added of item.messagesAdded) {
              affectedThreadIds.add(added.message.threadId);
              // Track new unread inbox messages for notifications
              const labels = added.message.labelIds ?? [];
              if (labels.includes("INBOX") && labels.includes("UNREAD")) {
                newInboxMessageIds.add(added.message.id);
              }
            }
          }
          if (item.messagesDeleted) {
            for (const deleted of item.messagesDeleted) {
              affectedThreadIds.add(deleted.message.threadId);
            }
          }
          if (item.labelsAdded) {
            for (const labeled of item.labelsAdded) {
              affectedThreadIds.add(labeled.message.threadId);
            }
          }
          if (item.labelsRemoved) {
            for (const unlabeled of item.labelsRemoved) {
              affectedThreadIds.add(unlabeled.message.threadId);
            }
          }
        }
      }

      pageToken = response.nextPageToken;
    } while (pageToken);

    if (affectedThreadIds.size === 0) {
      await updateAccountSyncState(accountId, latestHistoryId);
      return;
    }

    // Load settings once for the whole sync cycle
    const autoArchiveCategories = await loadAutoArchiveCategories();
    const mutedThreadIds = await getMutedThreadIds(accountId);
    const smartNotifications = (await getSetting("smart_notifications")) !== "false";
    const notifyCategories = new Set(
      ((await getSetting("notify_categories")) ?? "Primary").split(",").map((s) => s.trim()).filter(Boolean),
    );
    const vipSenders = smartNotifications ? await getVipSenders(accountId) : new Set<string>();
    const smartNotifyUseJet = (await getSetting("smart_notify_use_jet")) !== "false";

    // Re-fetch affected threads in parallel (max 5 concurrent)
    const threadIds = [...affectedThreadIds];
    const notificationTasks: Promise<void>[] = [];
    let deltaProgress = 0;
    await parallelLimit(
      threadIds.map((threadId) => async () => {
        onProgress?.({ phase: "messages", current: ++deltaProgress, total: threadIds.length });
        try {
          // Skip metadata overwrite for threads with pending local changes
          const pendingOps = await getPendingOpsForResource(accountId, threadId);
          if (pendingOps.length > 0) {
            console.log(`[deltaSync] Skipping thread ${threadId}: has ${pendingOps.length} pending local ops`);
            return;
          }

          const thread = await client.getThread(threadId, "full");

          if (!thread.messages || thread.messages.length === 0) return;

          const parsedMessages = thread.messages.map(parseGmailMessage);
          await processAndStoreThread(thread, accountId, parsedMessages, client, autoArchiveCategories);

          // Auto-archive muted threads that reappear in INBOX
          if (mutedThreadIds.has(threadId)) {
            const hasInbox = parsedMessages.some((m) => m.labelIds.includes("INBOX"));
            if (hasInbox) {
              try {
                await client.modifyThread(threadId, undefined, ["INBOX"]);
                await setThreadLabels(accountId, threadId,
                  [...new Set(parsedMessages.flatMap((m) => m.labelIds))].filter((l) => l !== "INBOX"),
                );
              } catch (err) {
                console.error(`Failed to auto-archive muted thread ${threadId}:`, err);
              }
            }
          }

          // Send desktop notifications for new unread inbox messages (smart-filtered)
          // Skip notifications for muted threads. Decided asynchronously so a
          // local Jet call never blocks storing the rest of the sync.
          for (const parsed of parsedMessages) {
            if (newInboxMessageIds.has(parsed.id) && !mutedThreadIds.has(threadId)) {
              const fromAddr = parsed.fromAddress ?? undefined;
              notificationTasks.push(
                (async () => {
                  try {
                    const threadPriority = await getThreadPriority(accountId, threadId)
                      .then((p) => p?.priority ?? null)
                      .catch(() => null);
                    const threadCategory = await getThreadCategory(accountId, threadId);
                    const shouldNotify = await shouldNotifyForNewMessage({
                      accountId,
                      threadId,
                      fromAddress: fromAddr,
                      fromName: parsed.fromName ?? undefined,
                      subject: parsed.subject ?? undefined,
                      snippet: parsed.snippet,
                      threadCategory,
                      threadPriority,
                      smartEnabled: smartNotifications,
                      allowedCategories: notifyCategories,
                      vipSenders,
                      useJet: smartNotifyUseJet,
                    });
                    if (shouldNotify) {
                      const sender = parsed.fromName ?? parsed.fromAddress ?? "Unknown";
                      queueNewEmailNotification(
                        sender,
                        parsed.subject ?? "",
                        parsed.threadId,
                        accountId,
                        fromAddr,
                      );
                    }
                  } catch (err) {
                    console.error(`Failed to decide notification for thread ${threadId}:`, err);
                  }
                })(),
              );
            }
          }

          // Apply filters to new inbox messages in this thread
          const newMessages = parsedMessages.filter((m) => newInboxMessageIds.has(m.id));
          if (newMessages.length > 0) {
            try {
              await applyFiltersToMessages(accountId, newMessages);
            } catch (err) {
              console.error(`Failed to apply filters to thread ${threadId}:`, err);
            }

            // Apply smart labels (fire-and-forget, non-blocking)
            import("@/services/smartLabels/smartLabelManager")
              .then(({ applySmartLabelsToMessages }) => applySmartLabelsToMessages(accountId, newMessages))
              .catch((err) => console.error("Smart label error:", err));
          }
        } catch (err) {
          console.error(`Failed to re-sync thread ${threadId}:`, err);
        }
      }),
      10,
    );

    await Promise.allSettled(notificationTasks);
    await updateAccountSyncState(accountId, latestHistoryId);
  } catch (err) {
    // historyId might be too old — need full re-sync
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("404") || message.includes("historyId")) {
      console.warn("History ID expired, triggering full re-sync");
      throw new Error("HISTORY_EXPIRED");
    }
    throw err;
  }
}
