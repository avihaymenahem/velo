import type { ThreadPriority } from "@/services/db/threadPriorities";

export interface PriorityRuleInput {
  category?: string | null;
  fromAddress?: string | null;
  isVipSender?: boolean;
  isFrequentContact?: boolean;
}

export interface PriorityRuleResult {
  priority: ThreadPriority;
  /** Stable English key — translated at display time via t(). */
  reason: string;
}

const LOW_CATEGORIES = new Set(["Promotions", "Social", "Newsletters"]);

/**
 * Zero-AI fast path for thread priorities. Returns null when no rule
 * matches — the caller should send those threads to the AI batch instead.
 */
export function prioritizeByRules(input: PriorityRuleInput): PriorityRuleResult | null {
  // VIP senders always surface at the top, regardless of category
  if (input.isVipSender) {
    return { priority: "urgent", reason: "VIP sender" };
  }
  // Bulk categories can be skipped without reading
  if (input.category && LOW_CATEGORIES.has(input.category)) {
    return { priority: "low", reason: `${input.category} email` };
  }
  // People the user talks to most are likely to need a response
  if (input.isFrequentContact) {
    return { priority: "action", reason: "Frequent contact" };
  }
  return null;
}
