import { describe, it, expect, vi, beforeEach } from "vitest";
import { autoFileNewThreads } from "./autoFileService";
import { classifyThreadsBySmartLabels } from "@/services/ai/aiService";
import { isAiAvailable, isDecisionAvailable } from "@/services/ai/providerManager";
import { getSetting } from "@/services/db/settings";
import { getLabelsForAccount } from "@/services/db/labels";
import { addThreadLabels, getUnfiledInboxThreads } from "@/services/db/threads";
import { setAiCache } from "@/services/db/aiCache";
import type { DbLabel } from "@/services/db/labels";

vi.mock("@/services/ai/aiService", () => ({
  classifyThreadsBySmartLabels: vi.fn(),
}));

vi.mock("@/services/ai/providerManager", () => ({
  isAiAvailable: vi.fn(),
  isDecisionAvailable: vi.fn(),
}));

vi.mock("@/services/db/settings", () => ({
  getSetting: vi.fn(),
}));

vi.mock("@/services/db/labels", () => ({
  getLabelsForAccount: vi.fn(),
}));

vi.mock("@/services/db/threads", () => ({
  addThreadLabels: vi.fn(),
  getUnfiledInboxThreads: vi.fn(),
}));

vi.mock("@/services/db/aiCache", () => ({
  setAiCache: vi.fn(),
}));

function mockFolderLabel(id: string, name: string): DbLabel {
  return {
    id,
    account_id: "acc-1",
    name,
    type: "user",
    color_bg: null,
    color_fg: null,
    visible: 1,
    sort_order: 0,
    imap_folder_path: name,
    imap_special_use: null,
  };
}

const FOLDER_LABELS = [
  mockFolderLabel("folder-Work", "Work"),
  mockFolderLabel("folder-Receipts", "Receipts"),
  { ...mockFolderLabel("INBOX", "Inbox"), type: "system" },
];

const THREADS = [
  { id: "t1", subject: "Invoice for March", snippet: "Your receipt...", fromAddress: "billing@shop.com" },
  { id: "t2", subject: "Weekly update", snippet: "News...", fromAddress: "news@corp.com" },
];

describe("autoFileNewThreads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSetting).mockResolvedValue("true");
    vi.mocked(isAiAvailable).mockResolvedValue(true);
    vi.mocked(isDecisionAvailable).mockResolvedValue(false);
    vi.mocked(getUnfiledInboxThreads).mockResolvedValue(THREADS);
    vi.mocked(getLabelsForAccount).mockResolvedValue(FOLDER_LABELS);
    vi.mocked(classifyThreadsBySmartLabels).mockResolvedValue(new Map());
  });

  it("is a no-op when the ai_auto_file setting is off (default)", async () => {
    vi.mocked(getSetting).mockResolvedValue(null);
    const result = await autoFileNewThreads("acc-1");
    expect(result).toEqual({ processed: 0, filed: 0 });
    expect(getUnfiledInboxThreads).not.toHaveBeenCalled();
    expect(classifyThreadsBySmartLabels).not.toHaveBeenCalled();
  });

  it("is a no-op when no AI provider is available", async () => {
    vi.mocked(isAiAvailable).mockResolvedValue(false);
    vi.mocked(isDecisionAvailable).mockResolvedValue(false);
    const result = await autoFileNewThreads("acc-1");
    expect(result).toEqual({ processed: 0, filed: 0 });
    expect(classifyThreadsBySmartLabels).not.toHaveBeenCalled();
  });

  it("is a no-op when there are no unfiled candidates", async () => {
    vi.mocked(getUnfiledInboxThreads).mockResolvedValue([]);
    const result = await autoFileNewThreads("acc-1");
    expect(result).toEqual({ processed: 0, filed: 0 });
    expect(classifyThreadsBySmartLabels).not.toHaveBeenCalled();
  });

  it("is a no-op when the account has no folder-* labels (e.g. Gmail)", async () => {
    vi.mocked(getLabelsForAccount).mockResolvedValue([
      { ...mockFolderLabel("INBOX", "Inbox"), type: "system" },
    ]);
    const result = await autoFileNewThreads("acc-1");
    expect(result).toEqual({ processed: 0, filed: 0 });
    expect(classifyThreadsBySmartLabels).not.toHaveBeenCalled();
  });

  it("classifies candidates against folder labels and applies matches locally", async () => {
    vi.mocked(classifyThreadsBySmartLabels).mockResolvedValue(
      new Map([
        ["t1", ["folder-Receipts"]],
        ["t2", []],
      ]),
    );

    const result = await autoFileNewThreads("acc-1");

    expect(result).toEqual({ processed: 2, filed: 1 });
    expect(classifyThreadsBySmartLabels).toHaveBeenCalledWith(
      [
        { id: "t1", subject: "Invoice for March", snippet: "Your receipt...", fromAddress: "billing@shop.com" },
        { id: "t2", subject: "Weekly update", snippet: "News...", fromAddress: "news@corp.com" },
      ],
      [
        { labelId: "folder-Work", description: "Work" },
        { labelId: "folder-Receipts", description: "Receipts" },
      ],
    );
    expect(addThreadLabels).toHaveBeenCalledTimes(1);
    expect(addThreadLabels).toHaveBeenCalledWith("acc-1", "t1", ["folder-Receipts"]);
  });

  it("drops classification results that are not folder targets of this account", async () => {
    vi.mocked(classifyThreadsBySmartLabels).mockResolvedValue(
      new Map([["t1", ["folder-Evil", "folder-Work"]]]),
    );

    const result = await autoFileNewThreads("acc-1");

    expect(result.filed).toBe(1);
    expect(addThreadLabels).toHaveBeenCalledWith("acc-1", "t1", ["folder-Work"]);
  });

  it("marks every candidate processed (including no-match threads) so they are not retried", async () => {
    vi.mocked(classifyThreadsBySmartLabels).mockResolvedValue(
      new Map([["t1", ["folder-Work"]]]),
    );

    await autoFileNewThreads("acc-1");

    expect(setAiCache).toHaveBeenCalledTimes(2);
    expect(setAiCache).toHaveBeenCalledWith("acc-1", "t1", "auto_file", JSON.stringify({ labels: ["folder-Work"] }));
    expect(setAiCache).toHaveBeenCalledWith("acc-1", "t2", "auto_file", JSON.stringify({ labels: [] }));
  });

  it("caches nothing when classification throws (retried on next sync tick)", async () => {
    vi.mocked(classifyThreadsBySmartLabels).mockRejectedValue(new Error("LLM down"));

    const result = await autoFileNewThreads("acc-1");

    expect(result).toEqual({ processed: 0, filed: 0 });
    expect(addThreadLabels).not.toHaveBeenCalled();
    expect(setAiCache).not.toHaveBeenCalled();
  });
});
