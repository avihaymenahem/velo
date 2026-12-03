import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DbAccount } from "@/lib/db";
import type { DbLabel } from "@/lib/db";
import { createMockImapAccount } from "@/test/mocks/entities.mock";
import {
  ensureFolderSynced,
  syncFolderOnDemand,
  getUnsyncedFolderLabels,
  syncAllUnsyncedFolders,
} from "./lazySync";
import { syncImapFolderNow } from "./imapSync";
import { getAccount } from "../db/accounts";
import { getLabelById, getLabelsForAccount } from "../db/labels";
import {
  getFolderSyncState,
  getAllFolderSyncStates,
} from "../db/folderSyncState";

vi.mock("./imapSync", () => ({
  syncImapFolderNow: vi.fn(),
}));

vi.mock("../db/accounts", () => ({
  getAccount: vi.fn(),
}));

vi.mock("../db/labels", () => ({
  getLabelById: vi.fn(),
  getLabelsForAccount: vi.fn(),
}));

vi.mock("../db/folderSyncState", () => ({
  getFolderSyncState: vi.fn(),
  getAllFolderSyncStates: vi.fn(),
}));

const mockFolderLabel = (overrides: Partial<DbLabel> = {}): DbLabel =>
  ({
    id: "folder-Projects",
    account_id: "acc-1",
    name: "Projects",
    type: "user",
    position: 10,
    imap_folder_path: "Projects",
    imap_special_use: null,
    ...overrides,
  }) as unknown as DbLabel;

const imapAccount = createMockImapAccount({ id: "acc-1" });
const gmailAccount = createMockImapAccount({
  id: "acc-gmail",
  provider: "gmail_api",
});

describe("lazySync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("ensureFolderSynced", () => {
    it("ignores non-folder label ids", async () => {
      await ensureFolderSynced("acc-1", "INBOX");
      expect(getAccount).not.toHaveBeenCalled();
      expect(syncImapFolderNow).not.toHaveBeenCalled();
    });

    it("does nothing for non-IMAP accounts", async () => {
      vi.mocked(getAccount).mockResolvedValue(gmailAccount);
      vi.mocked(getLabelById).mockResolvedValue(mockFolderLabel());
      vi.mocked(getFolderSyncState).mockResolvedValue(null);

      await ensureFolderSynced("acc-gmail", "folder-Projects");

      expect(getFolderSyncState).not.toHaveBeenCalled();
      expect(syncImapFolderNow).not.toHaveBeenCalled();
    });

    it("does nothing when the folder already has a sync state", async () => {
      vi.mocked(getAccount).mockResolvedValue(imapAccount);
      vi.mocked(getLabelById).mockResolvedValue(mockFolderLabel());
      vi.mocked(getFolderSyncState).mockResolvedValue({
        account_id: "acc-1",
        folder_path: "Projects",
        uidvalidity: 1,
        last_uid: 42,
        modseq: null,
        last_sync_at: "2026-11-30T00:00:00.000Z",
      });

      await ensureFolderSynced("acc-1", "folder-Projects");

      expect(syncImapFolderNow).not.toHaveBeenCalled();
    });

    it("fires a background sync for an unsynced IMAP folder", async () => {
      vi.mocked(getAccount).mockResolvedValue(imapAccount);
      vi.mocked(getLabelById).mockResolvedValue(mockFolderLabel());
      vi.mocked(getFolderSyncState).mockResolvedValue(null);
      vi.mocked(syncImapFolderNow).mockResolvedValue({ stored: 3 });

      await ensureFolderSynced("acc-1", "folder-Projects");

      expect(syncImapFolderNow).toHaveBeenCalledWith("acc-1", "Projects");
    });

    it("never throws, even when lookups fail", async () => {
      vi.mocked(getAccount).mockRejectedValue(new Error("db down"));
      vi.mocked(getLabelById).mockResolvedValue(null);

      await expect(
        ensureFolderSynced("acc-1", "folder-Projects"),
      ).resolves.toBeUndefined();
      expect(syncImapFolderNow).not.toHaveBeenCalled();
    });
  });

  describe("syncFolderOnDemand", () => {
    it("returns false for non-folder label ids", async () => {
      const result = await syncFolderOnDemand("acc-1", "INBOX");
      expect(result).toBe(false);
      expect(getLabelById).not.toHaveBeenCalled();
    });

    it("returns false when the label has no folder path", async () => {
      vi.mocked(getLabelById).mockResolvedValue({
        ...mockFolderLabel(),
        imap_folder_path: null,
      });

      const result = await syncFolderOnDemand("acc-1", "folder-Projects");

      expect(result).toBe(false);
      expect(syncImapFolderNow).not.toHaveBeenCalled();
    });

    it("syncs the folder and returns true", async () => {
      vi.mocked(getLabelById).mockResolvedValue(mockFolderLabel());
      vi.mocked(syncImapFolderNow).mockResolvedValue({ stored: 7 });

      const result = await syncFolderOnDemand("acc-1", "folder-Projects");

      expect(result).toBe(true);
      expect(syncImapFolderNow).toHaveBeenCalledWith("acc-1", "Projects");
    });

    it("returns false when the sync fails", async () => {
      vi.mocked(getLabelById).mockResolvedValue(mockFolderLabel());
      vi.mocked(syncImapFolderNow).mockRejectedValue(new Error("boom"));

      const result = await syncFolderOnDemand("acc-1", "folder-Projects");

      expect(result).toBe(false);
    });
  });

  describe("getUnsyncedFolderLabels", () => {
    it("returns [] for non-IMAP accounts", async () => {
      vi.mocked(getAccount).mockResolvedValue(gmailAccount);

      await expect(getUnsyncedFolderLabels("acc-gmail")).resolves.toEqual([]);

      expect(getLabelsForAccount).not.toHaveBeenCalled();
      expect(getAllFolderSyncStates).not.toHaveBeenCalled();
    });

    it("returns folder labels without a sync state", async () => {
      vi.mocked(getAccount).mockResolvedValue(imapAccount);
      vi.mocked(getLabelsForAccount).mockResolvedValue([
        mockFolderLabel({ id: "folder-INBOX", imap_folder_path: "INBOX" }),
        mockFolderLabel({ id: "folder-Projects", imap_folder_path: "Projects" }),
        mockFolderLabel({ id: "folder-Archive", imap_folder_path: "Archive" }),
        // Pseudo labels (e.g. UNREAD) carry no folder path — always excluded.
        mockFolderLabel({ id: "UNREAD", imap_folder_path: null }),
      ]);
      vi.mocked(getAllFolderSyncStates).mockResolvedValue([
        {
          account_id: "acc-1",
          folder_path: "INBOX",
          uidvalidity: 1,
          last_uid: 42,
          modseq: null,
          last_sync_at: "2026-11-30T00:00:00.000Z",
        },
      ]);

      const result = await getUnsyncedFolderLabels("acc-1");

      expect(result.map((l) => l.id)).toEqual([
        "folder-Projects",
        "folder-Archive",
      ]);
    });

    it("returns [] on lookup failure", async () => {
      vi.mocked(getAccount).mockRejectedValue(new Error("db down"));

      await expect(getUnsyncedFolderLabels("acc-1")).resolves.toEqual([]);
    });
  });

  describe("syncAllUnsyncedFolders", () => {
    it("syncs every unsynced folder sequentially and returns the count", async () => {
      vi.mocked(getAccount).mockResolvedValue(imapAccount);
      vi.mocked(getLabelsForAccount).mockResolvedValue([
        mockFolderLabel({ id: "folder-INBOX", imap_folder_path: "INBOX" }),
        mockFolderLabel({ id: "folder-Projects", imap_folder_path: "Projects" }),
        mockFolderLabel({ id: "folder-Archive", imap_folder_path: "Archive" }),
      ]);
      vi.mocked(getAllFolderSyncStates).mockResolvedValue([
        {
          account_id: "acc-1",
          folder_path: "INBOX",
          uidvalidity: 1,
          last_uid: 42,
          modseq: null,
          last_sync_at: "2026-11-30T00:00:00.000Z",
        },
      ]);
      vi.mocked(syncImapFolderNow).mockResolvedValue({ stored: 5 });

      const synced = await syncAllUnsyncedFolders("acc-1");

      expect(synced).toBe(2);
      expect(syncImapFolderNow).toHaveBeenCalledTimes(2);
      expect(syncImapFolderNow).toHaveBeenNthCalledWith(1, "acc-1", "Projects");
      expect(syncImapFolderNow).toHaveBeenNthCalledWith(2, "acc-1", "Archive");
    });

    it("keeps going when one folder fails", async () => {
      vi.mocked(getAccount).mockResolvedValue(imapAccount);
      vi.mocked(getLabelsForAccount).mockResolvedValue([
        mockFolderLabel({ id: "folder-Projects", imap_folder_path: "Projects" }),
        mockFolderLabel({ id: "folder-Archive", imap_folder_path: "Archive" }),
      ]);
      vi.mocked(getAllFolderSyncStates).mockResolvedValue([]);
      vi.mocked(syncImapFolderNow)
        .mockRejectedValueOnce(new Error("connection refused"))
        .mockResolvedValueOnce({ stored: 1 });

      const synced = await syncAllUnsyncedFolders("acc-1");

      expect(synced).toBe(1);
      expect(syncImapFolderNow).toHaveBeenCalledTimes(2);
    });
  });
});
