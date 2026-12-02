/**
 * Thread classification — shared types and ports.
 *
 * This module owns the *decision* of which inbox category a thread belongs to.
 * It has no database or provider dependencies; Velo wires concrete models in
 * through `adapters/veloCategoryModel.ts` and keeps persistence (the
 * `thread_categories` table) and sync orchestration outside.
 *
 * Categories are open-ended: the five built-ins live in `BUILTIN_CATEGORIES`,
 * and users may add custom ones. Code that needs the full runtime list should
 * read it from the category store (`src/stores/categoryStore.ts`).
 */

/** The five inbox buckets that ship with Velo. */
export const BUILTIN_CATEGORIES = [
  "Primary",
  "Updates",
  "Promotions",
  "Social",
  "Newsletters",
] as const;

export type BuiltinCategory = (typeof BUILTIN_CATEGORIES)[number];

/**
 * Any category name — a built-in bucket or a user-defined custom category.
 *
 * Kept as a plain string so rule-driven and manual assignments can target
 * custom categories. Model-based classifiers are still restricted to the
 * built-ins via `isThreadCategory`.
 */
export type ThreadCategory = string;

/** The built-in categories as a mutable array (legacy alias). */
export const ALL_CATEGORIES: ThreadCategory[] = [...BUILTIN_CATEGORIES];

/** Which mechanism produced a classification. */
export type ClassifySource = "rules" | "jet" | "llm";

/** Everything the classifier needs to judge one thread. */
export interface ClassifyInput {
  threadId: string;
  /** Gmail-style label ids (e.g. "INBOX", "CATEGORY_PROMOTIONS"). */
  labelIds: string[];
  fromAddress: string | null;
  listUnsubscribe: string | null;
  /** Only read by the AI classifiers; the rule layer ignores these. */
  subject?: string;
  snippet?: string;
  /** Optional message fields used by filter-style unified rules. */
  to?: string | null;
  body?: string | null;
  hasAttachment?: boolean;
}

export interface ClassifyResult {
  threadId: string;
  category: ThreadCategory;
  source: ClassifySource;
  /** Present for model-based results (0..1). */
  confidence?: number;
  /** The rule that produced this result, when `source` is "rules". */
  ruleId?: string;
}

/**
 * Port for a local typed-decision model (jet-0.6b). The concrete client is
 * injected by an adapter so the classifier core stays provider-agnostic.
 */
export interface DecisionModel {
  decideCategory(
    input: ClassifyInput,
  ): Promise<{ category: ThreadCategory; confidence: number } | null>;
}

/**
 * Port for a chat LLM. Given a batch of inputs, returns a map of
 * threadId → category for the threads it was able to classify.
 */
export interface ChatModel {
  categorize(inputs: ClassifyInput[]): Promise<Map<string, ThreadCategory>>;
}

export interface ClassifyModels {
  /** Local decision model (preferred when confident). */
  decision?: DecisionModel;
  /** Chat LLM used as a fallback / for low-confidence cases. */
  chat?: ChatModel;
  /** Minimum decision-model confidence to accept. Defaults to 0.5. */
  decisionThreshold?: number;
}

/**
 * Whether a string is one of the five built-in categories.
 *
 * Used to validate model output: the local and chat models only ever emit the
 * built-ins, so custom categories are never accepted from them.
 */
export function isThreadCategory(value: string): value is BuiltinCategory {
  return (BUILTIN_CATEGORIES as readonly string[]).includes(value);
}
