import type { RuleCondition } from "@/services/classifier/ruleEvaluator";

/**
 * A single action a unified rule performs when it matches. Rules are evaluated
 * in order; the first match wins. (Stage 1 foundation — the runner that applies
 * these across sync is wired in a later stage.)
 */
export type RuleAction =
  | { type: "setCategory"; category: string }
  | { type: "label"; labelId: string; remove?: boolean }
  | { type: "archive" }
  | { type: "trash" }
  | { type: "star" }
  | { type: "markRead" }
  | { type: "notify" }
  | { type: "smartLabel"; labelId: string; description: string };

export type RuleOrigin = "category" | "filter" | "smart" | "user";

/** A row of the unified `rules` table. */
export interface UnifiedRule {
  id: string;
  accountId: string | null;
  name: string;
  position: number;
  enabled: boolean;
  matchAll: boolean;
  conditions: RuleCondition[];
  actions: RuleAction[];
  origin: RuleOrigin;
  createdBy: "user" | "learned";
  createdAt?: number;
}
