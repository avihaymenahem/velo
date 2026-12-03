import type { RuleGraph, RuleGraphEdge } from "./graphTypes";

/** Subjects that are pure noise for this user — skipped to FYI by default. */
export const DEFAULT_KEYWORD_SKIP_TERMS = ["云治理中心高危风险告警"];

/**
 * Subjects that look security-critical. Updates-category mail with these
 * keywords skips the fyi fast path so the AI (or the user) can look at it —
 * verification codes and security alerts must never be buried.
 *
 * Kept in sync with `priorityRules.ts` (SECURITY_SUBJECT_RE).
 */
export const SECURITY_SUBJECT_PATTERN =
  "security|验证|校验|auth|otp|密码|password|login|账单|异常|报警|告警";

const BULK_CATEGORIES = ["Promotions", "Social", "Newsletters"];

function edge(id: string, source: string, target: string, sourceHandle?: "true" | "false"): RuleGraphEdge {
  return sourceHandle ? { id, source, target, sourceHandle } : { id, source, target };
}

/**
 * The built-in rule graph. It reproduces the original hard-coded
 * `prioritizeByRules` order exactly, then prepends nothing and appends the
 * keyword-skip node right after VIP handling:
 *
 *   start → VIP? → keyword skip? → bulk category? → never-replied broadcast? →
 *   Updates? (security? → AI, else FYI) → frequent contact? (never replied?
 *   → FYI, else Action) → AI fallback
 *
 * A returned fresh object every call so callers can mutate freely.
 */
export function buildDefaultRuleGraph(): RuleGraph {
  return {
    version: 1,
    nodes: [
      { id: "start", type: "start", label: "Start", position: { x: 360, y: 0 } },

      {
        id: "c_vip",
        type: "condition",
        label: "VIP sender?",
        match: "all",
        clauses: [{ field: "isVipSender" }],
        position: { x: 360, y: 110 },
      },
      {
        id: "c_keyword",
        type: "condition",
        label: "Keyword skip",
        match: "any",
        clauses: [{ field: "subjectContains", values: [...DEFAULT_KEYWORD_SKIP_TERMS] }],
        position: { x: 360, y: 230 },
      },
      {
        id: "c_bulk",
        type: "condition",
        label: "Bulk category?",
        match: "all",
        clauses: [{ field: "categoryIn", values: [...BULK_CATEGORIES] }],
        position: { x: 360, y: 350 },
      },
      {
        id: "c_never",
        type: "condition",
        label: "Never replied & ≥5 received?",
        match: "all",
        clauses: [{ field: "neverReplied" }, { field: "receivedCountAtLeast", number: 5 }],
        position: { x: 360, y: 470 },
      },
      {
        id: "c_updates",
        type: "condition",
        label: "Updates category?",
        match: "all",
        clauses: [{ field: "categoryIn", values: ["Updates"] }],
        position: { x: 360, y: 590 },
      },
      {
        id: "c_security",
        type: "condition",
        label: "Security subject?",
        match: "all",
        clauses: [{ field: "subjectMatches", pattern: SECURITY_SUBJECT_PATTERN }],
        position: { x: 360, y: 710 },
      },
      {
        id: "c_freq",
        type: "condition",
        label: "Frequent contact?",
        match: "all",
        clauses: [{ field: "isFrequentContact" }],
        position: { x: 360, y: 830 },
      },
      {
        id: "c_freq_replied",
        type: "condition",
        label: "Never replied?",
        match: "all",
        clauses: [{ field: "neverReplied" }],
        position: { x: 360, y: 950 },
      },

      {
        id: "p_urgent",
        type: "priority",
        label: "Urgent",
        priority: "urgent",
        reason: "VIP sender",
        position: { x: 700, y: 110 },
      },
      {
        id: "p_keyword_fyi",
        type: "priority",
        label: "FYI (keyword skip)",
        priority: "fyi",
        reason: "Keyword skip",
        position: { x: 700, y: 230 },
      },
      {
        id: "p_low",
        type: "priority",
        label: "Low",
        priority: "low",
        reason: "{category} email",
        position: { x: 700, y: 350 },
      },
      {
        id: "p_never_fyi",
        type: "priority",
        label: "FYI (never replied)",
        priority: "fyi",
        reason: "Never replied",
        position: { x: 700, y: 470 },
      },
      {
        id: "p_updates_fyi",
        type: "priority",
        label: "FYI (updates)",
        priority: "fyi",
        reason: "Updates email",
        position: { x: 700, y: 710 },
      },
      {
        id: "p_freq_fyi",
        type: "priority",
        label: "FYI (never replied)",
        priority: "fyi",
        reason: "Never replied",
        position: { x: 700, y: 950 },
      },
      {
        id: "p_action",
        type: "priority",
        label: "Action needed",
        priority: "action",
        reason: "Frequent contact",
        position: { x: 1000, y: 950 },
      },
      {
        id: "ai_fallback",
        type: "ai_fallback",
        label: "AI fallback",
        position: { x: 700, y: 830 },
      },
    ],
    edges: [
      edge("e_start_vip", "start", "c_vip"),
      edge("e_vip_true", "c_vip", "p_urgent", "true"),
      edge("e_vip_false", "c_vip", "c_keyword", "false"),

      edge("e_keyword_true", "c_keyword", "p_keyword_fyi", "true"),
      edge("e_keyword_false", "c_keyword", "c_bulk", "false"),

      edge("e_bulk_true", "c_bulk", "p_low", "true"),
      edge("e_bulk_false", "c_bulk", "c_never", "false"),

      edge("e_never_true", "c_never", "p_never_fyi", "true"),
      edge("e_never_false", "c_never", "c_updates", "false"),

      edge("e_updates_true", "c_updates", "c_security", "true"),
      edge("e_updates_false", "c_updates", "c_freq", "false"),

      edge("e_security_true", "c_security", "ai_fallback", "true"),
      edge("e_security_false", "c_security", "p_updates_fyi", "false"),

      edge("e_freq_true", "c_freq", "c_freq_replied", "true"),
      edge("e_freq_false", "c_freq", "ai_fallback", "false"),

      edge("e_freq_replied_true", "c_freq_replied", "p_freq_fyi", "true"),
      edge("e_freq_replied_false", "c_freq_replied", "p_action", "false"),
    ],
  };
}
