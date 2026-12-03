import {
  getJetDecisionClient,
  isAiAvailable,
  isDecisionAvailable,
} from "@/services/ai/providerManager";
import { getSetting } from "@/services/db/settings";
import { callLlm } from "@/services/ai/llmGateway";
import { CATEGORIZE_PROMPT } from "@/services/ai/prompts";
import type { DecisionClient, DecisionQuestion } from "@/services/ai/types";
import {
  isThreadCategory,
  type ChatModel,
  type ClassifyInput,
  type ClassifyModels,
  type DecisionModel,
  type ThreadCategory,
} from "../types";

/**
 * Velo-specific adapter: turns the app's AI backends (the local jet-0.6b
 * decision client and the chat LLM behind `callLlm`) into the provider-agnostic
 * `DecisionModel` / `ChatModel` ports the classifier core consumes.
 *
 * Keeping this here means the classifier module itself has no dependency on
 * `providerManager`, prompts or the LLM gateway.
 */

const DEFAULT_JET_CATEGORY_CONFIDENCE = 0.5;
/** Jet state is built from a snippet capped at this length (matches aiService). */
const JET_STATE_SNIPPET_CHARS = 1200;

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

function parseThreshold(value: string | null, fallback: number): number {
  if (value === null || value.trim() === "") return fallback;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : fallback;
}

function formatJetState(input: ClassifyInput): string {
  const snippet = (input.snippet ?? "").slice(0, JET_STATE_SNIPPET_CHARS);
  return `From: ${input.fromAddress || "unknown"}\nSubject: ${input.subject || "(no subject)"}\n\n${snippet}`;
}

/** `DecisionModel` backed by the local jet-0.6b client. */
class VeloDecisionModel implements DecisionModel {
  constructor(private readonly client: DecisionClient) {}

  async decideCategory(
    input: ClassifyInput,
  ): Promise<{ category: ThreadCategory; confidence: number } | null> {
    const { answers } = await this.client.decide(formatJetState(input), {
      category: JET_CATEGORY_QUESTION,
    });
    const answer = answers.category;
    if (answer?.type === "choice" && isThreadCategory(answer.choice)) {
      return { category: answer.choice, confidence: answer.confidence };
    }
    return null;
  }
}

/** `ChatModel` backed by `callLlm` + the shared `CATEGORIZE_PROMPT`. */
class VeloChatModel implements ChatModel {
  async categorize(inputs: ClassifyInput[]): Promise<Map<string, ThreadCategory>> {
    // Metadata lines are always sent (even at L0); the full lines carry the
    // snippets and are dropped or redacted per the feature's data level.
    const metaLines = inputs.map(
      (t) => `<email_content>ID:${t.threadId} | From:${t.fromAddress ?? "unknown"} | Subject:${t.subject ?? ""}</email_content>`,
    );
    const fullLines = inputs.map(
      (t) => `<email_content>ID:${t.threadId} | From:${t.fromAddress ?? "unknown"} | Subject:${t.subject ?? ""} | ${t.snippet ?? ""}</email_content>`,
    );
    const validThreadIds = new Set(inputs.map((t) => t.threadId));

    const text = (
      await callLlm("auto_categorize", CATEGORIZE_PROMPT, {
        meta: metaLines.join("\n"),
        body: fullLines.join("\n"),
      })
    ).text;

    const categories = new Map<string, ThreadCategory>();
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const colonIdx = trimmed.indexOf(":");
      if (colonIdx === -1) continue;
      const threadId = trimmed.slice(0, colonIdx).trim();
      const category = trimmed.slice(colonIdx + 1).trim();
      // Validate: only accept known thread IDs and valid categories.
      if (threadId && validThreadIds.has(threadId) && isThreadCategory(category)) {
        categories.set(threadId, category);
      }
    }
    return categories;
  }
}

async function getCategoryThreshold(): Promise<number> {
  const jet = await getSetting("jet_category_confidence");
  const level = await getSetting("ai_classify_level");
  if (level === "conservative") return 0.7;
  if (level === "aggressive") return 0.35;
  return parseThreshold(jet, DEFAULT_JET_CATEGORY_CONFIDENCE);
}

/**
 * Build the Velo-backed classifier models. Returns an empty object when no AI
 * backend is configured, so callers can skip the work cheaply.
 */
export async function createVeloClassifyModels(): Promise<ClassifyModels> {
  const models: ClassifyModels = {};

  if (await isDecisionAvailable()) {
    const client = await getJetDecisionClient();
    if (client) {
      models.decision = new VeloDecisionModel(client);
      models.decisionThreshold = await getCategoryThreshold();
    }
  }

  if (await isAiAvailable()) {
    models.chat = new VeloChatModel();
  }

  return models;
}
