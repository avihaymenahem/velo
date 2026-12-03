import { invoke } from "@tauri-apps/api/core";

export interface ExecuteResult {
  rowsAffected: number;
  lastInsertId: number;
}

/**
 * The minimal database surface the rest of the app relies on. Matches the old
 * `@tauri-apps/plugin-sql` `Database` API (`execute` / `select`) so call sites
 * need no changes, but is backed by our own Rust command layer (see
 * `src-tauri/src/db.rs`) with a single-writer WAL pool and real transactions.
 */
export interface SqlDatabase {
  execute(sql: string, params?: unknown[]): Promise<ExecuteResult>;
  select<T = unknown>(sql: string, params?: unknown[]): Promise<T>;
}

class VeloDb implements SqlDatabase {
  execute(sql: string, params: unknown[] = []): Promise<ExecuteResult> {
    return invoke<ExecuteResult>("db_execute", { query: sql, params });
  }

  select<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
    return invoke<T>("db_select", { query: sql, params });
  }
}

/** Handle to a pinned write transaction, routed through `db_transaction_*`. */
class TxDb implements SqlDatabase {
  constructor(private readonly txId: number) {}

  execute(sql: string, params: unknown[] = []): Promise<ExecuteResult> {
    return invoke<ExecuteResult>("db_transaction_execute", {
      txId: this.txId,
      query: sql,
      params,
    });
  }

  select<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
    return invoke<T>("db_transaction_select", {
      txId: this.txId,
      query: sql,
      params,
    });
  }
}

let db: VeloDb | null = null;

/**
 * The transaction currently open on this thread of execution, if any.
 *
 * `withTransaction` pins the single writer connection, so any autocommit
 * `getDb().execute()` issued inside its callback would try to acquire that same
 * connection and deadlock until the pool acquire timeout — every write fails.
 * Routing `getDb()` to the active transaction handle makes helper functions
 * (upsertMessage, upsertThread, setSetting, …) transparently join the open
 * transaction instead of fighting it for the writer.
 */
let activeTxDb: TxDb | null = null;

export async function getDb(): Promise<SqlDatabase> {
  if (activeTxDb) {
    return activeTxDb;
  }
  if (!db) {
    db = new VeloDb();
  }
  return db;
}

/**
 * Build a dynamic SQL UPDATE statement from a set of field updates.
 * Returns null if no fields to update.
 */
export function buildDynamicUpdate(
  table: string,
  idColumn: string,
  id: unknown,
  fields: [string, unknown][],
): { sql: string; params: unknown[] } | null {
  if (fields.length === 0) return null;

  const sets: string[] = [];
  const params: unknown[] = [];
  let idx = 1;

  for (const [column, value] of fields) {
    sets.push(`${column} = $${idx++}`);
    params.push(value);
  }

  params.push(id);
  return {
    sql: `UPDATE ${table} SET ${sets.join(", ")} WHERE ${idColumn} = $${idx}`,
    params,
  };
}

/**
 * JS-side mutex serialising transactions. The Rust layer already has a single
 * writer connection, but queuing here keeps BEGIN/COMMIT pairs strictly
 * sequential and avoids needless contention on the writer pool.
 */
let txQueue: Promise<void> = Promise.resolve();

export async function withTransaction(
  fn: (db: SqlDatabase) => Promise<void>,
): Promise<void> {
  const prev = txQueue;
  let resolve!: () => void;
  txQueue = new Promise<void>((r) => {
    resolve = r;
  });

  try {
    await prev; // wait for previous transaction to finish
  } catch {
    // previous transaction errored — that's fine, we can still proceed
  }

  try {
    const txId = await invoke<number>("db_transaction_begin");
    const txDb = new TxDb(txId);
    activeTxDb = txDb;
    try {
      await fn(txDb);
      await invoke("db_transaction_commit", { txId });
    } catch (err) {
      // The Rust side may have already rolled back (e.g. idle timeout); a
      // failing ROLLBACK is safe to ignore.
      try {
        await invoke("db_transaction_rollback", { txId });
      } catch {
        /* already rolled back */
      }
      throw err;
    }
  } finally {
    activeTxDb = null;
    resolve(); // always unblock the next queued transaction
  }
}

/**
 * Execute a SELECT query and return the first result or null.
 */
export async function selectFirstBy<T>(
  query: string,
  params: unknown[] = [],
): Promise<T | null> {
  const db = await getDb();
  const rows = await db.select<T[]>(query, params);
  return rows[0] ?? null;
}

/**
 * Execute a COUNT(*) query and return whether any rows exist.
 */
export async function existsBy(
  query: string,
  params: unknown[] = [],
): Promise<boolean> {
  const db = await getDb();
  const rows = await db.select<{ count: number }[]>(query, params);
  return (rows[0]?.count ?? 0) > 0;
}

/**
 * Convert a boolean to SQLite integer (0 or 1).
 */
export function boolToInt(value: boolean | undefined | null): number {
  return value ? 1 : 0;
}
