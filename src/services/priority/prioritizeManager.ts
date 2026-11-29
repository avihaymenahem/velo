import { isAiAvailable, isDecisionAvailable } from "@/services/ai/providerManager";
import { prioritizeThreads, generateDailyDigest } from "@/services/ai/aiService";
import { getSetting } from "@/services/db/settings";
import { getAiCache, setAiCache } from "@/services/db/aiCache";
import {
  getUnprioritizedInboxThreads,
  setThreadPrioritiesBatch,
  getTodayDigestThreads,
  isThreadPriority,
} from "@/services/db/threadPriorities";
import type { ThreadPriority } from "@/services/db/threadPriorities";
import { getCategoriesForThreads } from "@/services/db/threadCategories";
import { getVipSenders } from "@/services/db/notificationVips";
import { getAllContacts } from "@/services/db/contacts";
import { prioritizeByRules } from "./priorityRules";

/** How many of the user's most frequent contacts count as "frequent". */
const FREQUENT_CONTACT_COUNT = 20;

/**
 * Assign a processing priority (urgent/action/fyi/low) to INBOX threads that
 * don't have one yet. Rules run first with zero AI calls; only threads no
 * rule covers are sent to the AI batch. Manual overrides are never touched.
 */
export async function prioritizeNewThreads(accountId: string): Promise<void> {
  try {
    const autoPrioritize = await getSetting("ai_auto_prioritize");
    if (autoPrioritize === "false") return;

    const threads = await getUnprioritizedInboxThreads(accountId, 30);
    if (threads.length === 0) return;

    // Gather context for the rule fast path
    const [vipSenders, contacts, categories] = await Promise.all([
      getVipSenders(accountId).catch(() => new Set<string>()),
      getAllContacts(FREQUENT_CONTACT_COUNT).catch(() => []),
      getCategoriesForThreads(accountId, threads.map((t) => t.id)),
    ]);
    const frequentEmails = new Set(contacts.map((c) => c.email.toLowerCase().trim()));

    const ruleResults = new Map<string, { priority: ThreadPriority; reason?: string | null }>();
    const aiCandidates: { id: string; subject: string; snippet: string; fromAddress: string }[] = [];

    for (const thread of threads) {
      const from = (thread.fromAddress ?? "").toLowerCase().trim();
      const result = prioritizeByRules({
        category: categories.get(thread.id) ?? null,
        fromAddress: thread.fromAddress,
        isVipSender: from ? vipSenders.has(from) : false,
        isFrequentContact: from ? frequentEmails.has(from) : false,
      });
      if (result) {
        ruleResults.set(thread.id, { priority: result.priority, reason: result.reason });
      } else {
        aiCandidates.push({
          id: thread.id,
          subject: thread.subject ?? "",
          snippet: thread.snippet ?? "",
          fromAddress: thread.fromAddress ?? "",
        });
      }
    }

    if (ruleResults.size > 0) {
      await setThreadPrioritiesBatch(accountId, ruleResults);
    }

    // AI pass for threads the rules couldn't decide
    if (aiCandidates.length > 0 && ((await isAiAvailable()) || (await isDecisionAvailable()))) {
      const aiResults = await prioritizeThreads(aiCandidates);
      const converted = new Map<string, { priority: ThreadPriority; reason?: string | null }>();
      for (const [threadId, r] of aiResults) {
        if (isThreadPriority(r.priority)) {
          converted.set(threadId, { priority: r.priority, reason: r.reason });
        }
      }
      if (converted.size > 0) {
        await setThreadPrioritiesBatch(accountId, converted);
      }
    }
  } catch (err) {
    // Non-blocking — log and continue
    console.error("Auto-prioritization failed:", err);
  }
}

export interface DailyDigestResult {
  digest: string;
  count: number;
  date: string;
}

/**
 * One-paragraph AI digest over today's fyi/low INBOX threads, cached per day.
 * Returns null when there is nothing to digest today.
 */
export async function getDailyDigest(accountId: string): Promise<DailyDigestResult | null> {
  const dateStr = new Date().toISOString().slice(0, 10);
  const cacheThreadId = `digest-${dateStr}`;

  const items = await getTodayDigestThreads(accountId);
  if (items.length === 0) return null;

  const cached = await getAiCache(accountId, cacheThreadId, "daily_digest");
  if (cached) {
    return { digest: cached, count: items.length, date: dateStr };
  }

  const digest = await generateDailyDigest(items);
  if (!digest) return null;

  await setAiCache(accountId, cacheThreadId, "daily_digest", digest);
  return { digest, count: items.length, date: dateStr };
}

/** Regenerate today's digest, ignoring the cache. */
export async function regenerateDailyDigest(accountId: string): Promise<DailyDigestResult | null> {
  const dateStr = new Date().toISOString().slice(0, 10);
  const cacheThreadId = `digest-${dateStr}`;

  const items = await getTodayDigestThreads(accountId);
  if (items.length === 0) return null;

  const digest = await generateDailyDigest(items);
  if (!digest) return null;

  await setAiCache(accountId, cacheThreadId, "daily_digest", digest);
  return { digest, count: items.length, date: dateStr };
}
