import { useState, useEffect, useCallback } from "react";
import { FolderSync } from "lucide-react";
import {
  getUnsyncedFolderLabels,
  syncAllUnsyncedFolders,
} from "@/services/imap/lazySync";
import { useThreadStore } from "@/stores/threadStore";
import { useT } from "@/i18n";

/**
 * Shown while a search is active and the current IMAP account still has
 * unsynced (lazy) folders: full-text search only covers synced folders, so
 * results may be incomplete. Offers a one-click "sync everything" action.
 * Count refreshes on velo-sync-done, so it clears as folders land.
 */
export function UnsyncedFoldersBanner({
  accountId,
}: {
  accountId: string | null;
}) {
  const t = useT();
  const searchQuery = useThreadStore((s) => s.searchQuery);
  const [unsyncedCount, setUnsyncedCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);

  const refreshCount = useCallback(async () => {
    if (!accountId) return;
    const labels = await getUnsyncedFolderLabels(accountId);
    setUnsyncedCount(labels.length);
  }, [accountId]);

  useEffect(() => {
    void refreshCount();
    const onSyncDone = () => void refreshCount();
    window.addEventListener("velo-sync-done", onSyncDone);
    return () => window.removeEventListener("velo-sync-done", onSyncDone);
  }, [refreshCount]);

  if (!accountId || searchQuery.trim().length < 2 || unsyncedCount === 0) {
    return null;
  }

  const handleSyncAll = async () => {
    setIsSyncing(true);
    try {
      await syncAllUnsyncedFolders(accountId);
    } finally {
      setIsSyncing(false);
      void refreshCount();
    }
  };

  return (
    <div className="flex items-center gap-2 px-4 py-2 border-b border-border-secondary bg-warning/10 text-xs text-text-secondary">
      <FolderSync size={14} className="text-warning shrink-0" />
      <span className="flex-1 min-w-0">
        {t("Search only covers synced folders — {{count}} not synced yet", {
          count: unsyncedCount,
        })}
      </span>
      <button
        onClick={handleSyncAll}
        disabled={isSyncing}
        className="px-2 py-1 rounded-md bg-warning/15 text-text-primary hover:bg-warning/25 disabled:opacity-60 transition-colors shrink-0"
      >
        {isSyncing ? t("Syncing...") : t("Sync all folders")}
      </button>
    </div>
  );
}
