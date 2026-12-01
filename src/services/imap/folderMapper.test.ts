import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  mapFolderToLabel,
  getLabelsForMessage,
  getSyncableFolders,
  syncFoldersToLabels,
  isInboxSubfolder,
  getFolderSyncPriority,
  isEagerSyncFolder,
  sortFoldersBySyncPriority,
  EAGER_SYNC_PRIORITY_MAX,
} from "./folderMapper";
import { createMockImapFolder } from "@/test/mocks";
import type { ImapFolder } from "./tauriCommands";
import { upsertLabel } from "../db/labels";
import { getDb } from "../db/connection";

vi.mock("../db/labels", () => ({
  upsertLabel: vi.fn(),
}));

const { mockSelect, mockExecute } = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockExecute: vi.fn(),
}));

vi.mock("../db/connection", () => ({
  getDb: vi.fn(async () => ({ select: mockSelect, execute: mockExecute })),
}));

describe("mapFolderToLabel", () => {
  it("maps special_use \\Inbox to INBOX label", () => {
    const folder = createMockImapFolder({ special_use: "\\Inbox" });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "INBOX", labelName: "Inbox", type: "system" });
  });

  it("maps special_use \\Sent to SENT label", () => {
    const folder = createMockImapFolder({ path: "Sent", name: "Sent", special_use: "\\Sent" });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "SENT", labelName: "Sent", type: "system" });
  });

  it("maps special_use \\Drafts to DRAFT label", () => {
    const folder = createMockImapFolder({ path: "Drafts", name: "Drafts", special_use: "\\Drafts" });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "DRAFT", labelName: "Drafts", type: "system" });
  });

  it("maps special_use \\Trash to TRASH label", () => {
    const folder = createMockImapFolder({ path: "Trash", name: "Trash", special_use: "\\Trash" });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "TRASH", labelName: "Trash", type: "system" });
  });

  it("maps special_use \\Junk to SPAM label", () => {
    const folder = createMockImapFolder({ path: "Junk", name: "Junk", special_use: "\\Junk" });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "SPAM", labelName: "Spam", type: "system" });
  });

  it("maps special_use \\Archive to archive label", () => {
    const folder = createMockImapFolder({ path: "Archive", name: "Archive", special_use: "\\Archive" });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "archive", labelName: "Archive", type: "system" });
  });

  it("falls back to folder name when no special_use", () => {
    const folder = createMockImapFolder({ path: "INBOX", name: "INBOX", special_use: null });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "INBOX", labelName: "Inbox", type: "system" });
  });

  it("falls back to name-based detection for Sent Items", () => {
    const folder = createMockImapFolder({ path: "Sent Items", name: "Sent Items", special_use: null });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "SENT", labelName: "Sent", type: "system" });
  });

  it("falls back to name-based detection for Deleted Items", () => {
    const folder = createMockImapFolder({ path: "Deleted Items", name: "Deleted Items", special_use: null });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "TRASH", labelName: "Trash", type: "system" });
  });

  it("maps [Gmail]/Sent Mail correctly", () => {
    const folder = createMockImapFolder({ path: "[Gmail]/Sent Mail", name: "Sent Mail", special_use: null });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "SENT", labelName: "Sent", type: "system" });
  });

  it("creates user folder label for unrecognized folders", () => {
    const folder = createMockImapFolder({ path: "My Folder", name: "My Folder", special_use: null });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({
      labelId: "folder-My Folder",
      labelName: "My Folder",
      type: "user",
    });
  });

  it("creates user folder label for nested folders", () => {
    const folder = createMockImapFolder({ path: "Work/Projects", name: "Projects", special_use: null });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({
      labelId: "folder-Work/Projects",
      labelName: "Projects",
      type: "user",
    });
  });

  it("maps Chinese folder name 已发送邮件 to SENT label", () => {
    const folder = createMockImapFolder({ path: "已发送邮件", name: "已发送邮件", special_use: null });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "SENT", labelName: "Sent", type: "system" });
  });

  it("maps Chinese folder name 草稿箱 to DRAFT label", () => {
    const folder = createMockImapFolder({ path: "草稿箱", name: "草稿箱", special_use: null });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "DRAFT", labelName: "Drafts", type: "system" });
  });

  it("maps Chinese folder name 已删除邮件 to TRASH label", () => {
    const folder = createMockImapFolder({ path: "已删除邮件", name: "已删除邮件", special_use: null });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "TRASH", labelName: "Trash", type: "system" });
  });

  it("maps Chinese folder name 垃圾邮件 to SPAM label", () => {
    const folder = createMockImapFolder({ path: "垃圾邮件", name: "垃圾邮件", special_use: null });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "SPAM", labelName: "Spam", type: "system" });
  });

  it("maps Chinese folder name 归档 to archive label", () => {
    const folder = createMockImapFolder({ path: "归档", name: "归档", special_use: null });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "archive", labelName: "Archive", type: "system" });
  });

  it("maps Chinese folder name 收件箱 to INBOX label", () => {
    const folder = createMockImapFolder({ path: "收件箱", name: "收件箱", special_use: null });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "INBOX", labelName: "Inbox", type: "system" });
  });

  it("maps nested Chinese folder by its last segment", () => {
    const folder = createMockImapFolder({ path: "个人/已发送", name: "已发送", special_use: null });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "SENT", labelName: "Sent", type: "system" });
  });

  it("maps traditional Chinese folder names", () => {
    const sent = mapFolderToLabel(createMockImapFolder({ path: "已發送郵件", name: "已發送郵件", special_use: null }));
    expect(sent.labelId).toBe("SENT");
    const spam = mapFolderToLabel(createMockImapFolder({ path: "垃圾郵件", name: "垃圾郵件", special_use: null }));
    expect(spam.labelId).toBe("SPAM");
    const trash = mapFolderToLabel(createMockImapFolder({ path: "已刪除郵件", name: "已刪除郵件", special_use: null }));
    expect(trash.labelId).toBe("TRASH");
  });

  it("keeps non-system Chinese folders (广告邮件/病毒邮件) as user labels", () => {
    const folder = createMockImapFolder({ path: "广告邮件", name: "广告邮件", special_use: null });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({
      labelId: "folder-广告邮件",
      labelName: "广告邮件",
      type: "user",
    });
  });

  it("maps bare Deleted folder name to TRASH label (gap fill)", () => {
    const folder = createMockImapFolder({ path: "Deleted", name: "Deleted", special_use: null });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "TRASH", labelName: "Trash", type: "system" });
  });

  it("maps Sent Messages folder name to SENT label (gap fill)", () => {
    const folder = createMockImapFolder({ path: "Sent Messages", name: "Sent Messages", special_use: null });
    const result = mapFolderToLabel(folder);
    expect(result).toEqual({ labelId: "SENT", labelName: "Sent", type: "system" });
  });
});

describe("getLabelsForMessage", () => {
  it("includes folder label and UNREAD for unread messages", () => {
    const mapping = { labelId: "INBOX", labelName: "Inbox", type: "system" };
    const labels = getLabelsForMessage(mapping, false, false, false);
    expect(labels).toEqual(["INBOX", "UNREAD"]);
  });

  it("does not include UNREAD for read messages", () => {
    const mapping = { labelId: "INBOX", labelName: "Inbox", type: "system" };
    const labels = getLabelsForMessage(mapping, true, false, false);
    expect(labels).toEqual(["INBOX"]);
  });

  it("includes STARRED for starred messages", () => {
    const mapping = { labelId: "INBOX", labelName: "Inbox", type: "system" };
    const labels = getLabelsForMessage(mapping, true, true, false);
    expect(labels).toEqual(["INBOX", "STARRED"]);
  });

  it("includes DRAFT for draft messages", () => {
    const mapping = { labelId: "DRAFT", labelName: "Drafts", type: "system" };
    const labels = getLabelsForMessage(mapping, true, false, true);
    expect(labels).toEqual(["DRAFT", "DRAFT"]);
  });

  it("includes all applicable labels", () => {
    const mapping = { labelId: "INBOX", labelName: "Inbox", type: "system" };
    const labels = getLabelsForMessage(mapping, false, true, false);
    expect(labels).toContain("INBOX");
    expect(labels).toContain("UNREAD");
    expect(labels).toContain("STARRED");
  });

  it("adds INBOX for a user folder that is a subfolder of INBOX", () => {
    const mapping = {
      labelId: "folder-INBOX/Work",
      labelName: "Work",
      type: "user",
    };
    const labels = getLabelsForMessage(mapping, true, false, false);
    expect(labels).toContain("folder-INBOX/Work");
    expect(labels).toContain("INBOX");
  });

  it("does not add INBOX for a user folder outside INBOX", () => {
    const mapping = {
      labelId: "folder-Archive2024",
      labelName: "Archive2024",
      type: "user",
    };
    const labels = getLabelsForMessage(mapping, true, false, false);
    expect(labels).not.toContain("INBOX");
  });
});

describe("isInboxSubfolder", () => {
  it("is true for INBOX subfolders (any case, nested)", () => {
    expect(isInboxSubfolder("INBOX/Work")).toBe(true);
    expect(isInboxSubfolder("inbox/Projects/2024")).toBe(true);
    expect(isInboxSubfolder("INBOX\\Work")).toBe(true);
  });

  it("is false for INBOX itself and unrelated folders", () => {
    expect(isInboxSubfolder("INBOX")).toBe(false);
    expect(isInboxSubfolder("Sent")).toBe(false);
    expect(isInboxSubfolder("INBOX-Work")).toBe(false);
  });
});

describe("getSyncableFolders", () => {
  it("filters out [Gmail] parent folder", () => {
    const folders: ImapFolder[] = [
      createMockImapFolder({ path: "INBOX", name: "INBOX" }),
      createMockImapFolder({ path: "[Gmail]", name: "[Gmail]" }),
      createMockImapFolder({ path: "[Gmail]/Sent Mail", name: "Sent Mail" }),
    ];
    const result = getSyncableFolders(folders);
    expect(result).toHaveLength(2);
    expect(result.map((f) => f.path)).toEqual(["INBOX", "[Gmail]/Sent Mail"]);
  });

  it("filters out [Google Mail] parent folder", () => {
    const folders: ImapFolder[] = [
      createMockImapFolder({ path: "INBOX", name: "INBOX" }),
      createMockImapFolder({ path: "[Google Mail]", name: "[Google Mail]" }),
    ];
    const result = getSyncableFolders(folders);
    expect(result).toHaveLength(1);
  });

  it("keeps all normal folders", () => {
    const folders: ImapFolder[] = [
      createMockImapFolder({ path: "INBOX", name: "INBOX" }),
      createMockImapFolder({ path: "Sent", name: "Sent" }),
      createMockImapFolder({ path: "Work", name: "Work" }),
    ];
    const result = getSyncableFolders(folders);
    expect(result).toHaveLength(3);
  });
});

describe("syncFoldersToLabels", () => {
  beforeEach(() => {
    mockSelect.mockReset();
    mockExecute.mockReset();
    vi.mocked(upsertLabel).mockReset();
    vi.mocked(getDb).mockClear();
  });

  it("migrates a legacy folder-* label to the system label for the same path", async () => {
    // Folder previously created a legacy label (folder-已发送邮件); the
    // mapping now resolves to SENT
    const folder = createMockImapFolder({ path: "已发送邮件", name: "已发送邮件", special_use: null });
    mockSelect.mockResolvedValue([{ id: "folder-已发送邮件" }]);

    await syncFoldersToLabels("acct-1", [folder]);

    expect(upsertLabel).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "SENT",
        accountId: "acct-1",
        type: "system",
        imapFolderPath: "已发送邮件",
      }),
    );
    // Thread labels are moved to the system label, then the legacy rows are removed
    expect(mockExecute).toHaveBeenCalledWith(
      expect.stringContaining("INSERT OR IGNORE INTO thread_labels"),
      ["acct-1", "SENT", "folder-已发送邮件"],
    );
    expect(mockExecute).toHaveBeenCalledWith(
      "DELETE FROM thread_labels WHERE account_id = $1 AND label_id = $2",
      ["acct-1", "folder-已发送邮件"],
    );
    expect(mockExecute).toHaveBeenCalledWith(
      "DELETE FROM labels WHERE account_id = $1 AND id = $2",
      ["acct-1", "folder-已发送邮件"],
    );
  });

  it("skips migration when no legacy label exists for the path", async () => {
    const folder = createMockImapFolder({ path: "Sent Items", name: "Sent Items", special_use: null });
    mockSelect.mockResolvedValue([]);

    await syncFoldersToLabels("acct-1", [folder]);

    expect(mockSelect).toHaveBeenCalledWith(
      expect.stringContaining("id LIKE 'folder-%'"),
      ["acct-1", "Sent Items"],
    );
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("does not query the db for folders that still map to user labels", async () => {
    const folder = createMockImapFolder({ path: "广告邮件", name: "广告邮件", special_use: null });

    await syncFoldersToLabels("acct-1", [folder]);

    expect(upsertLabel).toHaveBeenCalledWith(
      expect.objectContaining({ id: "folder-广告邮件", type: "user" }),
    );
    expect(mockSelect).not.toHaveBeenCalled();
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("also upserts the UNREAD pseudo-label", async () => {
    const folder = createMockImapFolder({ path: "INBOX", name: "INBOX" });
    mockSelect.mockResolvedValue([]);

    await syncFoldersToLabels("acct-1", [folder]);

    expect(upsertLabel).toHaveBeenCalledWith(
      expect.objectContaining({ id: "UNREAD", accountId: "acct-1", type: "system" }),
    );
  });
});

describe("getFolderSyncPriority", () => {
  it("assigns tier 0 to INBOX (special-use flag)", () => {
    const folder = createMockImapFolder({ path: "INBOX", raw_path: "INBOX", special_use: "\\Inbox" });
    expect(getFolderSyncPriority(folder)).toBe(0);
  });

  it("assigns tier 0 to INBOX by well-known name when no special-use flag", () => {
    const folder = createMockImapFolder({ path: "收件箱", raw_path: "收件箱", name: "收件箱", special_use: null });
    expect(getFolderSyncPriority(folder)).toBe(0);
  });

  it("assigns tier 0 to INBOX subfolders", () => {
    const folder = createMockImapFolder({ path: "INBOX/Work", raw_path: "INBOX/Work", name: "Work" });
    expect(getFolderSyncPriority(folder)).toBe(0);
  });

  it("assigns tier 1 to Sent / Drafts / Junk (live conversation folders)", () => {
    expect(
      getFolderSyncPriority(createMockImapFolder({ path: "Sent", raw_path: "Sent", special_use: "\\Sent" })),
    ).toBe(1);
    expect(
      getFolderSyncPriority(createMockImapFolder({ path: "Drafts", raw_path: "Drafts", special_use: "\\Drafts" })),
    ).toBe(1);
    expect(
      getFolderSyncPriority(createMockImapFolder({ path: "Junk", raw_path: "Junk", special_use: "\\Junk" })),
    ).toBe(1);
  });

  it("assigns tier 1 to well-known names without special-use flags", () => {
    expect(
      getFolderSyncPriority(createMockImapFolder({ path: "已发送", raw_path: "已发送", name: "已发送" })),
    ).toBe(1);
  });

  it("assigns tier 2 to user folders", () => {
    expect(
      getFolderSyncPriority(createMockImapFolder({ path: "Projects", raw_path: "Projects", name: "Projects" })),
    ).toBe(2);
  });

  it("assigns tier 3 to Trash and Archive", () => {
    expect(
      getFolderSyncPriority(createMockImapFolder({ path: "Trash", raw_path: "Trash", special_use: "\\Trash" })),
    ).toBe(3);
    expect(
      getFolderSyncPriority(createMockImapFolder({ path: "Archives", raw_path: "Archives", special_use: "\\Archive" })),
    ).toBe(3);
  });

  it("assigns tier 4 to virtual special-use folders that mirror other folders", () => {
    expect(
      getFolderSyncPriority(createMockImapFolder({ path: "Flagged", raw_path: "Flagged", special_use: "\\Flagged" })),
    ).toBe(4);
    expect(
      getFolderSyncPriority(createMockImapFolder({ path: "All Mail", raw_path: "All Mail", special_use: "\\All" })),
    ).toBe(4);
  });
});

describe("isEagerSyncFolder", () => {
  it("returns true for tiers up to EAGER_SYNC_PRIORITY_MAX (INBOX/Sent/Drafts/Junk)", () => {
    expect(EAGER_SYNC_PRIORITY_MAX).toBe(1);
    expect(isEagerSyncFolder(createMockImapFolder({ path: "INBOX", raw_path: "INBOX" }))).toBe(true);
    expect(isEagerSyncFolder(createMockImapFolder({ path: "Sent", raw_path: "Sent", special_use: "\\Sent" }))).toBe(true);
  });

  it("returns false for user, archive, and virtual folders", () => {
    expect(isEagerSyncFolder(createMockImapFolder({ path: "Projects", raw_path: "Projects", name: "Projects" }))).toBe(false);
    expect(isEagerSyncFolder(createMockImapFolder({ path: "Trash", raw_path: "Trash", name: "Trash", special_use: "\\Trash" }))).toBe(false);
    expect(isEagerSyncFolder(createMockImapFolder({ path: "Flagged", raw_path: "Flagged", name: "Flagged", special_use: "\\Flagged" }))).toBe(false);
  });
});

describe("sortFoldersBySyncPriority", () => {
  it("sorts INBOX first, live folders next, slow folders last", () => {
    const folders = [
      createMockImapFolder({ path: "Trash", raw_path: "Trash", name: "Trash", special_use: "\\Trash" }),
      createMockImapFolder({ path: "Archive2023", raw_path: "Archive2023", name: "Archive2023" }),
      createMockImapFolder({ path: "INBOX", raw_path: "INBOX", name: "INBOX", special_use: "\\Inbox" }),
      createMockImapFolder({ path: "Sent", raw_path: "Sent", name: "Sent", special_use: "\\Sent" }),
    ];

    const sorted = sortFoldersBySyncPriority(folders);
    expect(sorted.map((f) => f.path)).toEqual(["INBOX", "Sent", "Archive2023", "Trash"]);
  });

  it("is stable within the same tier", () => {
    const folders = [
      createMockImapFolder({ path: "Zeta", raw_path: "Zeta", name: "Zeta" }),
      createMockImapFolder({ path: "Alpha", raw_path: "Alpha", name: "Alpha" }),
      createMockImapFolder({ path: "Mid", raw_path: "Mid", name: "Mid" }),
    ];

    const sorted = sortFoldersBySyncPriority(folders);
    // All tier 2 — original relative order preserved
    expect(sorted.map((f) => f.path)).toEqual(["Zeta", "Alpha", "Mid"]);
  });

  it("does not mutate the input array", () => {
    const folders = [
      createMockImapFolder({ path: "Trash", raw_path: "Trash", special_use: "\\Trash" }),
      createMockImapFolder({ path: "INBOX", raw_path: "INBOX", special_use: "\\Inbox" }),
    ];
    const snapshot = folders.map((f) => f.path);

    sortFoldersBySyncPriority(folders);
    expect(folders.map((f) => f.path)).toEqual(snapshot);
  });
});
