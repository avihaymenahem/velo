import { getDb } from "./connection";
import { normalizeEmail } from "@/utils/emailUtils";

export interface SenderReplyStats {
  /** How many emails the user has received from this sender. */
  received: number;
  /** How many emails the user has sent to this sender (as to or cc). */
  replied: number;
}

const EMPTY_STATS: SenderReplyStats = { received: 0, replied: 0 };

function toLikePattern(email: string): string {
  return `%${email.replace(/[%_]/g, (c) => `\\${c}`)}%`;
}

async function countSentToSender(db: Awaited<ReturnType<typeof getDb>>, accountId: string, addr: string): Promise<number> {
  const rows = await db.select<{ cnt: number }[]>(
    `SELECT COUNT(*) AS cnt FROM messages
     WHERE account_id = $1
       AND (to_addresses LIKE $2 ESCAPE '\\' OR cc_addresses LIKE $2 ESCAPE '\\')`,
    [accountId, toLikePattern(addr)],
  );
  return rows[0]?.cnt ?? 0;
}

/**
 * Reply-behavior stats for one sender within one account. Used to detect
 * broadcast sources (daily reports, digests): senders the user receives from
 * a lot but has never once replied to.
 */
export async function getSenderReplyStats(accountId: string, email: string): Promise<SenderReplyStats> {
  const addr = normalizeEmail(email);
  if (!addr) return EMPTY_STATS;
  const db = await getDb();

  const receivedRows = await db.select<{ cnt: number }[]>(
    "SELECT COUNT(*) AS cnt FROM messages WHERE account_id = $1 AND from_address = $2",
    [accountId, addr],
  );
  const received = receivedRows[0]?.cnt ?? 0;
  if (received === 0) return EMPTY_STATS;

  return { received, replied: await countSentToSender(db, accountId, addr) };
}

/**
 * Batch variant: stats for many senders at once. The received counts come
 * from a single GROUP BY; the per-sender replied count only runs for senders
 * that actually have mail in this account.
 */
export async function getSenderReplyStatsBatch(
  accountId: string,
  emails: string[],
): Promise<Map<string, SenderReplyStats>> {
  const result = new Map<string, SenderReplyStats>();
  const unique = [...new Set(emails.map(normalizeEmail).filter(Boolean))];
  if (unique.length === 0) return result;
  const db = await getDb();

  const placeholders = unique.map((_, i) => `$${i + 2}`).join(", ");
  const receivedRows = await db.select<{ sender: string; cnt: number }[]>(
    `SELECT from_address AS sender, COUNT(*) AS cnt FROM messages
     WHERE account_id = $1 AND from_address IN (${placeholders})
     GROUP BY from_address`,
    [accountId, ...unique],
  );
  const receivedMap = new Map(receivedRows.map((r) => [r.sender.toLowerCase(), r.cnt]));

  for (const addr of unique) {
    const received = receivedMap.get(addr) ?? 0;
    if (received === 0) {
      result.set(addr, EMPTY_STATS);
      continue;
    }
    result.set(addr, { received, replied: await countSentToSender(db, accountId, addr) });
  }
  return result;
}
