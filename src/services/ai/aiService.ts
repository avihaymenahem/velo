import {
  getActiveProvider,
  getJetDecisionClient,
  isAiAvailable,
  isDecisionAvailable,
} from "./providerManager";
import { getAiCache, setAiCache } from "@/services/db/aiCache";
import { getSetting } from "@/services/db/settings";
import type { DbMessage } from "@/services/db/messages";
import type { DecisionClient, DecisionQuestion } from "./types";
import { callLlm, type DataLevel } from "./llmGateway";
import { classifyWithAi } from "@/services/classifier";
import { createVeloClassifyModels } from "@/services/classifier/adapters/veloCategoryModel";
import type { TFunction } from "@/i18n";
import {
  SUMMARIZE_PROMPT,
  COMPOSE_PROMPT,
  REPLY_PROMPT,
  IMPROVE_PROMPT,
  SHORTEN_PROMPT,
  FORMALIZE_PROMPT,
  SMART_REPLY_PROMPT,
  ASK_INBOX_PROMPT,
  SMART_LABEL_PROMPT,
  EXTRACT_TASK_PROMPT,
  PRIORITIZE_PROMPT,
  DIGEST_PROMPT,
} from "./prompts";

/**
 * All AI requests in this module go through callLlm (./llmGateway) — the
 * single privacy choke point that applies the local redaction engine and
 * the per-feature data level (L0 metadata / L1 redacted body / L2 full)
 * before anything leaves the machine, and writes the local audit log.
 */

function formatMessageForSummary(msg: DbMessage): string {
  const from = msg.from_name
    ? `${msg.from_name} <${msg.from_address}>`
    : (msg.from_address ?? "Unknown");
  const date = new Date(msg.date).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const body = (msg.body_text ?? msg.snippet ?? "").trim();
  return `<email_content>From: ${from}\nDate: ${date}\n\n${body}</email_content>`;
}

/** Result of an AI call that surfaces its privacy level to the UI. */
export interface AiContentResult<T> {
  value: T;
  /** Data level actually used, or null when served from the local cache. */
  level: DataLevel | null;
  /** Number of sensitive values masked at L1 (0 at L0/L2 or from cache). */
  redactionCount: number;
}

/** Short badge text describing what an AI feature actually sent. */
export function privacyBadgeLabel(
  level: DataLevel,
  redactionCount: number,
  t: TFunction,
): string {
  if (level === "L0") return t("L0 · Metadata only");
  if (level === "L2") return t("L2 · Full body");
  return redactionCount > 0
    ? t("L1 · Redacted ({count})", { count: redactionCount })
    : t("L1 · Redacted");
}

export async function summarizeThread(
  threadId: string,
  accountId: string,
  messages: DbMessage[],
): Promise<AiContentResult<string>> {
  // Check cache first
  const cached = await getAiCache(accountId, threadId, "summary");
  if (cached) return { value: cached, level: null, redactionCount: 0 };

  const subject = messages[0]?.subject ?? "No subject";
  const meta =
    `Subject: ${subject}\n` +
    messages
      .map((m) => `From: ${m.from_name ?? m.from_address ?? "unknown"}`)
      .join("\n");
  const formatted = messages.map(formatMessageForSummary).join("\n---\n");
  const combined = `Subject: ${subject}\n\n${formatted}`.slice(0, 6000);
  const result = await callLlm("summary", SUMMARIZE_PROMPT, { meta, body: combined });

  // Cache the result
  await setAiCache(accountId, threadId, "summary", result.text);
  return { value: result.text, level: result.level, redactionCount: result.redactionCount };
}

export async function composeFromPrompt(instructions: string): Promise<string> {
  const result = await callLlm("compose", COMPOSE_PROMPT, { body: instructions });
  return result.text;
}

export async function generateReply(
  messagesText: string[],
  instructions?: string,
): Promise<string> {
  const combined = messagesText.join("\n---\n").slice(0, 4000);
  const body = `<email_content>${combined}</email_content>`;
  const meta = instructions ? `Instructions: ${instructions}` : undefined;
  const result = await callLlm("reply", REPLY_PROMPT, { meta, body });
  return result.text;
}

export type TransformType = "improve" | "shorten" | "formalize";

export async function transformText(
  text: string,
  type: TransformType,
): Promise<string> {
  const prompts: Record<TransformType, string> = {
    improve: IMPROVE_PROMPT,
    shorten: SHORTEN_PROMPT,
    formalize: FORMALIZE_PROMPT,
  };
  const result = await callLlm("transform", prompts[type], { body: text });
  return result.text;
}

export async function generateSmartReplies(
  threadId: string,
  accountId: string,
  messages: DbMessage[],
): Promise<AiContentResult<string[]>> {
  // Check cache first
  const cached = await getAiCache(accountId, threadId, "smart_replies");
  if (cached) {
    try {
      return { value: JSON.parse(cached) as string[], level: null, redactionCount: 0 };
    } catch {
      // Corrupted cache, regenerate
    }
  }

  const formatted = messages.map(formatMessageForSummary).join("\n---\n");
  const combined = formatted.slice(0, 4000);
  const result = await callLlm("smart_replies", SMART_REPLY_PROMPT, {
    body: `<email_content>${combined}</email_content>`,
  });

  // Parse JSON array from response
  let replies: string[];
  try {
    // Extract JSON array from the response (handle potential markdown wrapping)
    // Use non-greedy match to avoid capturing extra content
    const jsonMatch = result.text.match(/\[[\s\S]*?\]/);
    replies = jsonMatch ? JSON.parse(jsonMatch[0]) as string[] : [result.text];
  } catch {
    // If parsing fails, split by newlines as fallback
    replies = result.text
      .split("\n")
      .map((l) => l.replace(/^\d+\.\s*/, "").trim())
      .filter(Boolean)
      .slice(0, 3);
  }

  // Validate and sanitize each reply
  replies = replies
    .filter((r): r is string => typeof r === "string")
    .map((r) => r.replace(/<[^>]*>/g, "").slice(0, 200));

  // Ensure exactly 3 replies
  while (replies.length < 3) replies.push("Thanks for the update.");
  replies = replies.slice(0, 3);

  // Cache the result
  await setAiCache(accountId, threadId, "smart_replies", JSON.stringify(replies));
  return { value: replies, level: result.level, redactionCount: result.redactionCount };
}

export async function askInbox(
  question: string,
  _accountId: string,
  context: string,
): Promise<string> {
  const meta = `Question: ${question}`;
  const body = `<email_content>${context}</email_content>`;
  const result = await callLlm("ask_inbox", ASK_INBOX_PROMPT, { meta, body });
  return result.text;
}

/**
 * Local decision model (jet-0.6b) tuning. The 0.6B model is fast but makes
 * occasional confident-looking mistakes, so results below these thresholds are
 * sent to the chat provider when one is configured. The instructions below are
 * declarative on purpose: the `noul` head was trained on statements, not
 * questions (see the smart-label path).
 */
const DEFAULT_JET_CATEGORY_CONFIDENCE = 0.5;
const DEFAULT_JET_PRIORITY_CONFIDENCE = 0.45;
const DEFAULT_JET_SMART_LABEL_THRESHOLD = 0.5;
const DEFAULT_JET_NOTIFY_CONFIDENCE = 0.5;
const JET_STATE_SNIPPET_CHARS = 1200;

interface JetThresholds {
  category: number;
  priority: number;
  smartLabel: number;
  notify: number;
}

function parseThreshold(value: string | null, fallback: number): number {
  if (value === null || value.trim() === "") return fallback;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : fallback;
}

/** Read the user's confidence thresholds once per classification batch. */
async function getJetThresholds(): Promise<JetThresholds> {
  const [category, priority, smartLabel, notify] = await Promise.all([
    getSetting("jet_category_confidence"),
    getSetting("jet_priority_confidence"),
    getSetting("jet_smart_label_threshold"),
    getSetting("jet_notify_confidence"),
  ]);
  return {
    category: parseThreshold(category, DEFAULT_JET_CATEGORY_CONFIDENCE),
    priority: parseThreshold(priority, DEFAULT_JET_PRIORITY_CONFIDENCE),
    smartLabel: parseThreshold(smartLabel, DEFAULT_JET_SMART_LABEL_THRESHOLD),
    notify: parseThreshold(notify, DEFAULT_JET_NOTIFY_CONFIDENCE),
  };
}

interface JetThreadInput {
  id: string;
  subject: string;
  snippet: string;
  fromAddress: string;
  /**
   * Reply-history signal for prioritization: true = the user has sent mail to
   * this sender before, false = never. Undefined = unknown.
   */
  repliedBefore?: boolean;
}

function formatJetState(thread: JetThreadInput): string {
  const snippet = (thread.snippet ?? "").slice(0, JET_STATE_SNIPPET_CHARS);
  const base = `From: ${thread.fromAddress || "unknown"}\nSubject: ${thread.subject || "(no subject)"}\n\n${snippet}`;
  if (thread.repliedBefore === false) {
    return `${base}\n\nThe user has never replied to this sender's emails.`;
  }
  return base;
}

const JET_CATEGORY_QUESTION: DecisionQuestion = {
  type: "choice",
  instructions: "Choose the single inbox category that best fits this email.",
  criteria: {
    Primary:
      "Personal correspondence, direct work email, or an important message requiring action",
    Updates: "Notifications, receipts, order confirmations, or automated account updates",
    Promotions: "Marketing emails, deals, offers, or advertisements",
    Social: "Social media notifications or social network updates",
    Newsletters: "Subscribed newsletters, digests, or blog updates",
  },
};

const JET_PRIORITY_QUESTION: DecisionQuestion = {
  type: "choice",
  instructions: "Choose how urgently the user needs to handle this email.",
  criteria: {
    urgent:
      "Must be handled today: a direct question awaiting the user's reply, a deadline today or tomorrow, a time-sensitive request, a meeting change today, or an account/security alert",
    action:
      "Needs a reply or action from this specific user within a few days — the sender asks the user a question or assigns the user a task, and it is not time-critical today",
    fyi: "Useful to know but needs no reply: recurring reports or digests, status updates, confirmations, announcements, or broadcast mail not addressed to the user personally",
    low: "Can be skipped: marketing, newsletters, automated notifications, mass mail with no action",
  },
};

const JET_NOTIFY_QUESTION: DecisionQuestion = {
  type: "choice",
  instructions:
    "Decide whether this email should interrupt the user with a desktop notification right now.",
  criteria: {
    notify:
      "The user needs to see this soon: a direct question or request addressed to them, a deadline today or tomorrow, a meeting change, or a security/account alert",
    silent:
      "Marketing, newsletters, automated notifications, receipts, social updates, or mass mail the user can read later",
  },
};

const VALID_CATEGORIES = new Set(["Primary", "Updates", "Promotions", "Social", "Newsletters"]);

/**
 * Refine thread categories with AI (local decision model first, chat LLM
 * fallback). The judgment logic lives in `@/services/classifier`; this wrapper
 * only adapts the thread shape and collapses results to id → category.
 */
export async function categorizeThreads(threads: JetThreadInput[]): Promise<Map<string, string>> {
  if (threads.length === 0) return new Map();

  const results = await classifyWithAi(
    threads.map((t) => ({
      threadId: t.id,
      labelIds: [],
      fromAddress: t.fromAddress || null,
      listUnsubscribe: null,
      subject: t.subject,
      snippet: t.snippet,
    })),
    await createVeloClassifyModels(),
  );

  const categories = new Map<string, string>();
  for (const [threadId, result] of results) {
    categories.set(threadId, result.category);
  }
  return categories;
}

const VALID_PRIORITIES = new Set(["urgent", "action", "fyi", "low"]);

/**
 * AI batch prioritization. Input threads should already have rule-based hits
 * filtered out by the caller. Returns a map of thread ID -> {priority, reason},
 * validating thread IDs and priority levels against the input.
 */
async function prioritizeThreadsWithLlm(
  threads: JetThreadInput[],
): Promise<Map<string, { priority: string; reason: string | null }>> {
  // Metadata lines are always sent (even at L0); the full lines below carry
  // the snippets and are dropped or redacted per the feature's data level.
  // Reply history is metadata too — a strong broadcast-sender signal.
  const repliedTag = (t: JetThreadInput) =>
    t.repliedBefore === undefined ? "" : ` | Replied:${t.repliedBefore ? "yes" : "no"}`;
  const metaLines = threads.map(
    (t) => `<email_content>ID:${t.id} | From:${t.fromAddress} | Subject:${t.subject}${repliedTag(t)}</email_content>`,
  );
  const fullLines = threads.map(
    (t) =>
      `<email_content>ID:${t.id} | From:${t.fromAddress} | Subject:${t.subject}${repliedTag(t)} | ${t.snippet}</email_content>`,
  );

  const validThreadIds = new Set(threads.map((t) => t.id));

  const result = (
    await callLlm("auto_prioritize", PRIORITIZE_PROMPT, {
      meta: metaLines.join("\n"),
      body: fullLines.join("\n"),
    })
  ).text;
  const priorities = new Map<string, { priority: string; reason: string | null }>();

  for (const line of result.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const firstColon = trimmed.indexOf(":");
    if (firstColon === -1) continue;
    const threadId = trimmed.slice(0, firstColon).trim();
    const rest = trimmed.slice(firstColon + 1);
    const secondColon = rest.indexOf(":");
    const priority = (secondColon === -1 ? rest : rest.slice(0, secondColon)).trim();
    const reason = secondColon === -1 ? null : rest.slice(secondColon + 1).trim();
    // Validate: only accept known thread IDs and valid priority levels
    if (threadId && priority && validThreadIds.has(threadId) && VALID_PRIORITIES.has(priority)) {
      priorities.set(threadId, { priority, reason: reason ? reason.slice(0, 100) : null });
    }
  }

  return priorities;
}

async function prioritizeThreadsWithJet(
  client: DecisionClient,
  threads: JetThreadInput[],
  confidenceThreshold: number,
): Promise<Map<string, { priority: string; reason: string | null }>> {
  const decided = new Map<string, { priority: string; reason: string | null }>();
  const bestEffort = new Map<string, { priority: string; reason: string | null }>();
  const needsLlm: JetThreadInput[] = [];

  for (const thread of threads) {
    try {
      const { answers } = await client.decide(formatJetState(thread), {
        priority: JET_PRIORITY_QUESTION,
      });
      const answer = answers.priority;
      if (answer?.type === "choice" && VALID_PRIORITIES.has(answer.choice)) {
        // Jet returns a decision, not prose, so there is no reason string.
        const entry = { priority: answer.choice, reason: null };
        if (answer.confidence >= confidenceThreshold) {
          decided.set(thread.id, entry);
        } else {
          bestEffort.set(thread.id, entry);
          needsLlm.push(thread);
        }
      } else {
        needsLlm.push(thread);
      }
    } catch {
      needsLlm.push(thread);
    }
  }

  if (needsLlm.length > 0) {
    if (await isAiAvailable()) {
      const fallback = await prioritizeThreadsWithLlm(needsLlm);
      for (const [id, result] of fallback) {
        decided.set(id, result);
      }
    } else {
      for (const thread of needsLlm) {
        const guess = bestEffort.get(thread.id);
        if (guess) decided.set(thread.id, guess);
      }
    }
  }

  return decided;
}

export async function prioritizeThreads(
  threads: JetThreadInput[],
): Promise<Map<string, { priority: string; reason: string | null }>> {
  if (threads.length > 0 && (await isDecisionAvailable())) {
    const client = await getJetDecisionClient();
    if (client) {
      const thresholds = await getJetThresholds();
      return prioritizeThreadsWithJet(client, threads, thresholds.priority);
    }
  }
  return prioritizeThreadsWithLlm(threads);
}

export interface NotificationDecision {
  category: string;
  notify: "notify" | "silent";
  confidence: number;
}

/**
 * One Jet call that classifies the email and decides whether it deserves a
 * desktop notification. Asking for both in the same request keeps the
 * notification path free of the category/priority race in the sync pipeline:
 * a freshly synced thread often has no stored category yet.
 *
 * Returns null when Jet is unavailable, the answers are not confident enough,
 * or the response is malformed — callers then fall back to the pure
 * shouldNotifyForMessage rules.
 */
export async function decideNotification(
  thread: JetThreadInput,
): Promise<NotificationDecision | null> {
  try {
    if (!(await isDecisionAvailable())) return null;
    const client = await getJetDecisionClient();
    if (!client) return null;

    const thresholds = await getJetThresholds();
    const { answers } = await client.decide(formatJetState(thread), {
      category: JET_CATEGORY_QUESTION,
      notify: JET_NOTIFY_QUESTION,
    });

    const categoryAnswer = answers.category;
    const notifyAnswer = answers.notify;

    if (categoryAnswer?.type !== "choice" || !VALID_CATEGORIES.has(categoryAnswer.choice)) {
      return null;
    }
    if (
      notifyAnswer?.type !== "choice" ||
      (notifyAnswer.choice !== "notify" && notifyAnswer.choice !== "silent")
    ) {
      return null;
    }
    if (
      categoryAnswer.confidence < thresholds.category ||
      notifyAnswer.confidence < thresholds.notify
    ) {
      return null;
    }

    return {
      category: categoryAnswer.choice,
      notify: notifyAnswer.choice,
      confidence: Math.min(categoryAnswer.confidence, notifyAnswer.confidence),
    };
  } catch {
    return null;
  }
}

/**
 * Generate a one-paragraph digest over today's low-priority emails so the
 * user can skip reading them individually.
 */
export async function generateDailyDigest(
  items: { fromAddress: string | null; subject: string | null; snippet: string | null }[],
): Promise<string> {
  if (items.length === 0) return "";
  // Metadata lines are always sent (even at L0); snippet lines below are
  // dropped or redacted per the feature's data level.
  const metaLines = items.map(
    (i) => `<email_content>From:${i.fromAddress ?? "unknown"} | Subject:${i.subject ?? ""}</email_content>`,
  );
  const fullLines = items.map(
    (i) =>
      `<email_content>From:${i.fromAddress ?? "unknown"} | Subject:${i.subject ?? ""} | ${(i.snippet ?? "").slice(0, 120)}</email_content>`,
  );
  return (
    await callLlm("daily_digest", DIGEST_PROMPT, {
      meta: metaLines.join("\n"),
      body: fullLines.join("\n"),
    })
  ).text;
}

async function classifyThreadsWithLlm(
  threads: JetThreadInput[],
  labelRules: { labelId: string; description: string }[],
): Promise<Map<string, string[]>> {
  const labelDefs = labelRules
    .map((r) => `LABEL_ID:${r.labelId} — ${r.description}`)
    .join("\n");

  // Metadata lines are always sent (even at L0); the full lines below carry
  // the snippets and are dropped or redacted per the feature's data level.
  const metaThreadLines = threads.map(
    (t) => `<email_content>ID:${t.id} | From:${t.fromAddress} | Subject:${t.subject}</email_content>`,
  );
  const fullLines = threads.map(
    (t) => `<email_content>ID:${t.id} | From:${t.fromAddress} | Subject:${t.subject} | ${t.snippet}</email_content>`,
  );

  const validThreadIds = new Set(threads.map((t) => t.id));
  const validLabelIds = new Set(labelRules.map((r) => r.labelId));

  const result = (
    await callLlm("smart_label", SMART_LABEL_PROMPT, {
      meta: `Label definitions:\n${labelDefs}\n\nThreads:\n${metaThreadLines.join("\n")}`,
      body: fullLines.join("\n"),
    })
  ).text;
  const assignments = new Map<string, string[]>();

  for (const line of result.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx === -1) continue;
    const threadId = trimmed.slice(0, colonIdx).trim();
    const labelsPart = trimmed.slice(colonIdx + 1).trim();
    if (!threadId || !labelsPart || !validThreadIds.has(threadId)) continue;

    const labelIds = labelsPart
      .split(",")
      .map((l) => l.trim())
      .filter((l) => validLabelIds.has(l));

    if (labelIds.length > 0) {
      assignments.set(threadId, labelIds);
    }
  }

  return assignments;
}

async function classifyThreadsWithJet(
  client: DecisionClient,
  threads: JetThreadInput[],
  labelRules: { labelId: string; description: string }[],
  matchThreshold: number,
): Promise<Map<string, string[]>> {
  const assignments = new Map<string, string[]>();
  const failed: JetThreadInput[] = [];

  for (const thread of threads) {
    // One request per email, one noul question per label. Statements, not
    // questions: the noul head was trained on declarative instructions.
    const questions: Record<string, DecisionQuestion> = {};
    for (const rule of labelRules) {
      questions[rule.labelId] = {
        type: "noul",
        instructions: `This email matches the label: ${rule.description}.`,
      };
    }

    try {
      const { answers } = await client.decide(formatJetState(thread), questions);
      const matched: string[] = [];
      for (const rule of labelRules) {
        const answer = answers[rule.labelId];
        if (answer?.type === "noul" && answer.noul >= matchThreshold) {
          matched.push(rule.labelId);
        }
      }
      if (matched.length > 0) {
        assignments.set(thread.id, matched);
      }
    } catch {
      failed.push(thread);
    }
  }

  if (failed.length > 0 && (await isAiAvailable())) {
    const fallback = await classifyThreadsWithLlm(failed, labelRules);
    for (const [id, labelIds] of fallback) {
      assignments.set(id, labelIds);
    }
  }

  return assignments;
}

export async function classifyThreadsBySmartLabels(
  threads: JetThreadInput[],
  labelRules: { labelId: string; description: string }[],
): Promise<Map<string, string[]>> {
  // The decision API accepts at most 64 questions per request, one per label.
  const jetCanHandle =
    threads.length > 0 && labelRules.length > 0 && labelRules.length <= 60;

  if (jetCanHandle && (await isDecisionAvailable())) {
    const client = await getJetDecisionClient();
    if (client) {
      const thresholds = await getJetThresholds();
      return classifyThreadsWithJet(client, threads, labelRules, thresholds.smartLabel);
    }
  }
  return classifyThreadsWithLlm(threads, labelRules);
}

export async function extractTaskFromThread(
  _threadId: string,
  _accountId: string,
  messages: DbMessage[],
): Promise<string> {
  const subject = messages[0]?.subject ?? "No subject";
  const formatted = messages.map(formatMessageForSummary).join("\n---\n");
  const body = `<email_content>Subject: ${subject}\n\n${formatted}</email_content>`.slice(0, 6000);
  const result = await callLlm("task_extract", EXTRACT_TASK_PROMPT, {
    meta: `Subject: ${subject}`,
    body,
  });
  return result.text;
}

export async function testConnection(): Promise<boolean> {
  try {
    const provider = await getActiveProvider();
    return await provider.testConnection();
  } catch {
    return false;
  }
}
