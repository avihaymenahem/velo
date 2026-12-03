import {
  countCategories,
  getCategories,
  insertCategory,
  setDefaultCategory,
  type Category,
} from "@/services/db/categories";
import {
  countCategoryRules,
  insertCategoryRule,
} from "@/services/db/categoryRules";
import { getSetting } from "@/services/db/settings";
import { BUILTIN_CATEGORIES } from "@/services/classifier/types";
import {
  DEFAULT_RULE_CONFIG,
  normalizeRuleConfig,
} from "@/services/classifier/ruleConfig";
import type { CategoryRule, RuleCondition } from "@/services/classifier/ruleEvaluator";

/** Presentation defaults for the five built-in categories. */
export const BUILTIN_META: Record<
  string,
  { icon: string; color: string; description: string }
> = {
  Primary: { icon: "Inbox", color: "#6366f1", description: "重要的人和事" },
  Updates: { icon: "Bell", color: "#0ea5e9", description: "通知、账单、收据" },
  Promotions: { icon: "Tag", color: "#f59e0b", description: "优惠、营销" },
  Social: { icon: "Users", color: "#ec4899", description: "社交网络" },
  Newsletters: { icon: "Newspaper", color: "#10b981", description: "订阅、简报" },
};

function makeRuleId(): string {
  return `rule-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Ensure the categories and rules tables have data. On a fresh install this
 * seeds the five built-ins plus any custom categories from the old settings,
 * and converts the previous heuristic config into readable rules so behaviour
 * carries over. Idempotent: it only seeds when the tables are empty.
 */
export async function ensureCategoryData(): Promise<void> {
  if ((await countCategories()) === 0) {
    await seedCategories();
  }
  if ((await countCategoryRules()) === 0) {
    await seedRules();
  }
  const categories = await getCategories();
  if (categories.length > 0 && !categories.some((c) => c.isDefault)) {
    await setDefaultCategory(categories[0]!.name);
  }
}

async function seedCategories(): Promise<void> {
  const names: string[] = [...BUILTIN_CATEGORIES];

  // Carry over any custom categories the user created under the older model.
  try {
    const raw = await getSetting("custom_categories");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === "string" && item.trim() && !names.includes(item.trim())) {
            names.push(item.trim());
          }
        }
      }
    }
  } catch {
    /* ignore malformed legacy setting */
  }

  let position = 0;
  for (const name of names) {
    const meta = BUILTIN_META[name];
    const isBuiltin = (BUILTIN_CATEGORIES as readonly string[]).includes(name);
    await insertCategory({
      name,
      icon: meta?.icon ?? "Tag",
      color: meta?.color ?? "#6b7280",
      position: position++,
      archive: false,
      notify: true,
      description: meta?.description ?? null,
      isBuiltin,
      isDefault: name === "Primary",
    });
  }
}

async function seedRules(): Promise<void> {
  let config = DEFAULT_RULE_CONFIG;
  try {
    const raw = await getSetting("classifier_rules");
    if (raw) config = normalizeRuleConfig(JSON.parse(raw));
  } catch {
    config = DEFAULT_RULE_CONFIG;
  }

  const categories = new Set((await getCategories()).map((c) => c.name));
  const rules: CategoryRule[] = [];
  let position = 0;

  const add = (condition: RuleCondition, category: string): void => {
    if (!categories.has(category)) return;
    rules.push({
      id: makeRuleId(),
      position: position++,
      enabled: true,
      matchAll: true,
      conditions: [condition],
      category,
      createdBy: "user",
    });
  };

  for (const [label, category] of Object.entries(config.labelMap)) {
    add({ field: "label", operator: "is", value: label }, category);
  }
  if (config.socialDomains.length > 0) {
    add({ field: "from_domain", operator: "is", value: config.socialDomains.join("\n") }, "Social");
  }
  if (config.newsletterDomains.length > 0) {
    add(
      { field: "from_domain", operator: "is", value: config.newsletterDomains.join("\n") },
      "Newsletters",
    );
  }
  if (config.promoPrefixes.length > 0) {
    add({ field: "from_prefix", operator: "is", value: config.promoPrefixes.join("\n") }, "Promotions");
  }
  if (config.updatePrefixes.length > 0) {
    add({ field: "from_prefix", operator: "is", value: config.updatePrefixes.join("\n") }, "Updates");
  }

  for (const rule of rules) {
    await insertCategoryRule(rule);
  }

  if (config.defaultCategory && categories.has(config.defaultCategory)) {
    await setDefaultCategory(config.defaultCategory);
  }
}

export type { Category };
