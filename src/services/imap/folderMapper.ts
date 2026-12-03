import type { ImapFolder } from "./tauriCommands";
import { getDb } from "../db/connection";
import { upsertLabel } from "../db/labels";

/**
 * Mapping from IMAP special-use flags to Gmail-style label IDs.
 */
const SPECIAL_USE_MAP: Record<string, { labelId: string; labelName: string; type: string }> = {
  "\\Inbox": { labelId: "INBOX", labelName: "Inbox", type: "system" },
  "\\Sent": { labelId: "SENT", labelName: "Sent", type: "system" },
  "\\Drafts": { labelId: "DRAFT", labelName: "Drafts", type: "system" },
  "\\Trash": { labelId: "TRASH", labelName: "Trash", type: "system" },
  "\\Junk": { labelId: "SPAM", labelName: "Spam", type: "system" },
  "\\Archive": { labelId: "archive", labelName: "Archive", type: "system" },
  "\\Flagged": { labelId: "STARRED", labelName: "Starred", type: "system" },
  "\\All": { labelId: "all-mail", labelName: "All Mail", type: "system" },
  "\\Important": { labelId: "IMPORTANT", labelName: "Important", type: "system" },
};

/**
 * Well-known folder names (case-insensitive) for servers that don't
 * report special-use attributes. Covers English, French and Chinese
 * (simplified + traditional) — e.g. NetEase/QQ report Chinese folder
 * names (已发送/草稿箱/已删除/垃圾邮件) without RFC 6154 attributes.
 */
const FOLDER_NAME_MAP: Record<string, string> = {
  inbox: "\\Inbox",
  sent: "\\Sent",
  "sent items": "\\Sent",
  "sent mail": "\\Sent",
  "sent messages": "\\Sent",
  drafts: "\\Drafts",
  draft: "\\Drafts",
  draftbox: "\\Drafts",
  brouillons: "\\Drafts",
  trash: "\\Trash",
  deleted: "\\Trash",
  "deleted items": "\\Trash",
  "deleted messages": "\\Trash",
  "deleted mail": "\\Trash",
  bin: "\\Trash",
  corbeille: "\\Trash",
  unsolbox: "\\Trash",
  junk: "\\Junk",
  "junk e-mail": "\\Junk",
  spam: "\\Junk",
  archive: "\\Archive",
  archives: "\\Archive",
  flagged: "\\Flagged",
  starred: "\\Flagged",
  "all mail": "\\All",
  "[gmail]/all mail": "\\All",
  "[gmail]/sent mail": "\\Sent",
  "[gmail]/drafts": "\\Drafts",
  "[gmail]/spam": "\\Junk",
  "[gmail]/trash": "\\Trash",
  "[gmail]/starred": "\\Flagged",
  "[gmail]/important": "\\Important",
  // Chinese folder names (simplified + traditional)
  收件箱: "\\Inbox",
  收件匣: "\\Inbox",
  已发送: "\\Sent",
  已发送邮件: "\\Sent",
  已发邮件: "\\Sent",
  已發送: "\\Sent",
  已發送郵件: "\\Sent",
  已發郵件: "\\Sent",
  草稿箱: "\\Drafts",
  草稿: "\\Drafts",
  草稿邮件: "\\Drafts",
  草稿匣: "\\Drafts",
  已删除: "\\Trash",
  已删除邮件: "\\Trash",
  废纸篓: "\\Trash",
  已刪除: "\\Trash",
  已刪除郵件: "\\Trash",
  廢紙簍: "\\Trash",
  垃圾邮件: "\\Junk",
  垃圾郵件: "\\Junk",
  归档: "\\Archive",
  已归档: "\\Archive",
  存档: "\\Archive",
  歸檔: "\\Archive",
  已歸檔: "\\Archive",
  已加星标: "\\Flagged",
  星标邮件: "\\Flagged",
  已加星標: "\\Flagged",
  星標郵件: "\\Flagged",
};

export interface FolderLabelMapping {
  labelId: string;
  labelName: string;
  type: string;
}

/**
 * Map an IMAP folder to a Gmail-style label.
 * Uses special-use attributes first, then falls back to folder name matching,
 * and finally uses a user-folder prefix for unrecognized folders.
 */
export function mapFolderToLabel(folder: ImapFolder): FolderLabelMapping {
  // Check special-use attribute first
  if (folder.special_use) {
    const mapping = SPECIAL_USE_MAP[folder.special_use];
    if (mapping) {
      return mapping;
    }
  }

  // Fall back to name-based detection
  const lowerPath = folder.path.toLowerCase();
  const lowerName = folder.name.toLowerCase();

  const specialUse = FOLDER_NAME_MAP[lowerPath] ?? FOLDER_NAME_MAP[lowerName];
  if (specialUse) {
    const mapping = SPECIAL_USE_MAP[specialUse];
    if (mapping) {
      return mapping;
    }
  }

  // User-defined folder
  return {
    labelId: `folder-${folder.path}`,
    labelName: folder.name,
    type: "user",
  };
}

/**
 * Whether a raw IMAP folder path is a subfolder of INBOX (e.g. "INBOX/Work"
 * or "INBOX/Projects/2024"). Such folders inherit the INBOX label so their
 * mail also shows up in the inbox view.
 */
export function isInboxSubfolder(path: string): boolean {
  return /^inbox[\/\\]/i.test(path);
}

// ---------------------------------------------------------------------------
// Sync priority
// ---------------------------------------------------------------------------

/**
 * The highest priority tier that still counts as a "live mail" folder.
 * Folders at or below this tier are always synced eagerly; slower
 * archive-like folders can be synced lazily/on demand.
 */
export const EAGER_SYNC_PRIORITY_MAX = 1;

/**
 * Resolve a folder's effective special-use key: the RFC 6154 attribute when
 * the server reports one we know, otherwise well-known folder-name matching
 * (same resolution rules as mapFolderToLabel).
 */
function resolveSpecialUse(folder: ImapFolder): string | null {
  if (folder.special_use && SPECIAL_USE_MAP[folder.special_use]) {
    return folder.special_use;
  }
  const lowerPath = folder.path.toLowerCase();
  const lowerName = folder.name.toLowerCase();
  return FOLDER_NAME_MAP[lowerPath] ?? FOLDER_NAME_MAP[lowerName] ?? null;
}

/**
 * Sync priority tier for a folder. Lower = sync earlier. Directs the order
 * initial/delta sync walk folders in, so INBOX mail lands in the local DB
 * before large archive folders:
 *
 *  0 — INBOX and its subfolders (live incoming mail; subfolders inherit the
 *      INBOX label so they surface in the inbox view too)
 *  1 — Sent / Drafts / Junk (live conversation + review mail)
 *  2 — user folders (can still receive server-side-filtered mail)
 *  3 — Trash / Archive (only change on user action or auto-expiry)
 *  4 — virtual special-use folders (\Flagged, \All, \Important) that only
 *      mirror mail already stored from other folders
 */
export function getFolderSyncPriority(folder: ImapFolder): number {
  const specialUse = resolveSpecialUse(folder);
  if (specialUse === "\\Inbox" || isInboxSubfolder(folder.raw_path)) return 0;
  if (specialUse === "\\Sent" || specialUse === "\\Drafts" || specialUse === "\\Junk") {
    return 1;
  }
  if (specialUse === "\\Trash" || specialUse === "\\Archive") return 3;
  if (specialUse) return 4;
  return 2;
}

/** Whether this folder is a "live mail" folder that must always sync eagerly. */
export function isEagerSyncFolder(folder: ImapFolder): boolean {
  return getFolderSyncPriority(folder) <= EAGER_SYNC_PRIORITY_MAX;
}

/** Sort folders from highest to lowest sync priority (stable sort). */
export function sortFoldersBySyncPriority<T extends ImapFolder>(folders: T[]): T[] {
  return [...folders].sort(
    (a, b) => getFolderSyncPriority(a) - getFolderSyncPriority(b),
  );
}

/**
 * Get the label IDs that a message in a given folder should have.
 * For example, a message in INBOX that is flagged (starred) would get
 * ["INBOX", "STARRED"]. Messages in a subfolder of INBOX additionally get
 * the INBOX label ("folder-INBOX/Work" -> "INBOX" + "folder-INBOX/Work").
 */
export function getLabelsForMessage(
  folderMapping: FolderLabelMapping,
  isRead: boolean,
  isStarred: boolean,
  isDraft: boolean,
): string[] {
  const labels: string[] = [folderMapping.labelId];

  // INBOX subfolders inherit the INBOX label.
  if (
    folderMapping.labelId.startsWith("folder-") &&
    isInboxSubfolder(folderMapping.labelId.slice("folder-".length))
  ) {
    labels.push("INBOX");
  }

  if (!isRead) {
    labels.push("UNREAD");
  }

  if (isStarred) {
    labels.push("STARRED");
  }

  if (isDraft) {
    labels.push("DRAFT");
  }

  return labels;
}

/**
 * Migrate legacy `folder-*` user labels that were created for a folder which
 * now maps to a system label — e.g. when folder-name mapping learns a new
 * language such as Chinese. Moves the affected thread_labels rows to the
 * system label, then deletes the legacy label. Safe to run repeatedly.
 */
async function reconcileLegacyFolderLabels(
  accountId: string,
  folder: ImapFolder,
  mapping: FolderLabelMapping,
): Promise<void> {
  // Only a system label can replace a legacy folder-* label
  if (mapping.type !== "system") return;

  const db = await getDb();
  const legacy = await db.select<{ id: string }[]>(
    "SELECT id FROM labels WHERE account_id = $1 AND id LIKE 'folder-%' AND imap_folder_path = $2",
    [accountId, folder.raw_path],
  );

  for (const { id } of legacy) {
    // Move threads over to the system label (idempotent via INSERT OR IGNORE)
    await db.execute(
      `INSERT OR IGNORE INTO thread_labels (account_id, thread_id, label_id)
       SELECT $1, thread_id, $2 FROM thread_labels
       WHERE account_id = $1 AND label_id = $3`,
      [accountId, mapping.labelId, id],
    );
    await db.execute(
      "DELETE FROM thread_labels WHERE account_id = $1 AND label_id = $2",
      [accountId, id],
    );
    await db.execute("DELETE FROM labels WHERE account_id = $1 AND id = $2", [
      accountId,
      id,
    ]);
  }
}

/**
 * Sync IMAP folders to the labels table in the DB.
 * Creates/updates label entries for each folder.
 */
export async function syncFoldersToLabels(
  accountId: string,
  folders: ImapFolder[],
  onFolder?: (current: number, total: number) => void,
): Promise<void> {
  const total = folders.length;
  let done = 0;
  for (const folder of folders) {
    const mapping = mapFolderToLabel(folder);
    await upsertLabel({
      id: mapping.labelId,
      accountId,
      name: mapping.labelName,
      type: mapping.type,
      imapFolderPath: folder.raw_path,
      imapSpecialUse: folder.special_use,
    });
    await reconcileLegacyFolderLabels(accountId, folder, mapping);
    onFolder?.(++done, total);
  }

  // Also ensure the UNREAD pseudo-label exists
  await upsertLabel({
    id: "UNREAD",
    accountId,
    name: "Unread",
    type: "system",
  });
}

/**
 * Determine which folders should be synced during initial sync.
 * Excludes special folders like [Gmail] parent folder.
 */
export function getSyncableFolders(folders: ImapFolder[]): ImapFolder[] {
  return folders.filter((f) => {
    const lowerPath = f.path.toLowerCase();
    // Skip the Gmail parent container folder
    if (lowerPath === "[gmail]" || lowerPath === "[google mail]") return false;
    // Skip Nostromo-style virtual folders
    if (lowerPath.startsWith("[nostromo]")) return false;
    return true;
  });
}
