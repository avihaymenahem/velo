import { getDb } from "./connection";
import { normalizeEmail } from "@/utils/emailUtils";
import { isThreadPriority, type ThreadPriority } from "./threadPriorities";

export interface SenderPriorityOverride {
  id: string;
  account_id: string;
  email_address: string;
  priority: ThreadPriority;
  created_at: number;
  updated_at: number;
}

function toOverride(row: { email_address: string; priority: string }): { email: string; priority: ThreadPriority } | null {
  if (!isThreadPriority(row.priority)) return null;
  return { email: normalizeEmail(row.email_address), priority: row.priority };
}

/** All overrides for an account, keyed by normalized email. */
export async function getSenderPriorityOverrides(accountId: string): Promise<Map<string, ThreadPriority>> {
  const db = await getDb();
  const rows = await db.select<{ email_address: string; priority: string }[]>(
    "SELECT email_address, priority FROM sender_priority_overrides WHERE account_id = $1",
    [accountId],
  );
  const map = new Map<string, ThreadPriority>();
  for (const row of rows) {
    const parsed = toOverride(row);
    if (parsed) map.set(parsed.email, parsed.priority);
  }
  return map;
}

export async function getSenderPriorityOverride(accountId: string, email: string): Promise<ThreadPriority | null> {
  const db = await getDb();
  const rows = await db.select<{ email_address: string; priority: string }[]>(
    "SELECT email_address, priority FROM sender_priority_overrides WHERE account_id = $1 AND email_address = $2",
    [accountId, normalizeEmail(email)],
  );
  const parsed = rows[0] ? toOverride(rows[0]) : null;
  return parsed?.priority ?? null;
}

/** Remember (or, with null, forget) the default priority for a sender. */
export async function setSenderPriorityOverride(
  accountId: string,
  email: string,
  priority: ThreadPriority | null,
): Promise<void> {
  const db = await getDb();
  const addr = normalizeEmail(email);
  if (!priority) {
    await db.execute(
      "DELETE FROM sender_priority_overrides WHERE account_id = $1 AND email_address = $2",
      [accountId, addr],
    );
    return;
  }
  await db.execute(
    `INSERT INTO sender_priority_overrides (id, account_id, email_address, priority)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT(account_id, email_address) DO UPDATE SET priority = excluded.priority, updated_at = unixepoch()`,
    [crypto.randomUUID(), accountId, addr, priority],
  );
}
