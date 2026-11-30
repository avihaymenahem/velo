import type { ThreadPriority } from "@/services/db/threadPriorities";

export interface PriorityRuleInput {
  category?: string | null;
  fromAddress?: string | null;
  subject?: string | null;
  isVipSender?: boolean;
  isFrequentContact?: boolean;
  /**
   * True when the user has sent (replied to / written to) this sender before.
   * Undefined = unknown (stats unavailable) — reply-based rules then stay off.
   */
  hasRepliedToSender?: boolean;
  /** How many emails the user has received from this sender (this account). */
  senderEmailCount?: number;
}

export interface PriorityRuleResult {
  priority: ThreadPriority;
  /** Stable English key — translated at display time via t(). */
  reason: string;
}

const LOW_CATEGORIES = new Set(["Promotions", "Social", "Newsletters"]);

/**
 * Subjects that look like security-critical mail. Updates-category mail with
 * these keywords skips the fyi fast path so the AI (or the user) can look at
 * it — verification codes and security alerts must never be buried.
 */
const SECURITY_SUBJECT_RE =
  /security|验证|校验|auth|otp|密码|password|login|账单|异常|报警|告警/i;

/** A sender is treated as a broadcast source after this many received mails. */
const BROADCAST_SENDER_THRESHOLD = 5;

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
  // Senders the user has received plenty of mail from but never once replied
  // to are broadcast sources (reports, digests, notifications) — fyi.
  const neverReplied = input.hasRepliedToSender === false;
  if (neverReplied && (input.senderEmailCount ?? 0) >= BROADCAST_SENDER_THRESHOLD) {
    return { priority: "fyi", reason: "Never replied" };
  }
  // Updates mail is automated notifications/reports — fyi, unless the subject
  // looks security-critical (codes, alerts), which goes to the AI instead.
  if (input.category === "Updates") {
    const subject = input.subject ?? "";
    if (!SECURITY_SUBJECT_RE.test(subject)) {
      return { priority: "fyi", reason: "Updates email" };
    }
    return null;
  }
  // People the user actually talks to are likely to need a response; a
  // "frequent contact" the user has never once replied to is a one-way feed.
  if (input.isFrequentContact) {
    if (neverReplied) {
      return { priority: "fyi", reason: "Never replied" };
    }
    return { priority: "action", reason: "Frequent contact" };
  }
  return null;
}
