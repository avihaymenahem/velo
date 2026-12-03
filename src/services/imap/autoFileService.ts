import { classifyThreadsBySmartLabels } from "@/services/ai/aiService";
import { isAiAvailable, isDecisionAvailable } from "@/services/ai/providerManager";
import { getSetting } from "@/services/db/settings";
import { getLabelsForAccount } from "@/services/db/labels";
import { addThreadLabels, getUnfiledInboxThreads } from "@/services/db/threads";
import { setAiCache } from "@/services/db/aiCache";

/** How many threads per sync tick are sent through the auto-file pass. */
const AUTO_FILE_BATCH_LIMIT = 20;
/** ai_cache type marking a thread as processed by the auto-file pass. */
const AUTO_FILE_CACHE_TYPE = "auto_file";

export interface AutoFileResult {
  /** Threads examined by this pass (already excludes processed ones). */
  processed: number;
  /** Threads that received at least one folder label. */
  filed: number;
}

/**
 * AI auto-filing for IMAP accounts: assign new INBOX threads to the user's
 * server-side folders (labels `folder-*`) using the same classification engine
 * as smart labels — local Jet decision model first, chat LLM as fallback.
 *
 * This is a VIEW-layer organization pass only. It NEVER moves mail on the
 * server (IMAP is single-copy; an AI misfiling would be irreversible) —
 * it only adds local thread labels, so the thread keeps its INBOX copy and
 * the user's own moves stay the only server-side authority. Labels added here
 * survive later delta syncs because storeThreadsAndMessages merges labels
 * additively.
 *
 * Gated by the `ai_auto_file` setting (default OFF). Non-blocking: all errors
 * are caught and logged, failures are retried on the next sync tick because
 * nothing is cached until classification succeeds.
 */
export async function autoFileNewThreads(accountId: string): Promise<AutoFileResult> {
  try {
    const enabled = await getSetting("ai_auto_file");
    if (enabled !== "true") return { processed: 0, filed: 0 };

    // No chat provider and no local decision model → nothing to classify with.
    if (!((await isAiAvailable()) || (await isDecisionAvailable()))) {
      return { processed: 0, filed: 0 };
    }

    const threads = await getUnfiledInboxThreads(accountId, AUTO_FILE_BATCH_LIMIT);
    if (threads.length === 0) return { processed: 0, filed: 0 };

    // Target labels: the account's real IMAP user folders. Folder names are
    // the descriptions the classifier sees. (No folder-* labels exist for
    // Gmail accounts, so this pass is effectively IMAP-only.)
    const labels = await getLabelsForAccount(accountId);
    const targets = labels.filter((l) => l.type === "user" && l.id.startsWith("folder-"));
    if (targets.length === 0) return { processed: 0, filed: 0 };
    const targetIds = new Set(targets.map((l) => l.id));

    const classification = await classifyThreadsBySmartLabels(
      threads.map((t) => ({
        id: t.id,
        subject: t.subject ?? "",
        snippet: t.snippet ?? "",
        fromAddress: t.fromAddress ?? "",
      })),
      targets.map((l) => ({ labelId: l.id, description: l.name })),
    );

    let filed = 0;
    for (const thread of threads) {
      // Only allow labels that are actual folder targets of this account.
      const labelIds = (classification.get(thread.id) ?? []).filter((id) => targetIds.has(id));
      if (labelIds.length > 0) {
        await addThreadLabels(accountId, thread.id, labelIds);
        filed++;
      }
      // Mark every thread in the batch as processed (including no-match ones)
      // so it is not re-classified on every sync tick. Classification succeeded
      // at this point; a crash between the loop iterations only re-processes a
      // thread that was already labeled (addThreadLabels is idempotent).
      await setAiCache(
        accountId,
        thread.id,
        AUTO_FILE_CACHE_TYPE,
        JSON.stringify({ labels: labelIds }),
      );
    }

    if (filed > 0) {
      console.log(`[autoFile] Filed ${filed}/${threads.length} inbox threads into folders`);
    }
    return { processed: threads.length, filed };
  } catch (err) {
    // Non-blocking — log and continue; retried next sync tick.
    console.error("AI auto-filing failed:", err);
    return { processed: 0, filed: 0 };
  }
}
