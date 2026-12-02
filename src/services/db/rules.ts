import { getDb } from "@/services/db/connection";
import type { RuleCondition } from "@/services/classifier/ruleEvaluator";
import type { UnifiedRule, RuleAction, RuleOrigin } from "@/services/rules/types";

interface RuleRow {
  id: string;
  account_id: string | null;
  name: string;
  position: number;
  enabled: number;
  match_all: number;
  conditions: string;
  actions: string;
  origin: string;
  created_by: string;
  created_at: number;
}

function parseArray<T>(raw: string | null): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function toUnified(row: RuleRow): UnifiedRule {
  return {
    id: row.id,
    accountId: row.account_id,
    name: row.name,
    position: row.position,
    enabled: row.enabled === 1,
    matchAll: row.match_all === 1,
    conditions: parseArray<RuleCondition>(row.conditions),
    actions: parseArray<RuleAction>(row.actions),
    origin: (row.origin as RuleOrigin) ?? "category",
    createdBy: row.created_by === "learned" ? "learned" : "user",
    createdAt: row.created_at,
  };
}

/** All unified rules, ordered; optionally scoped to an account (globals included). */
export async function getRules(accountId?: string): Promise<UnifiedRule[]> {
  const db = await getDb();
  const rows =
    accountId == null
      ? await db.select<RuleRow[]>(`SELECT * FROM rules ORDER BY position, created_at`)
      : await db.select<RuleRow[]>(
          `SELECT * FROM rules WHERE account_id IS NULL OR account_id = $1 ORDER BY position, created_at`,
          [accountId],
        );
  return rows.map(toUnified);
}

export async function countRules(): Promise<number> {
  const db = await getDb();
  const rows = await db.select<{ c: number }[]>(`SELECT COUNT(*) AS c FROM rules`);
  return rows[0]?.c ?? 0;
}

export async function insertRule(rule: UnifiedRule): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO rules (id, account_id, name, position, enabled, match_all, conditions, actions, origin, created_by, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      rule.id,
      rule.accountId,
      rule.name,
      rule.position,
      rule.enabled ? 1 : 0,
      rule.matchAll ? 1 : 0,
      JSON.stringify(rule.conditions ?? []),
      JSON.stringify(rule.actions ?? []),
      rule.origin,
      rule.createdBy,
      rule.createdAt ?? Math.floor(Date.now() / 1000),
    ],
  );
}

export async function updateRule(rule: UnifiedRule): Promise<void> {
  const db = await getDb();
  await db.execute(
    `UPDATE rules SET
       account_id = $2, name = $3, position = $4, enabled = $5, match_all = $6,
       conditions = $7, actions = $8, origin = $9, created_by = $10
     WHERE id = $1`,
    [
      rule.id,
      rule.accountId,
      rule.name,
      rule.position,
      rule.enabled ? 1 : 0,
      rule.matchAll ? 1 : 0,
      JSON.stringify(rule.conditions ?? []),
      JSON.stringify(rule.actions ?? []),
      rule.origin,
      rule.createdBy,
    ],
  );
}

export async function deleteRule(id: string): Promise<void> {
  const db = await getDb();
  await db.execute(`DELETE FROM rules WHERE id = $1`, [id]);
}
