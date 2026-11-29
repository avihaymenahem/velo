import {
  getActiveProvider,
  getJetDecisionClient,
  isAiAvailable,
  isDecisionAvailable,
} from "./providerManager";
import { getAiCache, setAiCache } from "@/services/db/aiCache";
import { getSetting } from "@/services/db/settings";
import { AiError } from "./errors";
import type { DbMessage } from "@/services/db/messages";
import type { DecisionClient, DecisionQuestion } from "./types";
import { t } from "@/i18n";
import {
  SUMMARIZE_PROMPT,
  COMPOSE_PROMPT,
  REPLY_PROMPT,
  IMPROVE_PROMPT,
  SHORTEN_PROMPT,
  FORMALIZE_PROMPT,
  CATEGORIZE_PROMPT,
  SMART_REPLY_PROMPT,
  ASK_INBOX_PROMPT,
  SMART_LABEL_PROMPT,
  EXTRACT_TASK_PROMPT,
  PRIORITIZE_PROMPT,
  DIGEST_PROMPT,
} from "./prompts";

/** Global timeout for a single AI call — keeps hung endpoints from blocking the chain. */
const AI_TIMEOUT_MS = 120_000;

async function callAi(systemPrompt: string, userContent: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
  try {
    const provider = await getActiveProvider();
    // Race: guarantees rejection even if a provider ignores the signal.
    return await Promise.race([
      provider.complete({ systemPrompt, userContent, signal: controller.signal }),
      new Promise<never>((_, reject) => {
        controller.signal.addEventListener(
          "abort",
          () => reject(new AiError("TIMEOUT", t("AI request timed out"))),
          { once: true },
        );
      }),
    ]);
  } catch (err) {
    if (err instanceof AiError) throw err;
    const message = err instanceof Error ? err.message : String(err);
    if (controller.signal.aborted) {
      throw new AiError("TIMEOUT", t("AI request timed out"));
    }
    if (message.includes("401") || message.includes("authentication")) {
      throw new AiError("AUTH_ERROR", t("Invalid API key"));
    }
    if (message.includes("429") || message.includes("rate")) {
      throw new AiError("RATE_LIMITED", t("Rate limited — please try again shortly"));
    }
    throw new AiError("NETWORK_ERROR", message);
  } finally {
    clearTimeout(timer);
  }
}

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

export async function summarizeThread(
  threadId: string,
  accountId: string,
  messages: DbMessage[],
): Promise<string> {
  // Check cache first
  const cached = await getAiCache(accountId, threadId, "summary");
  if (cached) return cached;

  const subject = messages[0]?.subject ?? "No subject";
  const formatted = messages.map(formatMessageForSummary).join("\n---\n");
  const combined = `Subject: ${subject}\n\n${formatted}`.slice(0, 6000);
  const summary = await callAi(SUMMARIZE_PROMPT, combined);

  // Cache the result
  await setAiCache(accountId, threadId, "summary", summary);
  return summary;
}

export async function composeFromPrompt(instructions: string): Promise<string> {
  return callAi(COMPOSE_PROMPT, instructions);
}

export async function generateReply(
  messagesText: string[],
  instructions?: string,
): Promise<string> {
  const combined = messagesText.join("\n---\n").slice(0, 4000);
  const userContent = instructions
    ? `<email_content>${combined}</email_content>\n\nInstructions: ${instructions}`
    : `<email_content>${combined}</email_content>`;
  return callAi(REPLY_PROMPT, userContent);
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
  return callAi(prompts[type], text);
}

export async function generateSmartReplies(
  threadId: string,
  accountId: string,
  messages: DbMessage[],
): Promise<string[]> {
  // Check cache first
  const cached = await getAiCache(accountId, threadId, "smart_replies");
  if (cached) {
    try {
      return JSON.parse(cached) as string[];
    } catch {
      // Corrupted cache, regenerate
    }
  }

  const formatted = messages.map(formatMessageForSummary).join("\n---\n");
  const combined = formatted.slice(0, 4000);
  const result = await callAi(SMART_REPLY_PROMPT, `<email_content>${combined}</email_content>`);

  // Parse JSON array from response
  let replies: string[];
  try {
    // Extract JSON array from the response (handle potential markdown wrapping)
    // Use non-greedy match to avoid capturing extra content
    const jsonMatch = result.match(/\[[\s\S]*?\]/);
    replies = jsonMatch ? JSON.parse(jsonMatch[0]) as string[] : [result];
  } catch {
    // If parsing fails, split by newlines as fallback
    replies = result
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
  return replies;
}

export async function askInbox(
  question: string,
  _accountId: string,
  context: string,
): Promise<string> {
  const userContent = `<email_content>${context}</email_content>\n\nQuestion: ${question}`;
  return callAi(ASK_INBOX_PROMPT, userContent);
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
const JET_STATE_SNIPPET_CHARS = 1200;

interface JetThresholds {
  category: number;
  priority: number;
  smartLabel: number;
}

function parseThreshold(value: string | null, fallback: number): number {
  if (value === null || value.trim() === "") return fallback;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : fallback;
}

/** Read the user's confidence thresholds once per classification batch. */
async function getJetThresholds(): Promise<JetThresholds> {
  const [category, priority, smartLabel] = await Promise.all([
    getSetting("jet_category_confidence"),
    getSetting("jet_priority_confidence"),
    getSetting("jet_smart_label_threshold"),
  ]);
  return {
    category: parseThreshold(category, DEFAULT_JET_CATEGORY_CONFIDENCE),
    priority: parseThreshold(priority, DEFAULT_JET_PRIORITY_CONFIDENCE),
    smartLabel: parseThreshold(smartLabel, DEFAULT_JET_SMART_LABEL_THRESHOLD),
  };
}

interface JetThreadInput {
  id: string;
  subject: string;
  snippet: string;
  fromAddress: string;
}

function formatJetState(thread: JetThreadInput): string {
  const snippet = (thread.snippet ?? "").slice(0, JET_STATE_SNIPPET_CHARS);
  return `From: ${thread.fromAddress || "unknown"}\nSubject: ${thread.subject || "(no subject)"}\n\n${snippet}`;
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
    action: "Needs a reply or action within a few days, but not time-critical today",
    fyi: "Useful to know but needs no reply: status updates, confirmations, announcements",
    low: "Can be skipped: marketing, newsletters, automated notifications, mass mail with no action",
  },
};

const VALID_CATEGORIES = new Set(["Primary", "Updates", "Promotions", "Social", "Newsletters"]);

async function categorizeThreadsWithLlm(threads: JetThreadInput[]): Promise<Map<string, string>> {
  const input = threads
    .map((t) => `<email_content>ID:${t.id} | From:${t.fromAddress} | Subject:${t.subject} | ${t.snippet}</email_content>`)
    .join("\n");

  const validThreadIds = new Set(threads.map((t) => t.id));

  const result = await callAi(CATEGORIZE_PROMPT, input);
  const categories = new Map<string, string>();

  for (const line of result.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx === -1) continue;
    const threadId = trimmed.slice(0, colonIdx).trim();
    const category = trimmed.slice(colonIdx + 1).trim();
    // Validate: only accept known thread IDs and valid categories
    if (threadId && category && validThreadIds.has(threadId) && VALID_CATEGORIES.has(category)) {
      categories.set(threadId, category);
    }
  }

  return categories;
}

async function categorizeThreadsWithJet(
  client: DecisionClient,
  threads: JetThreadInput[],
  confidenceThreshold: number,
): Promise<Map<string, string>> {
  const decided = new Map<string, string>();
  const bestEffort = new Map<string, string>();
  const needsLlm: JetThreadInput[] = [];

  // The model classifies one email at a time reliably; a shared state across
  // several emails collapses to the same answer.
  for (const thread of threads) {
    try {
      const { answers } = await client.decide(formatJetState(thread), {
        category: JET_CATEGORY_QUESTION,
      });
      const answer = answers.category;
      if (answer?.type === "choice" && VALID_CATEGORIES.has(answer.choice)) {
        if (answer.confidence >= confidenceThreshold) {
          decided.set(thread.id, answer.choice);
        } else {
          bestEffort.set(thread.id, answer.choice);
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
      const fallback = await categorizeThreadsWithLlm(needsLlm);
      for (const [id, category] of fallback) {
        decided.set(id, category);
      }
    } else {
      // Jet is the only configured backend: keep its best guess.
      for (const thread of needsLlm) {
        const guess = bestEffort.get(thread.id);
        if (guess) decided.set(thread.id, guess);
      }
    }
  }

  return decided;
}

export async function categorizeThreads(threads: JetThreadInput[]): Promise<Map<string, string>> {
  if (threads.length > 0 && (await isDecisionAvailable())) {
    const client = await getJetDecisionClient();
    if (client) {
      const thresholds = await getJetThresholds();
      return categorizeThreadsWithJet(client, threads, thresholds.category);
    }
  }
  return categorizeThreadsWithLlm(threads);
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
  const input = threads
    .map((t) => `<email_content>ID:${t.id} | From:${t.fromAddress} | Subject:${t.subject} | ${t.snippet}</email_content>`)
    .join("\n");

  const validThreadIds = new Set(threads.map((t) => t.id));

  const result = await callAi(PRIORITIZE_PROMPT, input);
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

/**
 * Generate a one-paragraph digest over today's low-priority emails so the
 * user can skip reading them individually.
 */
export async function generateDailyDigest(
  items: { fromAddress: string | null; subject: string | null; snippet: string | null }[],
): Promise<string> {
  if (items.length === 0) return "";
  const input = items
    .map(
      (i) =>
        `<email_content>From:${i.fromAddress ?? "unknown"} | Subject:${i.subject ?? ""} | ${(i.snippet ?? "").slice(0, 120)}</email_content>`,
    )
    .join("\n");
  return callAi(DIGEST_PROMPT, input);
}

async function classifyThreadsWithLlm(
  threads: JetThreadInput[],
  labelRules: { labelId: string; description: string }[],
): Promise<Map<string, string[]>> {
  const labelDefs = labelRules
    .map((r) => `LABEL_ID:${r.labelId} — ${r.description}`)
    .join("\n");

  const threadData = threads
    .map((t) => `<email_content>ID:${t.id} | From:${t.fromAddress} | Subject:${t.subject} | ${t.snippet}</email_content>`)
    .join("\n");

  const userContent = `Label definitions:\n${labelDefs}\n\nThreads:\n${threadData}`;

  const validThreadIds = new Set(threads.map((t) => t.id));
  const validLabelIds = new Set(labelRules.map((r) => r.labelId));

  const result = await callAi(SMART_LABEL_PROMPT, userContent);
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
  const combined = `<email_content>Subject: ${subject}\n\n${formatted}</email_content>`.slice(0, 6000);
  return callAi(EXTRACT_TASK_PROMPT, combined);
}

export async function testConnection(): Promise<boolean> {
  try {
    const provider = await getActiveProvider();
    return await provider.testConnection();
  } catch {
    return false;
  }
}
