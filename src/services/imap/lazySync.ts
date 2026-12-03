import { getLabelById, getLabelsForAccount, type DbLabel } from "../db/labels";
import { getAccount } from "../db/accounts";
import { getFolderSyncState, getAllFolderSyncStates } from "../db/folderSyncState";
import { syncImapFolderNow } from "./imapSync";

/**
 * Ensure the IMAP folder backing a label is synced (lazy sync trigger).
 *
 * Called when the user opens a folder in the sidebar, so a lazy (never-synced)
 * folder starts syncing in the background. Non-blocking and deduped by
 * syncImapFolderNow's in-flight map; a folder that already has a sync state
 * (or is not IMAP) is a no-op. NOT gated by the imap_lazy_sync setting —
 * this is the safety net that makes a folder sync whenever it is opened,
 * regardless of how it became unsynced.
 */
export async function ensureFolderSynced(
  accountId: string,
  labelId: string,
): Promise<void> {
  try {
    if (!labelId.startsWith("folder-")) return;

    const [account, label] = await Promise.all([
      getAccount(accountId),
      getLabelById(accountId, labelId),
    ]);
    const folderPath = label?.imap_folder_path ?? null;
    if (!account || account.provider !== "imap" || !folderPath) return;

    // Already synced (or syncing) → nothing to do; delta sync keeps it fresh.
    const syncState = await getFolderSyncState(accountId, folderPath);
    if (syncState) return;

    console.log(`[lazySync] Syncing folder on demand: ${folderPath}`);
    // Fire-and-forget: the UI shows what's already local; velo-sync-done
    // (dispatched by syncImapFolderNow) refreshes lists once it lands.
    void syncImapFolderNow(accountId, folderPath).catch((err) => {
      console.error(`[lazySync] On-demand sync failed for ${folderPath}:`, err);
    });
  } catch (err) {
    console.error(`[lazySync] ensureFolderSynced failed for ${labelId}:`, err);
  }
}

/**
 * UI "Sync this folder" action: sync just the folder behind a label id.
 * Returns true when the id mapped to an IMAP folder and the sync ran (or is
 * in flight). Returns false when it is not an IMAP folder label (system nav
 * items like "inbox", Gmail labels) — callers fall back to a full account
 * sync.
 */
export async function syncFolderOnDemand(
  accountId: string,
  labelId: string,
): Promise<boolean> {
  if (!labelId.startsWith("folder-")) return false;
  try {
    const label = await getLabelById(accountId, labelId);
    const folderPath = label?.imap_folder_path ?? null;
    if (!folderPath) return false;
    await syncImapFolderNow(accountId, folderPath);
    return true;
  } catch (err) {
    console.error(`[lazySync] On-demand folder sync failed for ${labelId}:`, err);
    return false;
  }
}

/**
 * Folder labels of an IMAP account that have never been synced (no
 * folder_sync_state row). Non-IMAP accounts always return []. Used by the
 * search UI to hint that results only cover synced folders.
 */
export async function getUnsyncedFolderLabels(
  accountId: string,
): Promise<DbLabel[]> {
  try {
    const account = await getAccount(accountId);
    if (!account || account.provider !== "imap") return [];

    const [labels, states] = await Promise.all([
      getLabelsForAccount(accountId),
      getAllFolderSyncStates(accountId),
    ]);
    const syncedPaths = new Set(states.map((s) => s.folder_path));
    return labels.filter(
      (l) => l.imap_folder_path && !syncedPaths.has(l.imap_folder_path),
    );
  } catch (err) {
    console.error(`[lazySync] Failed to list unsynced folders:`, err);
    return [];
  }
}

/**
 * Sync every unsynced folder of an IMAP account, sequentially (servers like
 * NetEase cap concurrent connections). Used by the "search covers synced
 * folders only" hint to let the user pull everything in. syncImapFolderNow
 * dispatches velo-sync-done per folder, refreshing lists as results land.
 * Returns the number of folders synced.
 */
export async function syncAllUnsyncedFolders(
  accountId: string,
): Promise<number> {
  const unsynced = await getUnsyncedFolderLabels(accountId);
  let synced = 0;
  for (const label of unsynced) {
    const folderPath = label.imap_folder_path;
    if (!folderPath) continue;
    try {
      await syncImapFolderNow(accountId, folderPath);
      synced++;
    } catch (err) {
      console.error(`[lazySync] Failed to sync folder ${folderPath}:`, err);
    }
  }
  return synced;
}
