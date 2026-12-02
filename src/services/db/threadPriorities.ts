import { getDb } from "./connection";

export type ThreadPriority = "urgent" | "action" | "fyi" | "low";

export const ALL_PRIORITIES: ThreadPriority[] = ["urgent", "action", "fyi", "low"];

export function isThreadPriority(value: string | null | undefined): value is ThreadPriority {
  return value === "urgent" || value === "action" || value === "fyi" || value === "low";
}

/** English label keys for each priority level (translate with t()). */
export const PRIORITY_LABELS: Record<ThreadPriority, string> = {
  urgent: "Urgent",
  action: "Action Needed",
  fyi: "FYI",
  low: "Low Priority",
};

interface DbThreadPriority {
  account_id: string;
  thread_id: string;
  priority: string;
  reason: string | null;
  is_manual: number;
}

export async function getThreadPriority(
  accountId: string,
  threadId: string,
): Promise<{ priority: ThreadPriority; reason: string | null; isManual: boolean } | null> {
  const db = await getDb();
  const rows = await db.select<DbThreadPriority[]>(
    "SELECT priority, reason, is_manual FROM thread_priorities WHERE account_id = $1 AND thread_id = $2",
    [accountId, threadId],
  );
  const row = rows[0];
  if (!row || !isThreadPriority(row.priority)) return null;
  return { priority: row.priority, reason: row.reason, isManual: row.is_manual === 1 };
}

export async function getPrioritiesForThreads(
  accountId: string,
  threadIds: string[],
): Promise<Map<string, { priority: ThreadPriority; reason: string | null }>> {
  if (threadIds.length === 0) return new Map();
  const db = await getDb();
  const map = new Map<string, { priority: ThreadPriority; reason: string | null }>();
  // Query in batches to avoid too many params
  const batchSize = 100;
  for (let i = 0; i < threadIds.length; i += batchSize) {
    const batch = threadIds.slice(i, i + batchSize);
    const placeholders = batch.map((_, idx) => `$${idx + 2}`).join(",");
    const rows = await db.select<DbThreadPriority[]>(
      `SELECT thread_id, priority, reason FROM thread_priorities WHERE account_id = $1 AND thread_id IN (${placeholders})`,
      [accountId, ...batch],
    );
    for (const row of rows) {
      if (isThreadPriority(row.priority)) {
        map.set(row.thread_id, { priority: row.priority, reason: row.reason });
      }
    }
  }
  return map;
}

/**
 * Set a thread's priority. Manual overrides (isManual) always win: later
 * rule/AI batch writes skip rows with is_manual = 1.
 */
export async function setThreadPriority(
  accountId: string,
  threadId: string,
  priority: ThreadPriority,
  isManual = false,
  reason?: string | null,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO thread_priorities (account_id, thread_id, priority, reason, is_manual)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT(account_id, thread_id) DO UPDATE SET
       priority = $3, reason = $4, is_manual = $5, updated_at = unixepoch()`,
    [accountId, threadId, priority, reason ?? null, isManual ? 1 : 0],
  );
}

/** Batch write from rules/AI. Never overwrites a manual override. */
export async function setThreadPrioritiesBatch(
  accountId: string,
  priorities: Map<string, { priority: ThreadPriority; reason?: string | null }>,
): Promise<void> {
  if (priorities.size === 0) return;
  const db = await getDb();
  for (const [threadId, p] of priorities) {
    // Respect manual overrides — don't overwrite if is_manual = 1
    await db.execute(
      `INSERT INTO thread_priorities (account_id, thread_id, priority, reason, is_manual)
       VALUES ($1, $2, $3, $4, 0)
       ON CONFLICT(account_id, thread_id) DO UPDATE SET
         priority = $3, reason = $4, updated_at = unixepoch()
       WHERE is_manual = 0`,
      [accountId, threadId, p.priority, p.reason ?? null],
    );
  }
}

/** Remove a thread's priority entirely (e.g. reset to AI auto: next sync re-prioritizes it). */
export async function clearThreadPriority(accountId: string, threadId: string): Promise<void> {
  const db = await getDb();
  await db.execute(
    "DELETE FROM thread_priorities WHERE account_id = $1 AND thread_id = $2",
    [accountId, threadId],
  );
}

/** INBOX threads that have no priority yet, newest first (input for rules/AI). */
export async function getUnprioritizedInboxThreads(
  accountId: string,
  limit = 30,
): Promise<
  {
    id: string;
    subject: string | null;
    snippet: string | null;
    fromAddress: string | null;
    hasAttachment: boolean;
  }[]
> {
  const db = await getDb();
  const rows = await db.select<
    {
      id: string;
      subject: string | null;
      snippet: string | null;
      fromAddress: string | null;
      hasAttachment: number;
    }[]
  >(
    `SELECT t.id, t.subject, t.snippet, m.from_address as fromAddress,
       EXISTS(
         SELECT 1 FROM attachments a
         WHERE a.account_id = t.account_id AND a.message_id = m.id AND a.is_inline = 0
       ) as hasAttachment
     FROM threads t
     INNER JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id
     LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
       AND m.date = (SELECT MAX(m2.date) FROM messages m2 WHERE m2.account_id = t.account_id AND m2.thread_id = t.id)
     LEFT JOIN thread_priorities tp ON tp.account_id = t.account_id AND tp.thread_id = t.id
     WHERE t.account_id = $1 AND tl.label_id = 'INBOX' AND tp.thread_id IS NULL
     ORDER BY t.last_message_at DESC
     LIMIT $2`,
    [accountId, limit],
  );
  return rows.map((r) => ({ ...r, hasAttachment: r.hasAttachment !== 0 }));
}

export interface RecentInboxThreadForRuleTest {
  id: string;
  subject: string | null;
  snippet: string | null;
  fromAddress: string | null;
  isRead: boolean;
  hasAttachment: boolean;
  currentPriority: ThreadPriority | null;
  currentReason: string | null;
  isManual: boolean;
}

/**
 * Recent INBOX threads (any priority) with the context the rule graph needs.
 * Used by the editor's test run and "apply to inbox".
 */
export async function getRecentInboxThreadsForRuleTest(
  accountId: string,
  limit = 120,
): Promise<RecentInboxThreadForRuleTest[]> {
  const db = await getDb();
  const rows = await db.select<
    {
      id: string;
      subject: string | null;
      snippet: string | null;
      fromAddress: string | null;
      isRead: number;
      hasAttachment: number;
      currentPriority: string | null;
      currentReason: string | null;
      isManual: number | null;
    }[]
  >(
    `SELECT t.id, t.subject, t.snippet, t.is_read as isRead,
       m.from_address as fromAddress,
       EXISTS(
         SELECT 1 FROM attachments a
         WHERE a.account_id = t.account_id AND a.message_id = m.id AND a.is_inline = 0
       ) as hasAttachment,
       tp.priority as currentPriority,
       tp.reason as currentReason,
       tp.is_manual as isManual
     FROM threads t
     INNER JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id
     LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
       AND m.date = (SELECT MAX(m2.date) FROM messages m2 WHERE m2.account_id = t.account_id AND m2.thread_id = t.id)
     LEFT JOIN thread_priorities tp ON tp.account_id = t.account_id AND tp.thread_id = t.id
     WHERE t.account_id = $1 AND tl.label_id = 'INBOX'
     ORDER BY t.last_message_at DESC
     LIMIT $2`,
    [accountId, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    subject: r.subject,
    snippet: r.snippet,
    fromAddress: r.fromAddress,
    isRead: r.isRead === 1,
    hasAttachment: r.hasAttachment !== 0,
    currentPriority: isThreadPriority(r.currentPriority) ? r.currentPriority : null,
    currentReason: r.currentReason,
    isManual: r.isManual === 1,
  }));
}

/** Load one thread's rule-evaluation context (any folder), for "view decision path". */
export async function getThreadRuleContext(
  accountId: string,
  threadId: string,
): Promise<RecentInboxThreadForRuleTest | null> {
  const db = await getDb();
  const rows = await db.select<
    {
      id: string;
      subject: string | null;
      snippet: string | null;
      fromAddress: string | null;
      isRead: number;
      hasAttachment: number;
      currentPriority: string | null;
      currentReason: string | null;
      isManual: number | null;
    }[]
  >(
    `SELECT t.id, t.subject, t.snippet, t.is_read as isRead,
       m.from_address as fromAddress,
       EXISTS(
         SELECT 1 FROM attachments a
         WHERE a.account_id = t.account_id AND a.message_id = m.id AND a.is_inline = 0
       ) as hasAttachment,
       tp.priority as currentPriority,
       tp.reason as currentReason,
       tp.is_manual as isManual
     FROM threads t
     LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
       AND m.date = (SELECT MAX(m2.date) FROM messages m2 WHERE m2.account_id = t.account_id AND m2.thread_id = t.id)
     LEFT JOIN thread_priorities tp ON tp.account_id = t.account_id AND tp.thread_id = t.id
     WHERE t.account_id = $1 AND t.id = $2
     LIMIT 1`,
    [accountId, threadId],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    subject: r.subject,
    snippet: r.snippet,
    fromAddress: r.fromAddress,
    isRead: r.isRead === 1,
    hasAttachment: r.hasAttachment !== 0,
    currentPriority: isThreadPriority(r.currentPriority) ? r.currentPriority : null,
    currentReason: r.currentReason,
    isManual: r.isManual === 1,
  };
}

/** Unread INBOX count of urgent+action threads, for the "Needs action" sidebar badge. */export async function getNeedsActionUnreadCount(accountId: string): Promise<number> {
  const db = await getDb();
  const rows = await db.select<{ count: number }[]>(
    `SELECT COUNT(*) as count
     FROM threads t
     INNER JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id
     INNER JOIN thread_priorities tp ON tp.account_id = t.account_id AND tp.thread_id = t.id
     WHERE t.account_id = $1 AND tl.label_id = 'INBOX' AND t.is_read = 0
       AND tp.priority IN ('urgent', 'action')`,
    [accountId],
  );
  return rows[0]?.count ?? 0;
}

/** Today's fyi/low INBOX threads (for the daily digest card). Timestamps are unix seconds. */
export async function getTodayDigestThreads(
  accountId: string,
): Promise<
  { id: string; subject: string | null; snippet: string | null; fromAddress: string | null; lastMessageAt: number | null }[]
> {
  const db = await getDb();
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  return db.select(
    `SELECT t.id, t.subject, t.snippet, m.from_address as fromAddress, t.last_message_at as lastMessageAt
     FROM threads t
     INNER JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id
     INNER JOIN thread_priorities tp ON tp.account_id = t.account_id AND tp.thread_id = t.id
     LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
       AND m.date = (SELECT MAX(m2.date) FROM messages m2 WHERE m2.account_id = t.account_id AND m2.thread_id = t.id)
     WHERE t.account_id = $1 AND tl.label_id = 'INBOX'
       AND tp.priority IN ('fyi', 'low')
       AND t.last_message_at >= $2
     ORDER BY t.last_message_at DESC`,
    [accountId, Math.floor(dayStart.getTime() / 1000)],
  );
}
