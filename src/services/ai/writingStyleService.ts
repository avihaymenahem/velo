import { getAiCache, setAiCache, deleteAiCache } from "@/services/db/aiCache";
import {
  getWritingStyleProfile,
  upsertWritingStyleProfile,
  deleteWritingStyleProfile,
} from "@/services/db/writingStyleProfiles";
import { getRecentSentMessages, type DbMessage } from "@/services/db/messages";
import { getAccount } from "@/services/db/accounts";
import { getSetting } from "@/services/db/settings";
import { WRITING_STYLE_ANALYSIS_PROMPT, AUTO_DRAFT_REPLY_PROMPT } from "./prompts";
import { callLlm } from "./llmGateway";
import { getActiveProvider } from "./providerManager";

// All AI requests go through callLlm — the privacy choke point that applies
// the local redaction engine and per-feature data levels before sending.

/**
 * Analyze writing style from sent email samples.
 */
export async function analyzeWritingStyle(samples: DbMessage[]): Promise<string> {
  const formatted = samples
    .map((msg) => {
      const body = (msg.body_text ?? msg.snippet ?? "").trim().slice(0, 1000);
      return `--- Sample ---\n${body}`;
    })
    .join("\n\n");

  const result = await callLlm("writing_style", WRITING_STYLE_ANALYSIS_PROMPT, {
    body: formatted.slice(0, 8000),
  });
  return result.text;
}

/**
 * Get existing style profile or create one by analyzing recent sent emails.
 */
export async function getOrCreateStyleProfile(accountId: string): Promise<string | null> {
  const styleEnabled = await getSetting("ai_writing_style_enabled");
  if (styleEnabled === "false") return null;

  // Check for cached profile
  const existing = await getWritingStyleProfile(accountId);
  if (existing) return existing.profile_text;

  // Get account email for matching sent messages
  const account = await getAccount(accountId);
  if (!account) return null;

  // Fetch recent sent messages
  const sentMessages = await getRecentSentMessages(accountId, account.email, 15);
  if (sentMessages.length < 3) return null; // Not enough samples

  // Analyze and cache
  const profileText = await analyzeWritingStyle(sentMessages);
  await upsertWritingStyleProfile(accountId, profileText, sentMessages.length);
  return profileText;
}

/**
 * Force re-analysis of writing style from latest sent emails.
 */
export async function refreshWritingStyle(accountId: string): Promise<string | null> {
  await deleteWritingStyleProfile(accountId);
  return getOrCreateStyleProfile(accountId);
}

function formatThreadForDraft(messages: DbMessage[]): string {
  return messages
    .map((msg) => {
      const from = msg.from_name
        ? `${msg.from_name} <${msg.from_address}>`
        : (msg.from_address ?? "Unknown");
      const date = new Date(msg.date).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
      const body = (msg.body_text ?? msg.snippet ?? "").trim();
      return `From: ${from}\nDate: ${date}\n\n${body}`;
    })
    .join("\n---\n");
}

export type AutoDraftMode = "reply" | "replyAll";

/**
 * Generate an auto-draft reply for a thread.
 * Returns cached version if available.
 */
export async function generateAutoDraft(
  threadId: string,
  accountId: string,
  messages: DbMessage[],
  mode: AutoDraftMode,
): Promise<string> {
  const cacheType = `auto_draft_${mode}`;

  // Check cache
  const cached = await getAiCache(accountId, threadId, cacheType);
  if (cached) return cached;

  // Get writing style profile (lazy creation)
  const styleProfile = await getOrCreateStyleProfile(accountId);

  // Build the prompt
  const subject = messages[0]?.subject ?? "No subject";
  const threadContent = formatThreadForDraft(messages);
  const styleSection = styleProfile ? `User's writing style:\n${styleProfile}` : undefined;

  const draft = (
    await callLlm("auto_draft", AUTO_DRAFT_REPLY_PROMPT, {
      // The style profile is derived from the user's own writing — safe as
      // always-sent context; the thread body is what the level applies to.
      meta: styleSection,
      body: `<email_content>Subject: ${subject}\n\n${threadContent}</email_content>`.slice(0, 6000),
    })
  ).text;

  // Cache the result
  await setAiCache(accountId, threadId, cacheType, draft);
  return draft;
}

/**
 * Regenerate auto-draft (clear cache and generate fresh).
 */
export async function regenerateAutoDraft(
  threadId: string,
  accountId: string,
  messages: DbMessage[],
  mode: AutoDraftMode,
): Promise<string> {
  const cacheType = `auto_draft_${mode}`;
  await deleteAiCache(accountId, threadId, cacheType);
  return generateAutoDraft(threadId, accountId, messages, mode);
}

/**
 * Check if auto-draft is available (AI configured + setting enabled).
 */
export async function isAutoDraftEnabled(): Promise<boolean> {
  const enabled = await getSetting("ai_auto_draft_enabled");
  if (enabled === "false") return false;

  try {
    const provider = await getActiveProvider();
    return await provider.testConnection();
  } catch {
    return false;
  }
}
