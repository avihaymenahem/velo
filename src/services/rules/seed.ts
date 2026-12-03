import { getDb } from "@/services/db/connection";
import { insertRule } from "@/services/db/rules";
import { getCategoryRules } from "@/services/db/categoryRules";
import type { RuleCondition } from "@/services/classifier/ruleEvaluator";
import type { FilterCriteria, FilterActions, DbFilterRule } from "@/services/db/filters";
import type { DbSmartLabelRule } from "@/services/db/smartLabelRules";
import type { RuleAction } from "./types";

async function countByOrigin(origin: string): Promise<number> {
  const db = await getDb();
  const rows = await db.select<{ c: number }[]>(
    "SELECT COUNT(*) AS c FROM rules WHERE origin = $1",
    [origin],
  );
  return rows[0]?.c ?? 0;
}

/** Convert legacy filter criteria into unified rule conditions (AND). */
function criteriaToConditions(c: FilterCriteria): RuleCondition[] {
  const conditions: RuleCondition[] = [];
  if (c.from) conditions.push({ field: "from", operator: "contains", value: c.from });
  if (c.to) conditions.push({ field: "to", operator: "contains", value: c.to });
  if (c.subject) conditions.push({ field: "subject", operator: "contains", value: c.subject });
  if (c.body) conditions.push({ field: "body", operator: "contains", value: c.body });
  if (c.hasAttachment) conditions.push({ field: "has_attachment", operator: "has", value: "" });
  return conditions;
}

/** Convert legacy filter actions into unified rule actions. */
function actionsFromFilter(a: FilterActions): RuleAction[] {
  const actions: RuleAction[] = [];
  if (a.applyLabel) actions.push({ type: "label", labelId: a.applyLabel });
  if (a.archive) actions.push({ type: "archive" });
  if (a.trash) actions.push({ type: "trash" });
  if (a.star) actions.push({ type: "star" });
  if (a.markRead) actions.push({ type: "markRead" });
  return actions;
}

async function seedCategoryRules(): Promise<void> {
  if ((await countByOrigin("category")) > 0) return;
  for (const rule of await getCategoryRules()) {
    await insertRule({
      id: rule.id,
      accountId: null,
      name: rule.category,
      position: rule.position,
      enabled: rule.enabled,
      matchAll: rule.matchAll,
      conditions: rule.conditions,
      actions: [{ type: "setCategory", category: rule.category }],
      origin: "category",
      createdBy: rule.createdBy,
      createdAt: rule.createdAt,
    });
  }
}

async function seedFilterRules(): Promise<void> {
  if ((await countByOrigin("filter")) > 0) return;
  const db = await getDb();
  const rows = await db.select<DbFilterRule[]>("SELECT * FROM filter_rules");
  for (const row of rows) {
    let criteria: FilterCriteria = {};
    let actions: FilterActions = {};
    try {
      criteria = JSON.parse(row.criteria_json || "{}") as FilterCriteria;
    } catch {
      criteria = {};
    }
    try {
      actions = JSON.parse(row.actions_json || "{}") as FilterActions;
    } catch {
      actions = {};
    }
    await insertRule({
      id: `filter:${row.id}`,
      accountId: row.account_id,
      name: row.name,
      position: row.sort_order,
      enabled: row.is_enabled === 1,
      matchAll: true,
      conditions: criteriaToConditions(criteria),
      actions: actionsFromFilter(actions),
      origin: "filter",
      createdBy: "user",
      createdAt: row.created_at,
    });
  }
}

async function seedSmartLabelRules(): Promise<void> {
  if ((await countByOrigin("smart")) > 0) return;
  const db = await getDb();
  const rows = await db.select<DbSmartLabelRule[]>("SELECT * FROM smart_label_rules");
  for (const row of rows) {
    let criteria: FilterCriteria = {};
    if (row.criteria_json) {
      try {
        criteria = JSON.parse(row.criteria_json) as FilterCriteria;
      } catch {
        criteria = {};
      }
    }
    await insertRule({
      id: `smart:${row.id}`,
      accountId: row.account_id,
      name: row.ai_description.slice(0, 60),
      position: row.sort_order,
      enabled: row.is_enabled === 1,
      matchAll: true,
      conditions: criteriaToConditions(criteria),
      actions: [{ type: "smartLabel", labelId: row.label_id, description: row.ai_description }],
      origin: "smart",
      createdBy: "user",
      createdAt: row.created_at,
    });
  }
}

/**
 * One-time migration of the legacy rule stores (category_rules, filter_rules,
 * smart_label_rules) into the unified `rules` table. Idempotent per origin, so
 * it also upgrades databases that were seeded before this stage existed.
 */
export async function ensureUnifiedRulesSeed(): Promise<void> {
  await seedCategoryRules();
  await seedFilterRules();
  await seedSmartLabelRules();
}
