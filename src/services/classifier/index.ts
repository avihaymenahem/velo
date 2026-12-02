export * from "./types";
export {
  classifyByRules,
  categorizeByRules,
  type CategorizationInput,
} from "./ruleClassifier";
export { classifyWithAi } from "./aiClassifier";
export {
  DEFAULT_RULE_CONFIG,
  normalizeRuleConfig,
  getRuleConfig,
  setRuleConfig,
  type ClassifierRuleConfig,
} from "./ruleConfig";
export * from "./ruleEvaluator";

import { classifyByRules } from "./ruleClassifier";
import { getRuleConfig } from "./ruleConfig";
import { classifyByRuleList, type CategoryRule } from "./ruleEvaluator";
import type { ClassifyInput, ClassifyResult } from "./types";

/**
 * Runtime rule set + fallback category, populated by the category store after
 * it loads from the database. Kept in a module cache so the synchronous
 * `classify()` path (called from sync and backfill) needs no I/O.
 */
let cachedRules: CategoryRule[] = [];
let cachedDefault = "Primary";

/** Replace the active rule set. Called on startup and after rule edits. */
export function setCategoryRules(rules: CategoryRule[], defaultCategory: string): void {
  cachedRules = [...rules].sort((a, b) => a.position - b.position);
  cachedDefault = defaultCategory || "Primary";
}

/** The rule set currently used by `classify()` (mainly for tests/debugging). */
export function getCategoryRules(): CategoryRule[] {
  return cachedRules;
}

/**
 * Classify a single thread with the deterministic rule layer.
 *
 * Uses the active, user-authored global rule list (first match wins) and falls
 * back to the configured default category. Until rules are loaded it falls
 * back to the legacy heuristic config, so early calls stay sane.
 */
export function classify(input: ClassifyInput): ClassifyResult {
  if (cachedRules.length > 0) {
    const match = classifyByRuleList(cachedRules, input);
    return {
      threadId: input.threadId,
      category: match ? match.category : cachedDefault,
      source: "rules",
      ruleId: match?.ruleId,
    };
  }
  return classifyByRules(input, getRuleConfig());
}
