import { getDb } from "../db/connection";
import { getMessagesForThread } from "../db/messages";
import {
  addThreadLabels,
  setThreadLabelPresence,
  recomputeThreadAggregates,
} from "../db/threads";
import { getSetting, setSetting } from "../db/settings";
import { isInboxSubfolder } from "./folderMapper";

const REPAIR_FLAG_PREFIX = "imap_thread_repair_v1";

/**
 * One-time repair for IMAP accounts that were synced by older versions whose
 * incremental sync overwrote thread labels with only the labels of the current
 * batch (dropping INBOX, sibling-folder labels, etc.) and whose mark-read
 * never cleared the UNREAD thread label.
 *
 * Rebuilds each thread's folder labels and read/starred presence from the
 * messages actually stored for it, and recomputes its aggregates. Guarded by a
 * per-account setting so it runs at most once.
 */
export async function repairImapThreadsIfNeeded(accountId: string): Promise<void> {
  const flagKey = `${REPAIR_FLAG_PREFIX}_${accountId}`;
  const existing = await getSetting(flagKey);
  if (existing === "done") return;

  const db = await getDb();

  const labelRows = await db.select<{ id: string; imap_folder_path: string }[]>(
    "SELECT id, imap_folder_path FROM labels WHERE account_id = $1 AND imap_folder_path IS NOT NULL",
    [accountId],
  );
  const folderLabelMap = new Map<string, string>();
  for (const row of labelRows) {
    folderLabelMap.set(row.imap_folder_path, row.id);
  }

  const threadRows = await db.select<{ id: string; is_read: number; is_starred: number }[]>(
    "SELECT id, is_read, is_starred FROM threads WHERE account_id = $1",
    [accountId],
  );

  for (const thread of threadRows) {
    const messages = await getMessagesForThread(accountId, thread.id);

    if (messages.length > 0) {
      const labels = new Set<string>();

      for (const m of messages) {
        if (m.imap_folder) {
          labels.add(folderLabelMap.get(m.imap_folder) ?? `folder-${m.imap_folder}`);
          if (isInboxSubfolder(m.imap_folder)) labels.add("INBOX");
        }
      }

      await addThreadLabels(accountId, thread.id, [...labels]);
      // Trust the thread-level flags: per-message flags may be stale because
      // older mark-read/star only updated the thread row.
      await setThreadLabelPresence(accountId, thread.id, "UNREAD", thread.is_read !== 1);
      await setThreadLabelPresence(accountId, thread.id, "STARRED", thread.is_starred === 1);
    }

    await recomputeThreadAggregates(accountId, thread.id);
  }

  await setSetting(flagKey, "done");
}
