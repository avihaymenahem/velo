import type { ParsedSearchQuery } from "./searchParser";

interface BuiltQuery {
  sql: string;
  params: unknown[];
}

export type SearchSortOrder = "relevance" | "date" | "auto";

interface CoreQuery {
  fromClause: string;
  whereClauses: string[];
  params: unknown[];
  needsFts: boolean;
}

/**
 * Build the shared FROM + WHERE clauses (and ordered params) for a parsed
 * search query. Used by both the row query and the count query so the two
 * always stay in sync.
 */
function buildCore(parsed: ParsedSearchQuery, accountId?: string): CoreQuery {
  const params: unknown[] = [];
  let paramIdx = 1;

  const whereClauses: string[] = [];
  let needsFts = false;

  // Base query - we'll add FTS join conditionally
  let fromClause = "FROM messages m";

  // Free text search via FTS5
  if (parsed.freeText) {
    needsFts = true;
    fromClause = "FROM messages_fts JOIN messages m ON m.rowid = messages_fts.rowid";
    whereClauses.push(`messages_fts MATCH $${paramIdx}`);
    params.push(parsed.freeText);
    paramIdx++;
  }

  // Account filter (omitted when accountId is undefined => search all accounts)
  if (accountId) {
    whereClauses.push(`m.account_id = $${paramIdx}`);
    params.push(accountId);
    paramIdx++;
  }

  // from: operator
  if (parsed.from) {
    whereClauses.push(`(m.from_address LIKE '%' || $${paramIdx} || '%' OR m.from_name LIKE '%' || $${paramIdx} || '%')`);
    params.push(parsed.from);
    paramIdx++;
  }

  // to: operator
  if (parsed.to) {
    whereClauses.push(`m.to_addresses LIKE '%' || $${paramIdx} || '%'`);
    params.push(parsed.to);
    paramIdx++;
  }

  // subject: operator
  if (parsed.subject) {
    whereClauses.push(`m.subject LIKE '%' || $${paramIdx} || '%'`);
    params.push(parsed.subject);
    paramIdx++;
  }

  // has:attachment
  if (parsed.hasAttachment) {
    whereClauses.push(
      `EXISTS (SELECT 1 FROM attachments a WHERE a.account_id = m.account_id AND a.message_id = m.id)`,
    );
  }

  // is:unread
  if (parsed.isUnread) {
    whereClauses.push(`m.is_read = 0`);
  }

  // is:read
  if (parsed.isRead) {
    whereClauses.push(`m.is_read = 1`);
  }

  // is:starred
  if (parsed.isStarred) {
    whereClauses.push(`m.is_starred = 1`);
  }

  // before: date
  if (parsed.before !== undefined) {
    whereClauses.push(`m.date < $${paramIdx}`);
    params.push(parsed.before);
    paramIdx++;
  }

  // after: date
  if (parsed.after !== undefined) {
    whereClauses.push(`m.date > $${paramIdx}`);
    params.push(parsed.after);
    paramIdx++;
  }

  // label: operator
  if (parsed.label) {
    whereClauses.push(
      `EXISTS (SELECT 1 FROM thread_labels tl JOIN labels l ON l.account_id = tl.account_id AND l.id = tl.label_id WHERE tl.account_id = m.account_id AND tl.thread_id = m.thread_id AND LOWER(l.name) = LOWER($${paramIdx}))`,
    );
    params.push(parsed.label);
    paramIdx++;
  }

  return { fromClause, whereClauses, params, needsFts };
}

/**
 * Build a parameterized SQL query from a parsed search query.
 * Returns { sql, params } for safe execution.
 *
 * @param accountId  When undefined, the search spans every account.
 * @param limit      Max rows (message-level) to return.
 * @param offset     Row offset for pagination.
 * @param sort       "date" forces newest-first; "auto"/"relevance" ranks FTS
 *                   matches by relevance when free text is present.
 */
export function buildSearchQuery(
  parsed: ParsedSearchQuery,
  accountId?: string,
  limit = 50,
  offset = 0,
  sort: SearchSortOrder = "auto",
): BuiltQuery {
  const core = buildCore(parsed, accountId);

  const whereStr = core.whereClauses.length > 0 ? `WHERE ${core.whereClauses.join(" AND ")}` : "";
  const orderBy =
    sort === "date" ? "ORDER BY m.date DESC" : core.needsFts ? "ORDER BY rank" : "ORDER BY m.date DESC";

  const params = [...core.params];
  const limitParam = params.length + 1;
  params.push(limit);
  let limitClause = `LIMIT $${limitParam}`;
  if (offset > 0) {
    const offsetParam = params.length + 1;
    params.push(offset);
    limitClause += ` OFFSET $${offsetParam}`;
  }

  const sql = `SELECT DISTINCT
    m.id as message_id,
    m.account_id,
    m.thread_id,
    m.subject,
    m.from_name,
    m.from_address,
    m.snippet,
    m.date,
    ${core.needsFts ? "rank" : "0 as rank"}
  ${core.fromClause}
  ${whereStr}
  ${orderBy}
  ${limitClause}`;

  return { sql, params };
}

/**
 * Build a COUNT query returning the number of distinct threads matching the
 * parsed search query. Shares the exact WHERE clauses with buildSearchQuery.
 */
export function buildSearchCountQuery(
  parsed: ParsedSearchQuery,
  accountId?: string,
): BuiltQuery {
  const core = buildCore(parsed, accountId);
  const whereStr = core.whereClauses.length > 0 ? `WHERE ${core.whereClauses.join(" AND ")}` : "";
  const sql = `SELECT COUNT(DISTINCT m.thread_id) as count ${core.fromClause} ${whereStr}`;
  return { sql, params: core.params };
}
