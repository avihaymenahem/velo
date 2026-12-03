import { getUncategorizedInboxThreadIds, setThreadCategory } from "@/services/db/threadCategories";
import { getThreadLabelIds } from "@/services/db/threads";
import { getMessagesForThread } from "@/services/db/messages";
import { classify } from "@/services/classifier";

/**
 * Backfill uncategorized inbox threads with rule-based categorization.
 *
 * 1. Query inbox threads that have no entry in thread_categories
 * 2. For each, get labels and last message to run rule engine
 * 3. Insert the resulting category
 * 4. Return count of categorized threads
 */
export async function backfillUncategorizedThreads(
  accountId: string,
  batchSize = 50,
): Promise<number> {
  let totalCategorized = 0;
  let batch: Awaited<ReturnType<typeof getUncategorizedInboxThreadIds>>;

  do {
    batch = await getUncategorizedInboxThreadIds(accountId, batchSize);

    await Promise.all(batch.map(async (thread) => {
      const [labelIds, messages] = await Promise.all([
        getThreadLabelIds(accountId, thread.id),
        getMessagesForThread(accountId, thread.id),
      ]);
      const lastMessage = messages[messages.length - 1];

      const result = classify({
        threadId: thread.id,
        labelIds,
        fromAddress: lastMessage?.from_address ?? thread.fromAddress ?? null,
        listUnsubscribe: lastMessage?.list_unsubscribe ?? null,
      });

      await setThreadCategory(accountId, thread.id, result.category, false, {
        source: result.source,
        matchedRuleId: result.ruleId ?? null,
      });
      totalCategorized++;
    }));
  } while (batch.length === batchSize);

  return totalCategorized;
}
