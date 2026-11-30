import { getDb } from "./connection";

/**
 * Local audit log for outbound AI requests. Records what left the machine
 * (feature, data level, redaction count, destination, size) — never the
 * content itself and never any redacted original value.
 *
 * Kept bounded: entries older than 30 days are pruned during occasional
 * inserts, no background timer needed.
 */

export interface AiAuditLogEntry {
  id: string;
  feature: string;
  data_level: string;
  redaction_count: number;
  destination: string;
  is_local: number;
  chars_sent: number;
  success: number;
  error: string | null;
  created_at: number;
}

export interface AddAuditEntryInput {
  feature: string;
  dataLevel: string;
  redactionCount: number;
  destination: string;
  isLocal: boolean;
  charsSent: number;
  success: boolean;
  error?: string | null;
}

const AUDIT_RETENTION_DAYS = 30;
/** Prune on every Nth insert — cheap amortized cleanup. */
const PRUNE_EVERY_N_INSERTS = 25;

let insertCounter = 0;

export async function addAuditEntry(input: AddAuditEntryInput): Promise<void> {
  const db = await getDb();
  const id = crypto.randomUUID();
  await db.execute(
    `INSERT INTO ai_audit_log
       (id, feature, data_level, redaction_count, destination, is_local, chars_sent, success, error, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, unixepoch())`,
    [
      id,
      input.feature,
      input.dataLevel,
      input.redactionCount,
      input.destination,
      input.isLocal ? 1 : 0,
      input.charsSent,
      input.success ? 1 : 0,
      input.error ?? null,
    ],
  );

  if (++insertCounter % PRUNE_EVERY_N_INSERTS === 0) {
    try {
      await db.execute(
        "DELETE FROM ai_audit_log WHERE created_at < unixepoch() - ?",
        [AUDIT_RETENTION_DAYS * 86_400],
      );
    } catch {
      // Pruning is best-effort; a failure must not surface.
    }
  }
}

export async function getRecentAuditEntries(limit = 100): Promise<AiAuditLogEntry[]> {
  const db = await getDb();
  return db.select<AiAuditLogEntry[]>(
    "SELECT * FROM ai_audit_log ORDER BY created_at DESC LIMIT ?",
    [limit],
  );
}

export async function clearAuditLog(): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM ai_audit_log");
}
