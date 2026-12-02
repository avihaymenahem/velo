import { getDb } from "./connection";

export type ThreadSort = "date" | "priority";

const PRIORITY_ORDER_SQL =
  "CASE WHEN tp.priority = 'urgent' THEN 0 WHEN tp.priority = 'action' THEN 1 ELSE 2 END";

const threadOrderClause = (sort: ThreadSort): string =>
  sort === "priority"
    ? `t.is_pinned DESC, ${PRIORITY_ORDER_SQL}, t.last_message_at DESC`
    : "t.is_pinned DESC, t.last_message_at DESC";

export interface DbThread {
  id: string;
  account_id: string;
  subject: string | null;
  snippet: string | null;
  last_message_at: number | null;
  message_count: number;
  is_read: number;
  is_starred: number;
  is_important: number;
  has_attachments: number;
  is_snoozed: number;
  snooze_until: number | null;
  is_pinned: number;
  is_muted: number;
  from_name: string | null;
  from_address: string | null;
  priority?: string | null;
  priority_reason?: string | null;
}

export async function getThreadsForAccount(
  accountId: string,
  labelId?: string,
  limit = 50,
  offset = 0,
  sort: ThreadSort = "date",
): Promise<DbThread[]> {
  const db = await getDb();
  if (labelId) {
    return db.select<DbThread[]>(
      `SELECT t.*, m.from_name, m.from_address, tp.priority as priority, tp.reason as priority_reason FROM threads t
       INNER JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id
       LEFT JOIN thread_priorities tp ON tp.account_id = t.account_id AND tp.thread_id = t.id
       LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
         AND m.date = (SELECT MAX(m2.date) FROM messages m2 WHERE m2.account_id = t.account_id AND m2.thread_id = t.id)
       WHERE t.account_id = $1 AND tl.label_id = $2
       GROUP BY t.account_id, t.id
       ORDER BY ${threadOrderClause(sort)}
       LIMIT $3 OFFSET $4`,
      [accountId, labelId, limit, offset],
    );
  }
  return db.select<DbThread[]>(
    `SELECT t.*, m.from_name, m.from_address, tp.priority as priority, tp.reason as priority_reason FROM threads t
     LEFT JOIN thread_priorities tp ON tp.account_id = t.account_id AND tp.thread_id = t.id
     LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
       AND m.date = (SELECT MAX(m2.date) FROM messages m2 WHERE m2.account_id = t.account_id AND m2.thread_id = t.id)
     WHERE t.account_id = $1
     ORDER BY ${threadOrderClause(sort)} LIMIT $2 OFFSET $3`,
    [accountId, limit, offset],
  );
}

export async function getThreadsForCategory(
  accountId: string,
  category: string,
  limit = 50,
  offset = 0,
  sort: ThreadSort = "date",
): Promise<DbThread[]> {
  const db = await getDb();
  if (category === "Primary") {
    // Primary includes threads with NULL category (uncategorized)
    return db.select<DbThread[]>(
      `SELECT t.*, m.from_name, m.from_address, tp.priority as priority, tp.reason as priority_reason FROM threads t
       INNER JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id
       LEFT JOIN thread_categories tc ON tc.account_id = t.account_id AND tc.thread_id = t.id
       LEFT JOIN thread_priorities tp ON tp.account_id = t.account_id AND tp.thread_id = t.id
       LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
         AND m.date = (SELECT MAX(m2.date) FROM messages m2 WHERE m2.account_id = t.account_id AND m2.thread_id = t.id)
       WHERE t.account_id = $1 AND tl.label_id = 'INBOX' AND (tc.category IS NULL OR tc.category = 'Primary')
       GROUP BY t.account_id, t.id
       ORDER BY ${threadOrderClause(sort)}
       LIMIT $2 OFFSET $3`,
      [accountId, limit, offset],
    );
  }
  return db.select<DbThread[]>(
    `SELECT t.*, m.from_name, m.from_address, tp.priority as priority, tp.reason as priority_reason FROM threads t
     INNER JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id
     INNER JOIN thread_categories tc ON tc.account_id = t.account_id AND tc.thread_id = t.id
     LEFT JOIN thread_priorities tp ON tp.account_id = t.account_id AND tp.thread_id = t.id
     LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
       AND m.date = (SELECT MAX(m2.date) FROM messages m2 WHERE m2.account_id = t.account_id AND m2.thread_id = t.id)
     WHERE t.account_id = $1 AND tl.label_id = 'INBOX' AND tc.category = $2
     GROUP BY t.account_id, t.id
     ORDER BY ${threadOrderClause(sort)}
     LIMIT $3 OFFSET $4`,
    [accountId, category, limit, offset],
  );
}

export async function getNeedsActionThreads(
  accountId: string,
  limit = 50,
  offset = 0,
): Promise<DbThread[]> {
  const db = await getDb();
  return db.select<DbThread[]>(
    `SELECT t.*, m.from_name, m.from_address, tp.priority as priority, tp.reason as priority_reason FROM threads t
     INNER JOIN thread_priorities tp ON tp.account_id = t.account_id AND tp.thread_id = t.id
     INNER JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id
     LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
       AND m.date = (SELECT MAX(m2.date) FROM messages m2 WHERE m2.account_id = t.account_id AND m2.thread_id = t.id)
     WHERE t.account_id = $1 AND tl.label_id = 'INBOX' AND t.is_read = 0
       AND tp.priority IN ('urgent', 'action')
     GROUP BY t.account_id, t.id
     ORDER BY CASE WHEN tp.priority = 'urgent' THEN 0 ELSE 1 END, t.last_message_at DESC
     LIMIT $2 OFFSET $3`,
    [accountId, limit, offset],
  );
}

export async function upsertThread(thread: {
  id: string;
  accountId: string;
  subject: string | null;
  snippet: string | null;
  lastMessageAt: number | null;
  messageCount: number;
  isRead: boolean;
  isStarred: boolean;
  isImportant: boolean;
  hasAttachments: boolean;
}): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO threads (id, account_id, subject, snippet, last_message_at, message_count, is_read, is_starred, is_important, has_attachments)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT(account_id, id) DO UPDATE SET
       subject = $3, snippet = $4, last_message_at = $5, message_count = $6,
       is_read = $7, is_starred = $8, is_important = $9, has_attachments = $10`,
    [
      thread.id,
      thread.accountId,
      thread.subject,
      thread.snippet,
      thread.lastMessageAt,
      thread.messageCount,
      thread.isRead ? 1 : 0,
      thread.isStarred ? 1 : 0,
      thread.isImportant ? 1 : 0,
      thread.hasAttachments ? 1 : 0,
    ],
  );
}

/**
 * Read just the thread-level read/starred flags, or null when the thread does
 * not exist yet. Used by incremental sync to merge batch flags monotonically
 * instead of overwriting user state.
 */
export async function getThreadReadState(
  accountId: string,
  threadId: string,
): Promise<{ isRead: boolean; isStarred: boolean } | null> {
  const db = await getDb();
  const rows = await db.select<{ is_read: number; is_starred: number }[]>(
    "SELECT is_read, is_starred FROM threads WHERE account_id = $1 AND id = $2",
    [accountId, threadId],
  );
  const row = rows[0];
  if (!row) return null;
  return { isRead: row.is_read === 1, isStarred: row.is_starred === 1 };
}

export async function setThreadLabels(
  accountId: string,
  threadId: string,
  labelIds: string[],
): Promise<void> {
  const db = await getDb();
  // Remove existing labels
  await db.execute(
    "DELETE FROM thread_labels WHERE account_id = $1 AND thread_id = $2",
    [accountId, threadId],
  );
  // Insert new labels
  for (const labelId of labelIds) {
    await db.execute(
      "INSERT OR IGNORE INTO thread_labels (account_id, thread_id, label_id) VALUES ($1, $2, $3)",
      [accountId, threadId, labelId],
    );
  }
}

/**
 * Add labels to a thread without removing the ones it already has.
 * Used for incremental sync, where a batch only knows the labels of the
 * messages it touched and must not clobber labels learned from older messages.
 */
export async function addThreadLabels(
  accountId: string,
  threadId: string,
  labelIds: string[],
): Promise<void> {
  if (labelIds.length === 0) return;
  const db = await getDb();
  for (const labelId of labelIds) {
    await db.execute(
      "INSERT OR IGNORE INTO thread_labels (account_id, thread_id, label_id) VALUES ($1, $2, $3)",
      [accountId, threadId, labelId],
    );
  }
}

/**
 * Set or clear a single label on a thread.
 */
export async function setThreadLabelPresence(
  accountId: string,
  threadId: string,
  labelId: string,
  present: boolean,
): Promise<void> {
  const db = await getDb();
  if (present) {
    await db.execute(
      "INSERT OR IGNORE INTO thread_labels (account_id, thread_id, label_id) VALUES ($1, $2, $3)",
      [accountId, threadId, labelId],
    );
  } else {
    await db.execute(
      "DELETE FROM thread_labels WHERE account_id = $1 AND thread_id = $2 AND label_id = $3",
      [accountId, threadId, labelId],
    );
  }
}

/**
 * INBOX threads that carry no user-folder label (folder-* or archive) and have
 * not been processed by AI auto-filing yet, newest first. Input for the
 * IMAP auto-file pass: candidates whose mail physically lives on the server in
 * INBOX, so filing can be done locally by adding a label without any server move.
 */
export async function getUnfiledInboxThreads(
  accountId: string,
  limit = 20,
): Promise<{ id: string; subject: string | null; snippet: string | null; fromAddress: string | null }[]> {
  const db = await getDb();
  return db.select(
    `SELECT t.id, t.subject, t.snippet, m.from_address as fromAddress
     FROM threads t
     INNER JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id
     LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
       AND m.date = (SELECT MAX(m2.date) FROM messages m2 WHERE m2.account_id = t.account_id AND m2.thread_id = t.id)
     WHERE t.account_id = $1 AND tl.label_id = 'INBOX'
       AND NOT EXISTS (
         SELECT 1 FROM thread_labels tf
         WHERE tf.account_id = t.account_id AND tf.thread_id = t.id
           AND (tf.label_id LIKE 'folder-%' OR tf.label_id = 'archive')
       )
       AND NOT EXISTS (
         SELECT 1 FROM ai_cache c
         WHERE c.account_id = t.account_id AND c.thread_id = t.id AND c.type = 'auto_file'
       )
     ORDER BY t.last_message_at DESC
     LIMIT $2`,
    [accountId, limit],
  );
}

/**
 * Recompute a thread's denormalized metadata (message count, attachment flag,
 * last message time, subject, snippet) from ALL of its messages in the DB.
 * Incremental sync only holds the messages in the current batch, so recomputing
 * from the DB prevents it from shrinking counts based on the batch alone.
 *
 * NOTE: is_read / is_starred are intentionally NOT derived from message rows.
 * Older app versions updated only the thread-level flags (mark-read / star)
 * without touching messages, so per-message flags can be stale and would flip
 * threads back to unread/unstarred. The caller sets those thread-level flags
 * monotonically instead.
 */
export async function recomputeThreadAggregates(
  accountId: string,
  threadId: string,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    `UPDATE threads SET
       message_count = (
         SELECT COUNT(*) FROM messages m
         WHERE m.account_id = threads.account_id AND m.thread_id = threads.id
       ),
       last_message_at = (
         SELECT MAX(m.date) FROM messages m
         WHERE m.account_id = threads.account_id AND m.thread_id = threads.id
       ),
       subject = (
         SELECT m.subject FROM messages m
         WHERE m.account_id = threads.account_id AND m.thread_id = threads.id
         ORDER BY m.date ASC LIMIT 1
       ),
       snippet = (
         SELECT m.snippet FROM messages m
         WHERE m.account_id = threads.account_id AND m.thread_id = threads.id
         ORDER BY m.date DESC LIMIT 1
       ),
       has_attachments = CASE WHEN EXISTS (
         SELECT 1 FROM attachments a
         JOIN messages m ON m.account_id = a.account_id AND m.id = a.message_id
         WHERE m.account_id = threads.account_id AND m.thread_id = threads.id
       ) THEN 1 ELSE 0 END
     WHERE account_id = $1 AND id = $2`,
    [accountId, threadId],
  );
}

/**
 * Derive a thread's is_read / is_starred from its current message rows and
 * keep the UNREAD / STARRED pseudo-labels in sync. Used after applying
 * authoritative server-side flag changes (CONDSTORE) or expunge deletions,
 * where per-message flags are the source of truth.
 */
export async function recomputeThreadFlags(
  accountId: string,
  threadId: string,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    `UPDATE threads SET
       is_read = CASE WHEN EXISTS (
         SELECT 1 FROM messages m
         WHERE m.account_id = threads.account_id AND m.thread_id = threads.id AND m.is_read = 0
       ) THEN 0 ELSE 1 END,
       is_starred = CASE WHEN EXISTS (
         SELECT 1 FROM messages m
         WHERE m.account_id = threads.account_id AND m.thread_id = threads.id AND m.is_starred = 1
       ) THEN 1 ELSE 0 END
     WHERE account_id = $1 AND id = $2`,
    [accountId, threadId],
  );
  const rows = await db.select<{ is_read: number; is_starred: number }[]>(
    "SELECT is_read, is_starred FROM threads WHERE account_id = $1 AND id = $2",
    [accountId, threadId],
  );
  const row = rows[0];
  if (!row) return;
  await setThreadLabelPresence(accountId, threadId, "UNREAD", row.is_read === 0);
  await setThreadLabelPresence(accountId, threadId, "STARRED", row.is_starred === 1);
}

export async function getThreadLabelIds(
  accountId: string,
  threadId: string,
): Promise<string[]> {
  const db = await getDb();
  const rows = await db.select<{ label_id: string }[]>(
    "SELECT label_id FROM thread_labels WHERE account_id = $1 AND thread_id = $2",
    [accountId, threadId],
  );
  return rows.map((r) => r.label_id);
}

export async function getThreadById(
  accountId: string,
  threadId: string,
): Promise<DbThread | undefined> {
  const db = await getDb();
  const rows = await db.select<DbThread[]>(
    `SELECT t.*, m.from_name, m.from_address, tp.priority as priority, tp.reason as priority_reason FROM threads t
     LEFT JOIN thread_priorities tp ON tp.account_id = t.account_id AND tp.thread_id = t.id
     LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
       AND m.date = (SELECT MAX(m2.date) FROM messages m2 WHERE m2.account_id = t.account_id AND m2.thread_id = t.id)
     WHERE t.account_id = $1 AND t.id = $2
     LIMIT 1`,
    [accountId, threadId],
  );
  return rows[0];
}

/**
 * Fetch a thread by id without requiring the owning account id (the threads
 * table is keyed by (account_id, id), but thread ids are effectively unique —
 * IMAP ids embed the account, Gmail ids are per-mailbox hex). Used by the
 * reading pane to open a thread that is not in the currently loaded list, e.g.
 * one that was recategorized out of the active view, opened from search
 * results, or reached via a deep link.
 */
export async function getThreadByIdGlobal(
  threadId: string,
): Promise<DbThread | undefined> {
  const db = await getDb();
  const rows = await db.select<DbThread[]>(
    `SELECT t.*, m.from_name, m.from_address, tp.priority as priority, tp.reason as priority_reason FROM threads t
     LEFT JOIN thread_priorities tp ON tp.account_id = t.account_id AND tp.thread_id = t.id
     LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
       AND m.date = (SELECT MAX(m2.date) FROM messages m2 WHERE m2.account_id = t.account_id AND m2.thread_id = t.id)
     WHERE t.id = $1
     LIMIT 1`,
    [threadId],
  );
  return rows[0];
}

export async function getThreadCountForAccount(accountId: string): Promise<number> {
  const db = await getDb();
  const rows = await db.select<{ count: number }[]>(
    "SELECT COUNT(*) as count FROM threads WHERE account_id = $1",
    [accountId],
  );
  return rows[0]?.count ?? 0;
}

export async function getUnreadInboxCount(): Promise<number> {
  const db = await getDb();
  const rows = await db.select<{ count: number }[]>(
    `SELECT COUNT(*) as count FROM threads t
     INNER JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id
     WHERE tl.label_id = 'INBOX' AND t.is_read = 0`,
  );
  return rows[0]?.count ?? 0;
}

export async function getUnreadInboxCountForAccount(accountId: string): Promise<number> {
  const db = await getDb();
  const rows = await db.select<{ count: number }[]>(
    `SELECT COUNT(*) as count FROM threads t
     INNER JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id
     WHERE tl.account_id = $1 AND tl.label_id = 'INBOX' AND t.is_read = 0`,
    [accountId],
  );
  return rows[0]?.count ?? 0;
}

export async function deleteThread(
  accountId: string,
  threadId: string,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "DELETE FROM threads WHERE account_id = $1 AND id = $2",
    [accountId, threadId],
  );
}

export async function deleteAllThreadsForAccount(
  accountId: string,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "DELETE FROM threads WHERE account_id = $1",
    [accountId],
  );
}

export async function pinThread(
  accountId: string,
  threadId: string,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE threads SET is_pinned = 1 WHERE account_id = $1 AND id = $2",
    [accountId, threadId],
  );
}

export async function unpinThread(
  accountId: string,
  threadId: string,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE threads SET is_pinned = 0 WHERE account_id = $1 AND id = $2",
    [accountId, threadId],
  );
}

export async function muteThread(
  accountId: string,
  threadId: string,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE threads SET is_muted = 1 WHERE account_id = $1 AND id = $2",
    [accountId, threadId],
  );
}

export async function unmuteThread(
  accountId: string,
  threadId: string,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE threads SET is_muted = 0 WHERE account_id = $1 AND id = $2",
    [accountId, threadId],
  );
}

export async function getMutedThreadIds(
  accountId: string,
): Promise<Set<string>> {
  const db = await getDb();
  const rows = await db.select<{ id: string }[]>(
    "SELECT id FROM threads WHERE account_id = $1 AND is_muted = 1",
    [accountId],
  );
  return new Set(rows.map((r) => r.id));
}
