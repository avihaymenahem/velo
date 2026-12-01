/**
 * llmGateway — the single choke point every outbound AI request passes
 * through. Build → redact → level-gate → send → audit.
 *
 * Data levels (stored in settings, overridable per feature):
 * - L0 "metadata only": the email body is dropped; only the caller's
 *   `meta` block (subject, sender, dates, label definitions…) is sent.
 * - L1 "redacted body" (default): the body is passed through the local
 *   redaction engine first — sensitive values become ⟨PLACEHOLDER_n⟩.
 * - L2 "full body": body sent verbatim. Used for user-authored text
 *   (compose/transform) and for trusted senders when the user opts in.
 *
 * Every call — success or failure — is recorded in the local
 * `ai_audit_log` table so the user can verify what actually left the
 * machine. Original values are never written to the log; only counts.
 */

import { getActiveProvider, getActiveProviderName } from "./providerManager";
import { getSetting } from "@/services/db/settings";
import { addAuditEntry } from "@/services/db/aiAudit";
import { redactText, type RedactionOptions } from "./redactionEngine";
import { AiError } from "./errors";
import { t } from "@/i18n";
import type { AiProvider } from "./types";

/** Global timeout for a single AI call — keeps hung endpoints from blocking the chain. */
const AI_TIMEOUT_MS = 120_000;

export type DataLevel = "L0" | "L1" | "L2";

export type AiFeature =
  | "summary"
  | "smart_replies"
  | "reply"
  | "compose"
  | "transform"
  | "ask_inbox"
  | "task_extract"
  | "writing_style"
  | "auto_draft"
  | "auto_categorize"
  | "auto_prioritize"
  | "daily_digest"
  | "smart_label"
  | "calendar_parse";

/**
 * Default level per feature. Background automations (which run without user
 * interaction) are the strictest; user-composed text the user explicitly
 * asks the AI to process is the loosest.
 */
export const FEATURE_DEFAULT_LEVELS: Record<AiFeature, DataLevel> = {
  // No user interaction — metadata only by default.
  auto_categorize: "L0",
  auto_prioritize: "L0",
  daily_digest: "L0",
  // User-authored text, no email content.
  compose: "L2",
  transform: "L2",
  calendar_parse: "L2",
  // Carries email bodies — redacted by default.
  summary: "L1",
  smart_replies: "L1",
  reply: "L1",
  ask_inbox: "L1",
  task_extract: "L1",
  writing_style: "L1",
  auto_draft: "L1",
  smart_label: "L1",
};

export interface AiPayload {
  /**
   * Non-sensitive context, always sent in full: subject, sender, dates,
   * label definitions, the user's own instructions… Callers wrap it the
   * same way they wrap the body (e.g. <email_content> tags) so L0 requests
   * stay prompt-compatible.
   */
  meta?: string;
  /** Email body content — the part the data level applies to. */
  body: string;
}

export interface LlmResult {
  text: string;
  level: DataLevel;
  redactionCount: number;
}

export interface CallLlmOptions {
  /** Trusted senders relax L1 → L2, but never override a stricter level. */
  trustedSender?: boolean;
}

function isDataLevel(value: string | null): value is DataLevel {
  return value === "L0" || value === "L1" || value === "L2";
}

/**
 * Effective level for a feature: per-feature setting wins, then the global
 * `ai_data_level`, then the per-feature default above.
 */
export async function resolveDataLevel(feature: AiFeature): Promise<DataLevel> {
  const featureSetting = await getSetting(`ai_feature_level_${feature}`);
  if (isDataLevel(featureSetting)) return featureSetting;
  const global = await getSetting("ai_data_level");
  if (isDataLevel(global)) return global;
  return FEATURE_DEFAULT_LEVELS[feature];
}

async function loadRedactionOptions(): Promise<RedactionOptions> {
  const [apiKeys, otp, idCards, bankCards, phones, entropy, terms] = await Promise.all([
    getSetting("ai_redact_api_keys"),
    getSetting("ai_redact_otp"),
    getSetting("ai_redact_id_cards"),
    getSetting("ai_redact_bank_cards"),
    getSetting("ai_redact_phones"),
    getSetting("ai_redact_entropy"),
    getSetting("ai_redact_custom_terms"),
  ]);
  return {
    apiKeys: apiKeys !== "false",
    otp: otp !== "false",
    idCards: idCards !== "false",
    bankCards: bankCards !== "false",
    phones: phones !== "false",
    entropy: entropy !== "false",
    customTerms: (terms ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

/** Local models never leave the machine — recorded as such in the audit log. */
async function resolveIsLocal(name: AiProvider): Promise<boolean> {
  if (name === "ollama") return true;
  if (name === "custom") {
    const base = (await getSetting("custom_base_url")) ?? "";
    return /localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]/.test(base);
  }
  return false;
}

/**
 * Send a request to the active AI provider through the privacy gate.
 * Throws `AiError` exactly like the old callAi() did; the audit entry is
 * written even when the call fails, and an audit failure never breaks the
 * AI call itself.
 */
export async function callLlm(
  feature: AiFeature,
  systemPrompt: string,
  payload: AiPayload,
  opts?: CallLlmOptions,
): Promise<LlmResult> {
  let level = await resolveDataLevel(feature);
  if (opts?.trustedSender === true && level === "L1") level = "L2";

  let userContent: string;
  let redactionCount = 0;
  if (level === "L0") {
    // Metadata only — the body never leaves the machine.
    userContent = payload.meta ?? "";
  } else if (level === "L2") {
    userContent = payload.meta ? `${payload.meta}\n\n${payload.body}` : payload.body;
  } else {
    const redaction = redactText(payload.body, await loadRedactionOptions());
    redactionCount = redaction.count;
    userContent = payload.meta ? `${payload.meta}\n\n${redaction.text}` : redaction.text;
  }

  const providerName = await getActiveProviderName();
  const isLocal = await resolveIsLocal(providerName);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
  let text = "";
  let success = true;
  let errorMessage: string | null = null;
  try {
    const provider = await getActiveProvider();
    // Race: guarantees rejection even if a provider ignores the signal.
    text = await Promise.race([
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
    success = false;
    if (err instanceof AiError) {
      errorMessage = err.message;
      throw err;
    }
    const message = err instanceof Error ? err.message : String(err);
    errorMessage = message;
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
    // Audit every outbound call. Fire-and-forget: an audit failure must
    // never block or break the AI call.
    void addAuditEntry({
      feature,
      dataLevel: level,
      redactionCount,
      destination: providerName,
      isLocal,
      charsSent: userContent.length,
      success,
      error: errorMessage,
    }).catch(() => {});
  }

  return { text, level, redactionCount };
}
