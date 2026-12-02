import type { ClassifyInput } from "@/services/classifier/types";
import { evaluateRule } from "@/services/classifier/ruleEvaluator";
import type { UnifiedRule, RuleAction } from "./types";

export interface UnifiedEvalResult {
  /** Every action from the matching rules, in rule order. */
  actions: RuleAction[];
  /** Ids of the rules that matched (for explainability / debugging). */
  matchedRuleIds: string[];
}

/**
 * Evaluate a list of unified rules against one message.
 *
 * Filter-style rules are additive (every matching rule contributes its
 * actions), while category rules are first-match — category *selection* is
 * still resolved by the classifier's first-match path. This helper gathers all
 * matching rules' actions so a single execution layer can apply them.
 */
export function evaluateUnifiedRules(
  rules: UnifiedRule[],
  input: ClassifyInput,
): UnifiedEvalResult {
  const ordered = [...rules].sort((a, b) => a.position - b.position);
  const actions: RuleAction[] = [];
  const matchedRuleIds: string[] = [];
  for (const rule of ordered) {
    if (!rule.enabled) continue;
    if (evaluateRule(rule, input)) {
      matchedRuleIds.push(rule.id);
      actions.push(...rule.actions);
    }
  }
  return { actions, matchedRuleIds };
}
