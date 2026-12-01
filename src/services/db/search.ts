import { getDb } from "./connection";
import { parseSearchQuery, hasSearchOperators } from "../search/searchParser";
import { buildSearchQuery, buildSearchCountQuery } from "../search/searchQueryBuilder";
import { mapSmartFolderRows, type SmartFolderRow } from "../search/smartFolderQuery";
import type { Thread } from "@/stores/threadStore";

export interface SearchResult {
  message_id: string;
  account_id: string;
  thread_id: string;
  subject: string | null;
  from_name: string | null;
  from_address: string | null;
  snippet: string | null;
  date: number;
  rank: number;
}

/**
 * Full-text search across messages using FTS5.
 * Supports search operators: from:, to:, subject:, has:attachment, is:unread, etc.
 */
export async function searchMessages(
  query: string,
  accountId?: string,
  limit = 50,
): Promise<SearchResult[]> {
  const db = await getDb();

  const ftsQuery = query.trim();
  if (!ftsQuery) return [];

  // Check if query contains search operators
  if (hasSearchOperators(ftsQuery)) {
    const parsed = parseSearchQuery(ftsQuery);
    // If we have no free text and no operators matched usefully, fall through
    if (parsed.freeText || parsed.from || parsed.to || parsed.subject ||
        parsed.hasAttachment || parsed.isUnread || parsed.isRead ||
        parsed.isStarred || parsed.before !== undefined || parsed.after !== undefined ||
        parsed.label) {
      const { sql, params } = buildSearchQuery(parsed, accountId, limit);
      return db.select<SearchResult[]>(sql, params);
    }
  }

  // Fall through to standard FTS5 search
  if (accountId) {
    return db.select<SearchResult[]>(
      `SELECT
        m.id as message_id,
        m.account_id,
        m.thread_id,
        m.subject,
        m.from_name,
        m.from_address,
        m.snippet,
        m.date,
        rank
      FROM messages_fts
      JOIN messages m ON m.rowid = messages_fts.rowid
      WHERE messages_fts MATCH $1 AND m.account_id = $2
      ORDER BY rank
      LIMIT $3`,
      [ftsQuery, accountId, limit],
    );
  }

  return db.select<SearchResult[]>(
    `SELECT
      m.id as message_id,
      m.account_id,
      m.thread_id,
      m.subject,
      m.from_name,
      m.from_address,
      m.snippet,
      m.date,
      rank
    FROM messages_fts
    JOIN messages m ON m.rowid = messages_fts.rowid
    WHERE messages_fts MATCH $1
    ORDER BY rank
    LIMIT $2`,
    [ftsQuery, limit],
  );
}

export type SearchScope = "all" | "accounts";
export type SearchSort = "relevance" | "date";

export interface SearchThreadsOptions {
  /** Omit to search across every account. */
  accountId?: string;
  /** Max number of matching messages to fetch before de-duplicating to threads. */
  limit?: number;
  offset?: number;
  sort?: SearchSort;
}

export interface ThreadSearchResult {
  threads: Thread[];
  /** Total number of distinct matching threads (not limited by pagination). */
  total: number;
}

/**
 * Thread-level full-text search. Runs the same FTS5 / operator query as
 * `searchMessages`, then de-duplicates message hits into threads enriched with
 * their real metadata (read/starred/pinned/attachment state, message count,
 * labels). Searches across all folders, and across all accounts when
 * `accountId` is omitted.
 */
export async function searchThreads(
  query: string,
  opts: SearchThreadsOptions = {},
): Promise<ThreadSearchResult> {
  const q = query.trim();
  if (!q) return { threads: [], total: 0 };

  const db = await getDb();

  const parsed = hasSearchOperators(q) ? parseSearchQuery(q) : { freeText: q };
  const limit = opts.limit ?? 200;
  const offset = opts.offset ?? 0;
  const sort = opts.sort ?? "relevance";

  const { sql, params } = buildSearchQuery(parsed, opts.accountId, limit, offset, sort);
  const rows = await db.select<SmartFolderRow[]>(sql, params);
  const threads = await mapSmartFolderRows(rows);

  const { sql: countSql, params: countParams } = buildSearchCountQuery(parsed, opts.accountId);
  const countRows = await db.select<{ count: number }[]>(countSql, countParams);
  const total = countRows[0]?.count ?? threads.length;

  return { threads, total };
}
