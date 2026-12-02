import { getDb } from "./connection";
import type { CategoryRule, RuleCondition } from "@/services/classifier/ruleEvaluator";

interface DbCategoryRule {
  id: string;
  position: number;
  enabled: number;
  match_all: number;
  conditions: string;
  category: string;
  created_by: string;
  created_at: number;
}

function parseConditions(raw: string): RuleCondition[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((c) => c && typeof c === "object")
      .map((c) => ({
        field: String(c.field),
        operator: String(c.operator),
        value: String(c.value ?? ""),
      })) as RuleCondition[];
  } catch {
    return [];
  }
}

function rowToRule(row: DbCategoryRule): CategoryRule {
  return {
    id: row.id,
    position: row.position,
    enabled: row.enabled === 1,
    matchAll: row.match_all === 1,
    conditions: parseConditions(row.conditions),
    category: row.category,
    createdBy: row.created_by === "learned" ? "learned" : "user",
    createdAt: row.created_at,
  };
}

export async function getCategoryRules(): Promise<CategoryRule[]> {
  const db = await getDb();
  const rows = await db.select<DbCategoryRule[]>(
    "SELECT * FROM category_rules ORDER BY position ASC, created_at ASC",
  );
  return rows.map(rowToRule);
}

export async function countCategoryRules(): Promise<number> {
  const db = await getDb();
  const rows = await db.select<{ n: number }[]>(
    "SELECT COUNT(*) AS n FROM category_rules",
  );
  return rows[0]?.n ?? 0;
}

export async function insertCategoryRule(rule: CategoryRule): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO category_rules
       (id, position, enabled, match_all, conditions, category, created_by, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      rule.id,
      rule.position,
      rule.enabled ? 1 : 0,
      rule.matchAll ? 1 : 0,
      JSON.stringify(rule.conditions),
      rule.category,
      rule.createdBy,
      rule.createdAt ?? Math.floor(Date.now() / 1000),
    ],
  );
}

export async function updateCategoryRule(rule: CategoryRule): Promise<void> {
  const db = await getDb();
  await db.execute(
    `UPDATE category_rules
        SET position = $1, enabled = $2, match_all = $3, conditions = $4, category = $5
      WHERE id = $6`,
    [
      rule.position,
      rule.enabled ? 1 : 0,
      rule.matchAll ? 1 : 0,
      JSON.stringify(rule.conditions),
      rule.category,
      rule.id,
    ],
  );
}

export async function deleteCategoryRule(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM category_rules WHERE id = $1", [id]);
}

export async function renameCategoryRuleTarget(
  oldName: string,
  newName: string,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE category_rules SET category = $1 WHERE category = $2",
    [newName, oldName],
  );
}

export async function deleteCategoryRulesFor(name: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM category_rules WHERE category = $1", [name]);
}
