import { getDb } from "./connection";

// The canonical definitions live in the classifier module; re-exported here so
// existing imports from this module keep working.
export type { ThreadCategory } from "@/services/classifier/types";
export { ALL_CATEGORIES } from "@/services/classifier/types";

interface DbThreadCategory {
  account_id: string;
  thread_id: string;
  category: string;
  is_manual: number;
}

export async function getThreadCategory(
  accountId: string,
  threadId: string,
): Promise<string | null> {
  const db = await getDb();
  const rows = await db.select<DbThreadCategory[]>(
    "SELECT category FROM thread_categories WHERE account_id = $1 AND thread_id = $2",
    [accountId, threadId],
  );
  return rows[0]?.category ?? null;
}

export async function getThreadCategoryWithManual(
  accountId: string,
  threadId: string,
): Promise<{ category: string; isManual: boolean } | null> {
  const db = await getDb();
  const rows = await db.select<DbThreadCategory[]>(
    "SELECT category, is_manual FROM thread_categories WHERE account_id = $1 AND thread_id = $2",
    [accountId, threadId],
  );
  if (!rows[0]) return null;
  return { category: rows[0].category, isManual: rows[0].is_manual === 1 };
}

export async function getRecentRuleCategorizedThreadIds(
  accountId: string,
  limit = 20,
): Promise<{ id: string; subject: string; snippet: string; fromAddress: string }[]> {
  const db = await getDb();
  return db.select(
    `SELECT t.id, t.subject, t.snippet, m.from_address as fromAddress
     FROM threads t
     INNER JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id
     INNER JOIN thread_categories tc ON tc.account_id = t.account_id AND tc.thread_id = t.id
     LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
       AND m.date = (SELECT MAX(m2.date) FROM messages m2 WHERE m2.account_id = t.account_id AND m2.thread_id = t.id)
     WHERE t.account_id = $1 AND tl.label_id = 'INBOX' AND tc.is_manual = 0 AND tc.ai_processed = 0
     ORDER BY t.last_message_at DESC
     LIMIT $2`,
    [accountId, limit],
  );
}

export async function getCategoriesForThreads(
  accountId: string,
  threadIds: string[],
): Promise<Map<string, string>> {
  if (threadIds.length === 0) return new Map();
  const db = await getDb();
  // Query in batches to avoid too many params
  const map = new Map<string, string>();
  const batchSize = 100;
  for (let i = 0; i < threadIds.length; i += batchSize) {
    const batch = threadIds.slice(i, i + batchSize);
    const placeholders = batch.map((_, idx) => `$${idx + 2}`).join(",");
    const rows = await db.select<DbThreadCategory[]>(
      `SELECT thread_id, category FROM thread_categories WHERE account_id = $1 AND thread_id IN (${placeholders})`,
      [accountId, ...batch],
    );
    for (const row of rows) {
      map.set(row.thread_id, row.category);
    }
  }
  return map;
}

export interface ThreadCategoryDetail {
  category: string;
  source: string | null;
  matchedRuleId: string | null;
}

/**
 * Like getCategoriesForThreads, but also returns where each assignment came
 * from (rule / ai / manual) so the inbox can explain "why is this here".
 */
export async function getCategoryDetailsForThreads(
  accountId: string,
  threadIds: string[],
): Promise<Map<string, ThreadCategoryDetail>> {
  if (threadIds.length === 0) return new Map();
  const db = await getDb();
  const map = new Map<string, ThreadCategoryDetail>();
  const batchSize = 100;
  for (let i = 0; i < threadIds.length; i += batchSize) {
    const batch = threadIds.slice(i, i + batchSize);
    const placeholders = batch.map((_, idx) => `$${idx + 2}`).join(",");
    const rows = await db.select<
      { thread_id: string; category: string; source: string | null; matched_rule_id: string | null }[]
    >(
      `SELECT thread_id, category, source, matched_rule_id FROM thread_categories WHERE account_id = $1 AND thread_id IN (${placeholders})`,
      [accountId, ...batch],
    );
    for (const row of rows) {
      map.set(row.thread_id, {
        category: row.category,
        source: row.source,
        matchedRuleId: row.matched_rule_id,
      });
    }
  }
  return map;
}

export async function setThreadCategory(
  accountId: string,
  threadId: string,
  category: string,
  isManual = false,
  meta?: { source?: string; matchedRuleId?: string | null; confidence?: number },
): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO thread_categories (account_id, thread_id, category, is_manual, ai_processed, source, matched_rule_id, confidence)
     VALUES ($1, $2, $3, $4, 0, $5, $6, $7)
     ON CONFLICT(account_id, thread_id) DO UPDATE SET
       category = $3, is_manual = $4, ai_processed = 0,
       source = $5, matched_rule_id = $6, confidence = $7`,
    [
      accountId,
      threadId,
      category,
      isManual ? 1 : 0,
      meta?.source ?? null,
      meta?.matchedRuleId ?? null,
      meta?.confidence ?? null,
    ],
  );
}

export async function setThreadCategoriesBatch(
  accountId: string,
  categories: Map<string, string>,
  source = "llm",
): Promise<void> {
  const db = await getDb();
  for (const [threadId, category] of categories) {
    // Respect manual overrides — don't overwrite if is_manual = 1
    await db.execute(
      `INSERT INTO thread_categories (account_id, thread_id, category, is_manual, ai_processed, source)
       VALUES ($1, $2, $3, 0, 1, $4)
       ON CONFLICT(account_id, thread_id) DO UPDATE SET
         category = $3, ai_processed = 1, source = $4
       WHERE is_manual = 0`,
      [accountId, threadId, category, source],
    );
  }
}

/**
 * Full classification record for a thread, including *why* it landed in its
 * category (source / matched rule / confidence). Used by the inbox "why here"
 * explanation.
 */
export async function getThreadCategoryDetail(
  accountId: string,
  threadId: string,
): Promise<{
  category: string;
  isManual: boolean;
  source: string | null;
  matchedRuleId: string | null;
  confidence: number | null;
  aiProcessed: boolean;
} | null> {
  const db = await getDb();
  const rows = await db.select<
    {
      category: string;
      is_manual: number;
      source: string | null;
      matched_rule_id: string | null;
      confidence: number | null;
      ai_processed: number;
    }[]
  >(
    `SELECT category, is_manual, source, matched_rule_id, confidence, ai_processed
     FROM thread_categories WHERE account_id = $1 AND thread_id = $2`,
    [accountId, threadId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    category: row.category,
    isManual: row.is_manual === 1,
    source: row.source,
    matchedRuleId: row.matched_rule_id,
    confidence: row.confidence,
    aiProcessed: row.ai_processed === 1,
  };
}

/**
 * Mark threads as already refined by the AI categorizer so the post-sync
 * pass drains instead of re-sending the same threads to the LLM every tick.
 * Never touches manual rows.
 */
export async function markThreadsAiProcessed(
  accountId: string,
  threadIds: string[],
): Promise<void> {
  if (threadIds.length === 0) return;
  const db = await getDb();
  const batchSize = 100;
  for (let i = 0; i < threadIds.length; i += batchSize) {
    const batch = threadIds.slice(i, i + batchSize);
    const placeholders = batch.map((_, idx) => `$${idx + 2}`).join(",");
    await db.execute(
      `UPDATE thread_categories SET ai_processed = 1
       WHERE account_id = $1 AND thread_id IN (${placeholders}) AND is_manual = 0`,
      [accountId, ...batch],
    );
  }
}

export async function getCategoryUnreadCounts(
  accountId: string,
): Promise<Map<string, number>> {
  const db = await getDb();
  const rows = await db.select<{ category: string | null; count: number }[]>(
    `SELECT tc.category, COUNT(*) as count
     FROM threads t
     INNER JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id
     LEFT JOIN thread_categories tc ON tc.account_id = t.account_id AND tc.thread_id = t.id
     WHERE t.account_id = $1 AND tl.label_id = 'INBOX' AND t.is_read = 0
     GROUP BY tc.category`,
    [accountId],
  );
  const map = new Map<string, number>();
  for (const row of rows) {
    const cat = row.category ?? "Primary";
    map.set(cat, (map.get(cat) ?? 0) + row.count);
  }
  return map;
}

/**
 * Bulk-move every thread filed under one category to another. Used when the
 * user renames or deletes a custom category so no thread is left pointing at a
 * category that no longer exists.
 */
export async function reassignCategory(from: string, to: string): Promise<void> {
  if (from === to) return;
  const db = await getDb();
  await db.execute("UPDATE thread_categories SET category = $2 WHERE category = $1", [
    from,
    to,
  ]);
}

export async function getUncategorizedInboxThreadIds(
  accountId: string,
  limit = 20,
): Promise<{ id: string; subject: string; snippet: string; fromAddress: string }[]> {
  const db = await getDb();
  return db.select(
    `SELECT t.id, t.subject, t.snippet, m.from_address as fromAddress
     FROM threads t
     INNER JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id
     LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
       AND m.date = (SELECT MAX(m2.date) FROM messages m2 WHERE m2.account_id = t.account_id AND m2.thread_id = t.id)
     LEFT JOIN thread_categories tc ON tc.account_id = t.account_id AND tc.thread_id = t.id
     WHERE t.account_id = $1 AND tl.label_id = 'INBOX' AND tc.thread_id IS NULL
     ORDER BY t.last_message_at DESC
     LIMIT $2`,
    [accountId, limit],
  );
}
