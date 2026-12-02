import { isAiAvailable, isDecisionAvailable } from "./providerManager";
import { categorizeThreads } from "./aiService";
import { getSetting } from "@/services/db/settings";
import {
  getRecentRuleCategorizedThreadIds,
  markThreadsAiProcessed,
  setThreadCategoriesBatch,
} from "@/services/db/threadCategories";

export async function categorizeNewThreads(accountId: string): Promise<void> {
  try {
    // Check if AI (chat or local decision model) and auto-categorize are enabled
    const available = (await isAiAvailable()) || (await isDecisionAvailable());
    if (!available) return;

    const autoCat = await getSetting("ai_auto_categorize");
    if (autoCat === "false") return;

    // Get recently rule-categorized inbox threads not yet refined by AI (drains)
    const threads = await getRecentRuleCategorizedThreadIds(accountId, 20);
    if (threads.length === 0) return;

    // Categorize via AI (refines rule-based results)
    const categories = await categorizeThreads(
      threads.map((t) => ({
        id: t.id,
        subject: t.subject ?? "",
        snippet: t.snippet ?? "",
        fromAddress: t.fromAddress ?? "",
      })),
    );

    if (categories.size > 0) {
      // Store results (setThreadCategoriesBatch respects manual overrides)
      await setThreadCategoriesBatch(accountId, categories, "llm");
    }

    // Mark the whole batch as AI-processed (even threads the LLM skipped keep
    // their rule-based category) so these threads are not re-sent on every
    // sync tick. Network/LLM failures throw before this and get retried.
    await markThreadsAiProcessed(accountId, threads.map((t) => t.id));
  } catch (err) {
    // Non-blocking — log and continue
    console.error("Auto-categorization failed:", err);
  }
}
