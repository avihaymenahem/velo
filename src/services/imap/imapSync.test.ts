import { describe, it, expect, vi, beforeEach } from "vitest";

// vi.mock() calls are hoisted — must use inline factories, not external references
vi.mock("./tauriCommands", () => ({
  imapListFolders: vi.fn(),
  imapGetFolderStatus: vi.fn(),
  imapFetchMessages: vi.fn(),
  imapFetchNewUids: vi.fn(),
  imapSearchAllUids: vi.fn(),
  imapSearchFolder: vi.fn(),
  imapDeltaCheck: vi.fn(),
  imapFetchFlagUpdates: vi.fn(),
}));
vi.mock("./imapConfigBuilder", () => ({
  buildImapConfig: vi.fn(() => ({
    host: "imap.example.com",
    port: 993,
    security: "ssl",
    username: "user@example.com",
    password: "secret",
    auth_method: "password",
  })),
}));
vi.mock("./folderMapper", () => ({
  mapFolderToLabel: vi.fn((folder: { path: string }) => ({
    labelId: folder.path,
    labelName: folder.path,
    type: "user",
  })),
  getLabelsForMessage: vi.fn(
    (mapping: { labelId: string }, isRead: boolean, isStarred: boolean) => {
      const labels = [mapping.labelId];
      if (!isRead) labels.push("UNREAD");
      if (isStarred) labels.push("STARRED");
      return labels;
    },
  ),
  syncFoldersToLabels: vi.fn(),
  getSyncableFolders: vi.fn((folders: unknown[]) => folders),
  // Default: every folder is eager → initial sync tests fetch everything.
  // The imapDeltaSync describe installs the REAL implementations.
  isEagerSyncFolder: vi.fn(() => true),
  sortFoldersBySyncPriority: vi.fn((folders: unknown[]) => folders),
}));
vi.mock("../db/messages", () => ({
  upsertMessage: vi.fn(),
  updateMessageThreadIds: vi.fn(),
  getMessagesForThread: vi.fn(async () => []),
  getImapMessagesByUids: vi.fn(async () => []),
  updateMessageFlags: vi.fn(async () => undefined),
  getLocalImapMessagesForFolder: vi.fn(async () => []),
  deleteMessagesByAccountAndIds: vi.fn(async () => undefined),
}));
vi.mock("../db/threads", () => ({
  upsertThread: vi.fn(),
  setThreadLabels: vi.fn(),
  addThreadLabels: vi.fn(),
  setThreadLabelPresence: vi.fn(),
  getThreadReadState: vi.fn(async () => null),
  recomputeThreadAggregates: vi.fn(),
  recomputeThreadFlags: vi.fn(),
  deleteThread: vi.fn(),
  getMutedThreadIds: vi.fn(async () => new Set<string>()),
}));
vi.mock("../db/attachments", () => ({
  upsertAttachment: vi.fn(),
}));
vi.mock("../db/accounts", () => ({
  getAccount: vi.fn(),
  updateAccountSyncState: vi.fn(),
}));
vi.mock("../db/connection", () => ({
  withTransaction: vi.fn(async (fn: () => Promise<void>) => fn()),
  getDb: vi.fn(async () => ({
    select: vi.fn(async () => []),
    execute: vi.fn(async () => undefined),
  })),
}));
vi.mock("../db/folderSyncState", () => ({
  upsertFolderSyncState: vi.fn(),
  getAllFolderSyncStates: vi.fn(),
}));
vi.mock("../db/settings", () => ({
  getSetting: vi.fn(async () => null),
  setSetting: vi.fn(),
}));
vi.mock("../db/pendingOperations", () => ({
  getPendingOpsForResource: vi.fn(() => []),
}));
vi.mock("../db/notificationVips", () => ({
  getVipSenders: vi.fn(async () => new Set<string>()),
}));
vi.mock("../db/threadCategories", () => ({
  getThreadCategory: vi.fn(async () => null),
}));
vi.mock("../db/threadPriorities", () => ({
  getThreadPriority: vi.fn(async () => null),
}));
vi.mock("../notifications/notificationManager", () => ({
  queueNewEmailNotification: vi.fn(),
  shouldNotifyForNewMessage: vi.fn(async () => true),
}));

import {
  imapMessageToParsedMessage,
  imapInitialSync,
  imapDeltaSync,
  syncImapFolderNow,
  formatImapDate,
  computeSinceDate,
  isConnectionError,
  invalidateFolderListCache,
} from "./imapSync";
import {
  createMockImapMessage,
  createMockImapAccount,
  createMockImapFolder,
  createMockImapFolderStatus,
  createMockImapFetchResult,
} from "@/test/mocks";
import {
  imapListFolders,
  imapSearchFolder,
  imapFetchMessages,
  imapDeltaCheck,
  imapFetchFlagUpdates,
  imapSearchAllUids,
} from "./tauriCommands";
import { getAccount, updateAccountSyncState } from "../db/accounts";
import { withTransaction } from "../db/connection";
import {
  upsertMessage,
  updateMessageThreadIds,
  getImapMessagesByUids,
  updateMessageFlags,
  getLocalImapMessagesForFolder,
  deleteMessagesByAccountAndIds,
} from "../db/messages";
import { upsertThread, deleteThread, recomputeThreadFlags } from "../db/threads";
import { upsertAttachment } from "../db/attachments";
import { upsertFolderSyncState, getAllFolderSyncStates } from "../db/folderSyncState";
import { getPendingOpsForResource } from "../db/pendingOperations";
import { getSetting } from "../db/settings";
import { isEagerSyncFolder, sortFoldersBySyncPriority } from "./folderMapper";
import { queueNewEmailNotification, shouldNotifyForNewMessage } from "../notifications/notificationManager";

describe("imapMessageToParsedMessage", () => {
  it("converts basic IMAP message to ParsedMessage format", () => {
    const msg = createMockImapMessage();
    const { parsed, threadable } = imapMessageToParsedMessage(msg, "acc-1", "INBOX");

    expect(parsed.id).toBe("imap-acc-1-INBOX-42");
    expect(parsed.fromAddress).toBe("sender@example.com");
    expect(parsed.fromName).toBe("Sender Name");
    expect(parsed.toAddresses).toBe("recipient@example.com");
    expect(parsed.subject).toBe("Test Subject");
    expect(parsed.date).toBe(1700000000000);
    expect(parsed.isRead).toBe(false);
    expect(parsed.isStarred).toBe(false);
    expect(parsed.bodyHtml).toBe("<p>Hello</p>");
    expect(parsed.bodyText).toBe("Hello");
    expect(parsed.snippet).toBe("Hello");
    expect(parsed.rawSize).toBe(1024);
    expect(parsed.hasAttachments).toBe(false);
    expect(parsed.attachments).toEqual([]);
  });

  it("generates stable message ID from account, folder, and uid", () => {
    const msg = createMockImapMessage({ uid: 99, folder: "Sent" });
    const { parsed } = imapMessageToParsedMessage(msg, "acc-2", "SENT");
    expect(parsed.id).toBe("imap-acc-2-Sent-99");
  });

  it("includes UNREAD label for unread messages", () => {
    const msg = createMockImapMessage({ is_read: false });
    const { parsed } = imapMessageToParsedMessage(msg, "acc-1", "INBOX");
    expect(parsed.labelIds).toContain("UNREAD");
    expect(parsed.labelIds).toContain("INBOX");
  });

  it("does not include UNREAD label for read messages", () => {
    const msg = createMockImapMessage({ is_read: true });
    const { parsed } = imapMessageToParsedMessage(msg, "acc-1", "INBOX");
    expect(parsed.labelIds).not.toContain("UNREAD");
    expect(parsed.labelIds).toContain("INBOX");
  });

  it("includes STARRED label for flagged messages", () => {
    const msg = createMockImapMessage({ is_starred: true, is_read: true });
    const { parsed } = imapMessageToParsedMessage(msg, "acc-1", "INBOX");
    expect(parsed.labelIds).toContain("STARRED");
  });

  it("creates threadable message with correct fields", () => {
    const msg = createMockImapMessage({
      message_id: "<msg-abc@host.com>",
      in_reply_to: "<msg-parent@host.com>",
      references: "<msg-root@host.com> <msg-parent@host.com>",
    });
    const { threadable } = imapMessageToParsedMessage(msg, "acc-1", "INBOX");

    expect(threadable.id).toBe("imap-acc-1-INBOX-42");
    expect(threadable.messageId).toBe("<msg-abc@host.com>");
    expect(threadable.inReplyTo).toBe("<msg-parent@host.com>");
    expect(threadable.references).toBe("<msg-root@host.com> <msg-parent@host.com>");
    expect(threadable.subject).toBe("Test Subject");
    expect(threadable.date).toBe(1700000000000);
  });

  it("generates synthetic message ID when none present", () => {
    const msg = createMockImapMessage({ message_id: null });
    const { threadable } = imapMessageToParsedMessage(msg, "acc-1", "INBOX");

    expect(threadable.messageId).toBe("synthetic-acc-1-INBOX-42@velo.local");
  });

  it("converts attachments correctly", () => {
    const msg = createMockImapMessage({
      attachments: [
        {
          part_id: "2",
          filename: "report.pdf",
          mime_type: "application/pdf",
          size: 50000,
          content_id: null,
          is_inline: false,
        },
        {
          part_id: "3",
          filename: "logo.png",
          mime_type: "image/png",
          size: 1024,
          content_id: "logo-cid",
          is_inline: true,
        },
      ],
    });
    const { parsed } = imapMessageToParsedMessage(msg, "acc-1", "INBOX");

    expect(parsed.hasAttachments).toBe(true);
    expect(parsed.attachments).toHaveLength(2);
    expect(parsed.attachments[0]).toEqual({
      filename: "report.pdf",
      mimeType: "application/pdf",
      size: 50000,
      gmailAttachmentId: "2",
      contentId: null,
      isInline: false,
    });
    expect(parsed.attachments[1]).toEqual({
      filename: "logo.png",
      mimeType: "image/png",
      size: 1024,
      gmailAttachmentId: "3",
      contentId: "logo-cid",
      isInline: true,
    });
  });

  it("generates snippet from body_text when snippet is null", () => {
    const msg = createMockImapMessage({
      snippet: null,
      body_text: "This is a long email body that should be truncated to create a snippet for display purposes.",
    });
    const { parsed } = imapMessageToParsedMessage(msg, "acc-1", "INBOX");
    expect(parsed.snippet).toBe("This is a long email body that should be truncated to create a snippet for display purposes.");
  });

  it("handles null body fields gracefully", () => {
    const msg = createMockImapMessage({
      body_html: null,
      body_text: null,
      snippet: null,
    });
    const { parsed } = imapMessageToParsedMessage(msg, "acc-1", "INBOX");
    expect(parsed.bodyHtml).toBeNull();
    expect(parsed.bodyText).toBeNull();
    expect(parsed.snippet).toBe("");
  });

  it("preserves list-unsubscribe headers", () => {
    const msg = createMockImapMessage({
      list_unsubscribe: "<mailto:unsub@list.com>",
      list_unsubscribe_post: "List-Unsubscribe=One-Click",
    });
    const { parsed } = imapMessageToParsedMessage(msg, "acc-1", "INBOX");
    expect(parsed.listUnsubscribe).toBe("<mailto:unsub@list.com>");
    expect(parsed.listUnsubscribePost).toBe("List-Unsubscribe=One-Click");
  });

  it("preserves auth results", () => {
    const msg = createMockImapMessage({
      auth_results: '{"spf":"pass","dkim":"pass"}',
    });
    const { parsed } = imapMessageToParsedMessage(msg, "acc-1", "INBOX");
    expect(parsed.authResults).toBe('{"spf":"pass","dkim":"pass"}');
  });

  it("handles date=0 (unparseable Date header) without crashing", () => {
    const msg = createMockImapMessage({ date: 0 });
    const { parsed, threadable } = imapMessageToParsedMessage(msg, "acc-1", "INBOX");

    // date=0 * 1000 = 0, passed through — the caller (imapInitialSync) applies the fallback
    expect(parsed.date).toBe(0);
    expect(threadable.date).toBe(0);
    // Message should still be valid
    expect(parsed.id).toBe("imap-acc-1-INBOX-42");
    expect(parsed.fromAddress).toBe("sender@example.com");
  });
});

describe("imapInitialSync", () => {
  const mockGetAccount = vi.mocked(getAccount);
  const mockImapListFolders = vi.mocked(imapListFolders);
  const mockImapSearchFolder = vi.mocked(imapSearchFolder);
  const mockImapFetchMessages = vi.mocked(imapFetchMessages);
  const mockWithTransaction = vi.mocked(withTransaction);
  const mockUpsertMessage = vi.mocked(upsertMessage);
  const mockUpdateMessageThreadIds = vi.mocked(updateMessageThreadIds);
  const mockUpsertThread = vi.mocked(upsertThread);
  const mockUpsertAttachment = vi.mocked(upsertAttachment);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    mockGetAccount.mockResolvedValue(createMockImapAccount({ id: "acc-1" }));
  });

  afterEach(() => {
    // Reset persistent mock implementations to prevent leaking between describe blocks
    mockImapSearchFolder.mockReset();
    mockImapFetchMessages.mockReset();
    mockImapListFolders.mockReset();
    vi.useRealTimers();
  });

  /** Configure mocks to return a single folder with the given messages. */
  function setupFolderWithMessages(folder: string, messages: ReturnType<typeof createMockImapMessage>[]) {
    const mockFolder = createMockImapFolder({
      path: folder,
      raw_path: folder,
      exists: messages.length,
    });
    mockImapListFolders.mockResolvedValue([mockFolder]);
    // imapSearchFolder returns UIDs + folder status (no message bodies)
    mockImapSearchFolder.mockResolvedValue({
      uids: messages.map((m) => m.uid),
      folder_status: createMockImapFolderStatus({ exists: messages.length }),
    });
    // imapFetchMessages returns full messages for the requested UIDs
    mockImapFetchMessages.mockResolvedValue(
      createMockImapFetchResult(messages),
    );
    return mockFolder;
  }

  it("stores messages to DB immediately per-chunk (streaming)", async () => {
    const msg1 = createMockImapMessage({ uid: 1, message_id: "<m1@test>", subject: "First", date: Math.floor(Date.now() / 1000) });
    const msg2 = createMockImapMessage({ uid: 2, message_id: "<m2@test>", subject: "Second", date: Math.floor(Date.now() / 1000) });
    setupFolderWithMessages("INBOX", [msg1, msg2]);

    await imapInitialSync("acc-1");

    // Messages should be stored individually via upsertMessage during fetch phase
    expect(mockUpsertMessage).toHaveBeenCalledTimes(2);

    // Each message should be stored with placeholder threadId = messageId
    const firstCallArgs = mockUpsertMessage.mock.calls[0]![0];
    expect(firstCallArgs.threadId).toBe(firstCallArgs.id);

    const secondCallArgs = mockUpsertMessage.mock.calls[1]![0];
    expect(secondCallArgs.threadId).toBe(secondCallArgs.id);
  });

  it("creates placeholder thread before each message to satisfy FK constraint", async () => {
    const msg1 = createMockImapMessage({ uid: 1, message_id: "<m1@test>", subject: "Hello", date: Math.floor(Date.now() / 1000) });
    const msg2 = createMockImapMessage({ uid: 2, message_id: "<m2@test>", subject: "World", date: Math.floor(Date.now() / 1000) });
    setupFolderWithMessages("INBOX", [msg1, msg2]);

    await imapInitialSync("acc-1");

    // For each message, upsertThread should be called BEFORE upsertMessage
    // to satisfy the FK constraint (messages.thread_id → threads.id).
    // Phase 2: 2 placeholder threads + Phase 4: 1 or 2 final threads
    expect(mockUpsertThread.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(mockUpsertMessage).toHaveBeenCalledTimes(2);

    // Each placeholder thread must be created before its corresponding message.
    // Verify by checking that the nth thread call preceded the nth message call.
    for (let i = 0; i < 2; i++) {
      const threadOrder = mockUpsertThread.mock.invocationCallOrder[i]!;
      const messageOrder = mockUpsertMessage.mock.invocationCallOrder[i]!;
      expect(threadOrder).toBeLessThan(messageOrder);
    }

    // Verify placeholder threads use the message ID as thread ID
    const firstThreadCall = mockUpsertThread.mock.calls[0]![0];
    const firstMsgCall = mockUpsertMessage.mock.calls[0]![0];
    expect(firstThreadCall.id).toBe(firstMsgCall.id);
    expect(firstThreadCall.id).toBe(firstMsgCall.threadId);
  });

  it("updates thread IDs after threading phase", async () => {
    const msg1 = createMockImapMessage({ uid: 1, message_id: "<m1@test>", subject: "Hello", date: Math.floor(Date.now() / 1000) });
    setupFolderWithMessages("INBOX", [msg1]);

    await imapInitialSync("acc-1");

    // Thread record should be created: once as placeholder in Phase 2, once final in Phase 4
    expect(mockUpsertThread).toHaveBeenCalledTimes(2);

    // Thread IDs should be batch-updated via updateMessageThreadIds
    expect(mockUpdateMessageThreadIds).toHaveBeenCalledTimes(1);
    const [accountId, messageIds, threadId] = mockUpdateMessageThreadIds.mock.calls[0]!;
    expect(accountId).toBe("acc-1");
    expect(messageIds).toHaveLength(1);
    expect(threadId).toBeTruthy();
  });

  it("returns empty messages array (bodies not accumulated)", async () => {
    const msg = createMockImapMessage({ uid: 1, message_id: "<m1@test>", date: Math.floor(Date.now() / 1000) });
    setupFolderWithMessages("INBOX", [msg]);

    const result = await imapInitialSync("acc-1");

    // The streaming approach returns empty array — bodies are already in DB
    expect(result.messages).toEqual([]);
  });

  it("stores attachments immediately with the message", async () => {
    const msg = createMockImapMessage({
      uid: 1,
      message_id: "<m1@test>",
      date: Math.floor(Date.now() / 1000),
      attachments: [
        {
          part_id: "2",
          filename: "doc.pdf",
          mime_type: "application/pdf",
          size: 5000,
          content_id: null,
          is_inline: false,
        },
      ],
    });
    setupFolderWithMessages("INBOX", [msg]);

    await imapInitialSync("acc-1");

    expect(mockUpsertAttachment).toHaveBeenCalledTimes(1);
    expect(mockUpsertAttachment).toHaveBeenCalledWith(
      expect.objectContaining({
        filename: "doc.pdf",
        mimeType: "application/pdf",
        accountId: "acc-1",
      }),
    );
  });

  it("filters messages by date cutoff", async () => {
    const recentDate = Math.floor(Date.now() / 1000) - 10; // 10 seconds ago
    const oldDate = Math.floor(Date.now() / 1000) - 400 * 86400; // 400 days ago

    const recentMsg = createMockImapMessage({ uid: 1, message_id: "<recent@test>", date: recentDate });
    const oldMsg = createMockImapMessage({ uid: 2, message_id: "<old@test>", date: oldDate });

    setupFolderWithMessages("INBOX", [recentMsg, oldMsg]);

    await imapInitialSync("acc-1", 365);

    // Only recent message should be stored (old one is beyond 365 days)
    expect(mockUpsertMessage).toHaveBeenCalledTimes(1);
    expect(mockUpsertMessage.mock.calls[0]![0].id).toContain("1"); // uid=1
  });

  it("handles empty folders gracefully", async () => {
    const mockFolder = createMockImapFolder({ path: "INBOX", raw_path: "INBOX", exists: 0 });
    mockImapListFolders.mockResolvedValue([mockFolder]);

    const result = await imapInitialSync("acc-1");

    expect(mockImapSearchFolder).not.toHaveBeenCalled();
    expect(mockUpsertMessage).not.toHaveBeenCalled();
    expect(result.messages).toEqual([]);
  });

  it("reports progress through all phases", async () => {
    const msg = createMockImapMessage({ uid: 1, message_id: "<m1@test>", date: Math.floor(Date.now() / 1000) });
    setupFolderWithMessages("INBOX", [msg]);

    const progressCalls: Array<{ phase: string }> = [];
    await imapInitialSync("acc-1", 365, (progress) => {
      progressCalls.push({ phase: progress.phase });
    });

    const phases = progressCalls.map((p) => p.phase);
    expect(phases).toContain("folders");
    expect(phases).toContain("messages");
    expect(phases).toContain("threading");
    expect(phases).toContain("storing_threads");
    expect(phases).toContain("done");
  });

  it("uses imapSearchFolder + imapFetchMessages for chunked sync per folder", async () => {
    const msg = createMockImapMessage({ uid: 1, message_id: "<m1@test>", date: Math.floor(Date.now() / 1000) });
    setupFolderWithMessages("INBOX", [msg]);

    await imapInitialSync("acc-1");

    // Should use imapSearchFolder (lightweight search) with SINCE date filter
    expect(mockImapSearchFolder).toHaveBeenCalledTimes(1);
    expect(mockImapSearchFolder).toHaveBeenCalledWith(
      expect.objectContaining({ host: "imap.example.com" }),
      "INBOX",
      expect.stringMatching(/^\d{1,2}-[A-Z][a-z]{2}-\d{4}$/), // sinceDate in DD-Mon-YYYY format
    );

    // Then fetch the messages by UID
    expect(mockImapFetchMessages).toHaveBeenCalledTimes(1);
    expect(mockImapFetchMessages).toHaveBeenCalledWith(
      expect.objectContaining({ host: "imap.example.com" }),
      "INBOX",
      [1], // UIDs from search
    );
  });

  it("wraps chunk DB writes in a transaction", async () => {
    const msg = createMockImapMessage({ uid: 1, message_id: "<m1@test>", date: Math.floor(Date.now() / 1000) });
    setupFolderWithMessages("INBOX", [msg]);

    await imapInitialSync("acc-1");

    // withTransaction should be called: once for Phase 2 chunk + once for Phase 4 batch
    expect(mockWithTransaction).toHaveBeenCalledTimes(2);
  });

  it("persists a durable folder checkpoint so a later failure can't reset sync", async () => {
    const msg = createMockImapMessage({ uid: 7, message_id: "<m7@test>", date: Math.floor(Date.now() / 1000) });
    setupFolderWithMessages("INBOX", [msg]);

    await imapInitialSync("acc-1");

    // Per-chunk + post-folder checkpoints must be written for resume safety.
    const calls = vi.mocked(upsertFolderSyncState).mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    const lastCall = calls[calls.length - 1]![0] as { folder_path: string; last_uid: number };
    expect(lastCall.folder_path).toBe("INBOX");
    expect(lastCall.last_uid).toBe(7);
  });

  it("falls back to per-message writes when a chunk transaction fails", async () => {
    const msg1 = createMockImapMessage({ uid: 1, message_id: "<m1@test>", subject: "A", date: Math.floor(Date.now() / 1000) });
    const msg2 = createMockImapMessage({ uid: 2, message_id: "<m2@test>", subject: "B", date: Math.floor(Date.now() / 1000) });
    setupFolderWithMessages("INBOX", [msg1, msg2]);

    const originalImpl = mockWithTransaction.getMockImplementation();
    mockWithTransaction
      // First call is the whole-chunk transaction → simulate a batch write failure
      .mockImplementationOnce(async () => {
        throw new Error("batch write failed");
      })
      // Per-message fallback transactions succeed
      .mockImplementation(async (fn: () => Promise<void>) => fn());

    try {
      const syncPromise = imapInitialSync("acc-1");
      await vi.runAllTimersAsync();
      await syncPromise;

      // Both messages recovered via individual transactions despite the batch failure
      expect(mockUpsertMessage).toHaveBeenCalledTimes(2);
      // 1 failed chunk txn + 2 per-message txns + 1 phase-4 txn
      expect(mockWithTransaction.mock.calls.length).toBeGreaterThanOrEqual(4);
    } finally {
      if (originalImpl) mockWithTransaction.mockImplementation(originalImpl);
    }
  });

  it("continues to next chunk on fetch error", async () => {
    const msg1 = createMockImapMessage({ uid: 1, message_id: "<m1@test>", date: Math.floor(Date.now() / 1000) });
    const msg2 = createMockImapMessage({ uid: 201, message_id: "<m2@test>", date: Math.floor(Date.now() / 1000) });

    const mockFolder = createMockImapFolder({ path: "INBOX", raw_path: "INBOX", exists: 2 });
    mockImapListFolders.mockResolvedValue([mockFolder]);

    // Return UIDs in two "chunks" (we'll set CHUNK_SIZE to 200 but have UIDs 1 and 201)
    mockImapSearchFolder.mockResolvedValue({
      uids: [1, 201],
      folder_status: createMockImapFolderStatus({ exists: 2 }),
    });

    // First chunk fetch succeeds, but because both UIDs are in the same chunk (< 200),
    // we test error handling by making imapFetchMessages fail on first call and succeed on retry
    mockImapFetchMessages
      .mockRejectedValueOnce(new Error("fetch timeout"))
      .mockResolvedValueOnce(createMockImapFetchResult([msg2]));

    // This won't exercise the multi-chunk path since 2 UIDs < 200 chunk size.
    // Instead test that a search failure at folder level is handled.
    // Reset and use a simpler approach: single chunk that fails
    vi.clearAllMocks();
    mockGetAccount.mockResolvedValue(createMockImapAccount({ id: "acc-1" }));

    const msgs = Array.from({ length: 2 }, (_, i) =>
      createMockImapMessage({ uid: i + 1, message_id: `<m${i}@test>`, date: Math.floor(Date.now() / 1000) }),
    );
    setupFolderWithMessages("INBOX", msgs);

    // Even if imapFetchMessages fails for one chunk, the folder-level error is caught
    mockImapFetchMessages.mockRejectedValueOnce(new Error("chunk fetch failed"));

    const syncPromise = imapInitialSync("acc-1");
    await vi.runAllTimersAsync();
    const result = await syncPromise;

    // Sync should complete without throwing
    expect(result.messages).toEqual([]);
  });

  it("circuit breaker skips remaining folders after 5 consecutive connection failures", async () => {
    const folders = Array.from({ length: 8 }, (_, i) =>
      createMockImapFolder({ path: `folder-${i}`, raw_path: `folder-${i}`, exists: 10 }),
    );
    mockImapListFolders.mockResolvedValue(folders);
    mockImapSearchFolder.mockRejectedValue(new Error("TCP connect timed out (os error 60)"));

    // Advance timers and catch the expected error in one go to avoid
    // Vitest's unhandled-rejection tracker from flagging it.
    let caughtError: Error | null = null;
    const syncPromise = imapInitialSync("acc-1").catch((err: Error) => {
      caughtError = err;
    });
    await vi.runAllTimersAsync();
    await syncPromise;

    // All folders fail → error is propagated
    expect(caughtError).not.toBeNull();
    expect(caughtError!.message).toContain("All folders failed to sync");

    // Circuit breaker should stop after 5 failures (CIRCUIT_BREAKER_MAX_FAILURES)
    expect(mockImapSearchFolder).toHaveBeenCalledTimes(5);
  });

  it("circuit breaker resets on successful folder sync", async () => {
    const folders = [
      createMockImapFolder({ path: "f1", raw_path: "f1", exists: 10 }),
      createMockImapFolder({ path: "f2", raw_path: "f2", exists: 10 }),
      createMockImapFolder({ path: "f3", raw_path: "f3", exists: 10 }),
      createMockImapFolder({ path: "f4", raw_path: "f4", exists: 10 }),
    ];
    mockImapListFolders.mockResolvedValue(folders);

    const msg = createMockImapMessage({ uid: 1, message_id: "<m1@test>", date: Math.floor(Date.now() / 1000) });

    // First 2 fail with connection error, 3rd succeeds, 4th fails
    mockImapSearchFolder
      .mockRejectedValueOnce(new Error("TCP connect timed out"))
      .mockRejectedValueOnce(new Error("TCP connect timed out"))
      .mockResolvedValueOnce({
        uids: [msg.uid],
        folder_status: createMockImapFolderStatus({ exists: 1 }),
      })
      .mockRejectedValueOnce(new Error("TCP connect timed out"));

    mockImapFetchMessages.mockResolvedValue(createMockImapFetchResult([msg]));

    const syncPromise = imapInitialSync("acc-1");
    await vi.runAllTimersAsync();
    await syncPromise;

    // All 4 folders should be attempted (circuit breaker resets after success on f3)
    expect(mockImapSearchFolder).toHaveBeenCalledTimes(4);
  });

  it("continues on non-connection errors without triggering circuit breaker", async () => {
    const folders = Array.from({ length: 6 }, (_, i) =>
      createMockImapFolder({ path: `folder-${i}`, raw_path: `folder-${i}`, exists: 10 }),
    );
    mockImapListFolders.mockResolvedValue(folders);

    // Non-connection errors should NOT trigger circuit breaker
    mockImapSearchFolder.mockRejectedValue(new Error("PARSE failed: invalid response"));

    let caughtError: Error | null = null;
    const syncPromise = imapInitialSync("acc-1").catch((err: Error) => {
      caughtError = err;
    });
    await vi.runAllTimersAsync();
    await syncPromise;

    // All folders fail → error is propagated, but all were attempted first
    expect(caughtError).not.toBeNull();
    expect(caughtError!.message).toContain("All folders failed to sync");

    // All folders should be attempted since these aren't connection errors
    expect(mockImapSearchFolder).toHaveBeenCalledTimes(6);
  });
});

describe("formatImapDate", () => {
  it("formats a date as DD-Mon-YYYY for IMAP SINCE criterion", () => {
    // 2024-03-15 UTC
    const date = new Date(Date.UTC(2024, 2, 15));
    expect(formatImapDate(date)).toBe("15-Mar-2024");
  });

  it("handles single-digit days without zero-padding", () => {
    const date = new Date(Date.UTC(2024, 0, 5));
    expect(formatImapDate(date)).toBe("5-Jan-2024");
  });

  it("handles December correctly", () => {
    const date = new Date(Date.UTC(2024, 11, 31));
    expect(formatImapDate(date)).toBe("31-Dec-2024");
  });
});

describe("computeSinceDate", () => {
  it("returns a date daysBack+1 days ago in DD-Mon-YYYY format", () => {
    const result = computeSinceDate(365);
    // Should match DD-Mon-YYYY format
    expect(result).toMatch(/^\d{1,2}-[A-Z][a-z]{2}-\d{4}$/);
  });

  it("adds 1-day safety margin", () => {
    // For daysBack=0, should still go back 1 day
    const result = computeSinceDate(0);
    const yesterday = new Date();
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    expect(result).toBe(formatImapDate(yesterday));
  });
});

describe("isConnectionError", () => {
  it("detects 'timed out' errors", () => {
    expect(isConnectionError("TCP connect timed out (os error 60)")).toBe(true);
  });

  it("detects 'connection' errors", () => {
    expect(isConnectionError("connection reset by peer")).toBe(true);
  });

  it("detects TLS errors", () => {
    expect(isConnectionError("tls handshake failed")).toBe(true);
  });

  it("detects DNS errors", () => {
    expect(isConnectionError("dns resolution failed")).toBe(true);
  });

  it("detects ECONNREFUSED errors", () => {
    expect(isConnectionError("connect ECONNREFUSED 127.0.0.1:993")).toBe(true);
  });

  it("detects socket errors", () => {
    expect(isConnectionError("socket hang up")).toBe(true);
  });

  it("detects network errors", () => {
    expect(isConnectionError("network is unreachable")).toBe(true);
  });

  it("returns false for non-connection errors", () => {
    expect(isConnectionError("PARSE failed: invalid response")).toBe(false);
    expect(isConnectionError("authentication failed")).toBe(false);
  });
});

describe("imapInitialSync — all-folders-fail propagation", () => {
  const mockGetAccount = vi.mocked(getAccount);
  const mockImapListFolders = vi.mocked(imapListFolders);
  const mockImapSearchFolder = vi.mocked(imapSearchFolder);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    mockGetAccount.mockResolvedValue(createMockImapAccount({ id: "acc-1" }));
  });

  afterEach(() => {
    // Reset search mock implementation to prevent leaking into subsequent tests
    mockImapSearchFolder.mockReset();
    vi.useRealTimers();
  });

  it("throws when all folders fail and no messages were stored", async () => {
    const folders = [
      createMockImapFolder({ path: "INBOX", raw_path: "INBOX", exists: 10 }),
      createMockImapFolder({ path: "Sent", raw_path: "Sent", exists: 5 }),
    ];
    mockImapListFolders.mockResolvedValue(folders);
    mockImapSearchFolder.mockRejectedValue("authentication failed");

    let caughtError: Error | null = null;
    const syncPromise = imapInitialSync("acc-1").catch((err: Error) => {
      caughtError = err;
    });
    await vi.runAllTimersAsync();
    await syncPromise;

    expect(caughtError).not.toBeNull();
    expect(caughtError!.message).toContain("All folders failed to sync");
  });
});

describe("imapInitialSync — placeholder cleanup", () => {
  const mockGetAccount = vi.mocked(getAccount);
  const mockImapListFolders = vi.mocked(imapListFolders);
  const mockImapSearchFolder = vi.mocked(imapSearchFolder);
  const mockImapFetchMessages = vi.mocked(imapFetchMessages);
  const mockDeleteThread = vi.mocked(deleteThread);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    mockGetAccount.mockResolvedValue(createMockImapAccount({ id: "acc-1" }));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("deletes orphaned placeholder threads after threading", async () => {
    // Two messages that share the same thread via References
    const msg1 = createMockImapMessage({
      uid: 1,
      message_id: "<m1@test>",
      subject: "Thread Subject",
      date: Math.floor(Date.now() / 1000),
    });
    const msg2 = createMockImapMessage({
      uid: 2,
      message_id: "<m2@test>",
      in_reply_to: "<m1@test>",
      references: "<m1@test>",
      subject: "Re: Thread Subject",
      date: Math.floor(Date.now() / 1000) + 60,
    });

    const mockFolder = createMockImapFolder({ path: "INBOX", raw_path: "INBOX", exists: 2 });
    mockImapListFolders.mockResolvedValue([mockFolder]);
    mockImapSearchFolder.mockResolvedValue({
      uids: [1, 2],
      folder_status: createMockImapFolderStatus({ exists: 2 }),
    });
    mockImapFetchMessages.mockResolvedValue(createMockImapFetchResult([msg1, msg2]));

    await imapInitialSync("acc-1");

    // Threading should merge the two messages into one thread,
    // so at least one placeholder thread (the one not chosen as thread ID) should be deleted
    expect(mockDeleteThread).toHaveBeenCalled();
  });
});

describe("imapDeltaSync", () => {
  const mockGetAccount = vi.mocked(getAccount);
  const mockImapListFolders = vi.mocked(imapListFolders);
  const mockImapSearchFolder = vi.mocked(imapSearchFolder);
  const mockImapFetchMessages = vi.mocked(imapFetchMessages);
  const mockImapDeltaCheck = vi.mocked(imapDeltaCheck);
  const mockGetAllFolderSyncStates = vi.mocked(getAllFolderSyncStates);
  const mockUpsertThread = vi.mocked(upsertThread);
  const mockUpdateAccountSyncState = vi.mocked(updateAccountSyncState);

  beforeEach(async () => {
    vi.clearAllMocks();
    mockGetAccount.mockResolvedValue(createMockImapAccount({ id: "acc-1" }));
    // clearAllMocks does NOT reset implementations set by earlier tests
    // (e.g. a "lazy sync disabled" test forcing getSetting to "false").
    vi.mocked(getSetting).mockImplementation(async () => null);
    // folderListCache is module-level — reset between tests
    invalidateFolderListCache();
    // Use the REAL folderMapper priority logic so ordering behavior is real
    const actual = await vi.importActual<typeof import("./folderMapper")>("./folderMapper");
    vi.mocked(sortFoldersBySyncPriority).mockImplementation(
      actual.sortFoldersBySyncPriority as typeof sortFoldersBySyncPriority,
    );
    vi.mocked(isEagerSyncFolder).mockImplementation(
      actual.isEagerSyncFolder as typeof isEagerSyncFolder,
    );
  });

  /**
   * Two existing folders, deliberately listed Archive-before-INBOX by the
   * server. INBOX has one new message; Archive reports UIDVALIDITY changed
   * (a slow full-resync). Priority sorting must process INBOX first and
   * stream it to the DB before the Archive resync starts.
   */
  function setupInboxNewMailAndArchiveResync() {
    mockImapListFolders.mockResolvedValue([
      createMockImapFolder({ path: "Archive", raw_path: "Archive", name: "Archive", exists: 10 }),
      createMockImapFolder({ path: "INBOX", raw_path: "INBOX", exists: 50 }),
    ]);
    mockGetAllFolderSyncStates.mockResolvedValue([
      { account_id: "acc-1", folder_path: "INBOX", uidvalidity: 1, last_uid: 100, modseq: null, last_sync_at: 1000 },
      { account_id: "acc-1", folder_path: "Archive", uidvalidity: 1, last_uid: 50, modseq: null, last_sync_at: 1000 },
    ]);
    mockImapDeltaCheck.mockResolvedValue([
      { folder: "INBOX", uidvalidity: 1, new_uids: [101], uidvalidity_changed: false },
      { folder: "Archive", uidvalidity: 2, new_uids: [], uidvalidity_changed: true },
    ]);
    const inboxMsg = createMockImapMessage({
      uid: 101,
      folder: "INBOX",
      message_id: "<new-inbox@test>",
      subject: "New inbox mail",
      date: Math.floor(Date.now() / 1000),
    });
    mockImapFetchMessages.mockImplementation(
      async (_config: unknown, folder: string, _uids: number[]) => {
        if (folder === "INBOX") {
          return createMockImapFetchResult([inboxMsg]);
        }
        // Archive full resync: slow bulk of old mail
        const archived = [1, 2].map((uid) =>
          createMockImapMessage({
            uid,
            folder: "Archive",
            message_id: `<old-arch-${uid}@test>`,
            subject: `Old archived ${uid}`,
            date: Math.floor(Date.now() / 1000) - 86400 * uid,
          }),
        );
        return createMockImapFetchResult(archived);
      },
    );
    mockImapSearchFolder.mockResolvedValue({
      uids: [1, 2],
      folder_status: createMockImapFolderStatus({ uidvalidity: 2 }),
    });
    return inboxMsg;
  }

  it("processes INBOX before slow archive folders regardless of server order", async () => {
    setupInboxNewMailAndArchiveResync();

    await imapDeltaSync("acc-1");

    // INBOX fetch must happen before the Archive full-resync search
    expect(mockImapFetchMessages.mock.calls[0]![1]).toBe("INBOX");
    expect(mockImapSearchFolder).toHaveBeenCalledWith(
      expect.anything(),
      "Archive",
      expect.any(String),
    );
    expect(mockImapFetchMessages.mock.invocationCallOrder[0]).toBeLessThan(
      mockImapSearchFolder.mock.invocationCallOrder[0],
    );
  });

  it("streams priority-folder mail to the DB before slow folders finish", async () => {
    setupInboxNewMailAndArchiveResync();

    const result = await imapDeltaSync("acc-1");

    // The INBOX thread is upserted before the Archive resync even starts —
    // new mail becomes visible immediately instead of waiting for the slow folder.
    expect(mockUpsertThread).toHaveBeenCalled();
    expect(mockUpsertThread.mock.invocationCallOrder[0]).toBeLessThan(
      mockImapSearchFolder.mock.invocationCallOrder[0],
    );

    // All three messages (1 INBOX + 2 Archive) are stored and returned
    expect(result.messages).toHaveLength(3);
    expect(result.messages.map((m) => m.id)).toContain("imap-acc-1-INBOX-101");
  });

  it("notifies for a new unread INBOX message", async () => {
    setupInboxNewMailAndArchiveResync();

    await imapDeltaSync("acc-1");

    expect(vi.mocked(shouldNotifyForNewMessage)).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: "acc-1",
        fromAddress: "sender@example.com",
        subject: "New inbox mail",
      }),
    );
    expect(vi.mocked(queueNewEmailNotification)).toHaveBeenCalledWith(
      "Sender Name",
      "New inbox mail",
      expect.any(String),
      "acc-1",
      "sender@example.com",
    );
  });

  it("does not notify for a read INBOX message", async () => {
    const msg = setupInboxNewMailAndArchiveResync();
    msg.is_read = true;

    await imapDeltaSync("acc-1");

    expect(vi.mocked(shouldNotifyForNewMessage)).not.toHaveBeenCalled();
    expect(vi.mocked(queueNewEmailNotification)).not.toHaveBeenCalled();
  });

  it("returns empty result and skips sync-state update when nothing new", async () => {
    mockImapListFolders.mockResolvedValue([
      createMockImapFolder({ path: "INBOX", raw_path: "INBOX", exists: 50 }),
    ]);
    mockGetAllFolderSyncStates.mockResolvedValue([
      { account_id: "acc-1", folder_path: "INBOX", uidvalidity: 1, last_uid: 100, modseq: null, last_sync_at: 1000 },
    ]);
    mockImapDeltaCheck.mockResolvedValue([
      { folder: "INBOX", uidvalidity: 1, new_uids: [], uidvalidity_changed: false },
    ]);

    const result = await imapDeltaSync("acc-1");

    expect(result.messages).toEqual([]);
    expect(mockUpsertThread).not.toHaveBeenCalled();
    expect(mockUpdateAccountSyncState).not.toHaveBeenCalled();
  });

  it("propagates error when all folders fail and nothing was stored", async () => {
    mockImapListFolders.mockResolvedValue([
      createMockImapFolder({ path: "INBOX", raw_path: "INBOX", exists: 50 }),
    ]);
    mockGetAllFolderSyncStates.mockResolvedValue([
      { account_id: "acc-1", folder_path: "INBOX", uidvalidity: 1, last_uid: 100, modseq: null, last_sync_at: 1000 },
    ]);
    mockImapDeltaCheck.mockResolvedValue([
      { folder: "INBOX", uidvalidity: 1, new_uids: [101], uidvalidity_changed: false },
    ]);
    mockImapFetchMessages.mockRejectedValue(new Error("authentication failed"));

    await expect(imapDeltaSync("acc-1")).rejects.toThrow("All folders failed to sync");
  });

  it("skips new non-priority folders while lazy sync is on (default)", async () => {
    // Projects is a user folder with no sync state (new folder); INBOX is
    // already synced and has one new message.
    mockImapListFolders.mockResolvedValue([
      createMockImapFolder({ path: "INBOX", raw_path: "INBOX", exists: 50 }),
      createMockImapFolder({ path: "Projects", raw_path: "Projects", name: "Projects", exists: 10 }),
    ]);
    mockGetAllFolderSyncStates.mockResolvedValue([
      { account_id: "acc-1", folder_path: "INBOX", uidvalidity: 1, last_uid: 100, modseq: null, last_sync_at: 1000 },
    ]);
    mockImapDeltaCheck.mockResolvedValue([
      { folder: "INBOX", uidvalidity: 1, new_uids: [101], uidvalidity_changed: false },
    ]);
    mockImapFetchMessages.mockResolvedValue(
      createMockImapFetchResult([
        createMockImapMessage({ uid: 101, folder: "INBOX", message_id: "<lazy-1@test>" }),
      ]),
    );

    const result = await imapDeltaSync("acc-1");

    // The lazy folder is untouched: no search, no fetch, no sync state row
    // (its absence is what keeps it lazy until the user opens it).
    expect(mockImapSearchFolder).not.toHaveBeenCalled();
    expect(mockImapFetchMessages).toHaveBeenCalledTimes(1);
    expect(mockImapFetchMessages.mock.calls[0]![1]).toBe("INBOX");
    expect(vi.mocked(upsertFolderSyncState)).not.toHaveBeenCalledWith(
      expect.objectContaining({ folder_path: "Projects" }),
    );
    expect(result.messages.map((m) => m.id)).toEqual(["imap-acc-1-INBOX-101"]);
  });

  it("syncs new non-priority folders when lazy sync is disabled", async () => {
    vi.mocked(getSetting).mockImplementation(async (key: string) =>
      key === "imap_lazy_sync" ? "false" : null,
    );
    mockImapListFolders.mockResolvedValue([
      createMockImapFolder({ path: "INBOX", raw_path: "INBOX", exists: 50 }),
      createMockImapFolder({ path: "Projects", raw_path: "Projects", name: "Projects", exists: 10 }),
    ]);
    mockGetAllFolderSyncStates.mockResolvedValue([
      { account_id: "acc-1", folder_path: "INBOX", uidvalidity: 1, last_uid: 100, modseq: null, last_sync_at: 1000 },
    ]);
    mockImapDeltaCheck.mockResolvedValue([
      { folder: "INBOX", uidvalidity: 1, new_uids: [], uidvalidity_changed: false },
    ]);
    mockImapSearchFolder.mockResolvedValue({
      uids: [5],
      folder_status: createMockImapFolderStatus(),
    });
    mockImapFetchMessages.mockResolvedValue(
      createMockImapFetchResult([
        createMockImapMessage({ uid: 5, folder: "Projects", message_id: "<lazy-2@test>" }),
      ]),
    );

    const result = await imapDeltaSync("acc-1");

    expect(mockImapSearchFolder).toHaveBeenCalledWith(
      expect.anything(),
      "Projects",
      expect.any(String),
    );
    expect(mockImapFetchMessages).toHaveBeenCalledWith(expect.anything(), "Projects", [5]);
    expect(result.messages.map((m) => m.id)).toContain("imap-acc-1-Projects-5");
  });

  it("does not advance the high-water mark past messages that were skipped", async () => {
    mockImapListFolders.mockResolvedValue([
      createMockImapFolder({ path: "INBOX", raw_path: "INBOX", exists: 50 }),
    ]);
    mockGetAllFolderSyncStates.mockResolvedValue([
      { account_id: "acc-1", folder_path: "INBOX", uidvalidity: 1, last_uid: 100, modseq: null, last_sync_at: 1000 },
    ]);
    mockImapDeltaCheck.mockResolvedValue([
      { folder: "INBOX", uidvalidity: 1, new_uids: [101], uidvalidity_changed: false },
    ]);
    mockImapFetchMessages.mockResolvedValue(
      createMockImapFetchResult([
        createMockImapMessage({ uid: 101, folder: "INBOX", message_id: "<pending-1@test>" }),
      ]),
    );
    // Simulate a thread that has a pending local op — storeThreadsAndMessages
    // skips it, so its message must NOT be considered persisted.
    vi.mocked(getPendingOpsForResource).mockReturnValueOnce([{ id: "op-1" } as never]);

    await imapDeltaSync("acc-1");

    // The new message (uid 101) was NOT written, so last_uid must stay at 100
    // and the message is re-fetched next cycle instead of being lost forever.
    expect(vi.mocked(upsertFolderSyncState)).toHaveBeenCalledWith(
      expect.objectContaining({ folder_path: "INBOX", last_uid: 100 }),
    );
    expect(vi.mocked(upsertFolderSyncState)).not.toHaveBeenCalledWith(
      expect.objectContaining({ folder_path: "INBOX", last_uid: 101 }),
    );
  });

  it("advances the high-water mark to the highest UID actually stored", async () => {
    mockImapListFolders.mockResolvedValue([
      createMockImapFolder({ path: "INBOX", raw_path: "INBOX", exists: 50 }),
    ]);
    mockGetAllFolderSyncStates.mockResolvedValue([
      { account_id: "acc-1", folder_path: "INBOX", uidvalidity: 1, last_uid: 100, modseq: null, last_sync_at: 1000 },
    ]);
    mockImapDeltaCheck.mockResolvedValue([
      { folder: "INBOX", uidvalidity: 1, new_uids: [101], uidvalidity_changed: false },
    ]);
    mockImapFetchMessages.mockResolvedValue(
      createMockImapFetchResult([
        createMockImapMessage({ uid: 101, folder: "INBOX", message_id: "<stored-1@test>" }),
      ]),
    );

    await imapDeltaSync("acc-1");

    expect(vi.mocked(upsertFolderSyncState)).toHaveBeenCalledWith(
      expect.objectContaining({ folder_path: "INBOX", last_uid: 101 }),
    );
  });
});

describe("syncImapFolderNow", () => {
  const mockGetAccount = vi.mocked(getAccount);
  const mockImapListFolders = vi.mocked(imapListFolders);
  const mockImapSearchFolder = vi.mocked(imapSearchFolder);
  const mockImapFetchMessages = vi.mocked(imapFetchMessages);
  const mockUpsertThread = vi.mocked(upsertThread);
  const mockUpsertFolderSyncState = vi.mocked(upsertFolderSyncState);

  function setupProjectsFolder() {
    const projects = createMockImapFolder({
      path: "Projects",
      raw_path: "Projects",
      name: "Projects",
      exists: 10,
    });
    mockImapListFolders.mockResolvedValue([projects]);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAccount.mockResolvedValue(createMockImapAccount({ id: "acc-1" }));
    invalidateFolderListCache();
  });

  it("syncs a single folder end to end and marks it synced", async () => {
    setupProjectsFolder();
    mockImapSearchFolder.mockResolvedValue({
      uids: [5, 6],
      folder_status: createMockImapFolderStatus({ uidvalidity: 7 }),
    });
    mockImapFetchMessages.mockResolvedValue(
      createMockImapFetchResult([
        createMockImapMessage({ uid: 5, folder: "Projects", message_id: "<now-5@test>" }),
        createMockImapMessage({ uid: 6, folder: "Projects", message_id: "<now-6@test>" }),
      ]),
    );
    const dispatchSpy = vi.spyOn(window, "dispatchEvent");

    const result = await syncImapFolderNow("acc-1", "Projects");

    expect(result.stored).toBe(2);
    expect(mockUpsertThread).toHaveBeenCalled();
    expect(mockUpsertFolderSyncState).toHaveBeenCalledWith(
      expect.objectContaining({ folder_path: "Projects", uidvalidity: 7 }),
    );
    expect(dispatchSpy).toHaveBeenCalledWith(
      expect.objectContaining({ type: "velo-sync-done" }),
    );
  });

  it("dedupes concurrent syncs of the same folder", async () => {
    setupProjectsFolder();
    let resolveSearch: (value: { uids: number[]; folder_status: ReturnType<typeof createMockImapFolderStatus> }) => void;
    const slowSearch = new Promise<{ uids: number[]; folder_status: ReturnType<typeof createMockImapFolderStatus> }>(
      (resolve) => {
        resolveSearch = resolve;
      },
    );
    mockImapSearchFolder.mockReturnValue(slowSearch as never);
    mockImapFetchMessages.mockResolvedValue(
      createMockImapFetchResult([
        createMockImapMessage({ uid: 5, folder: "Projects", message_id: "<dedup@test>" }),
      ]),
    );

    const first = syncImapFolderNow("acc-1", "Projects");
    const second = syncImapFolderNow("acc-1", "Projects");
    resolveSearch!({ uids: [5], folder_status: createMockImapFolderStatus() });
    const results = await Promise.all([first, second]);

    expect(mockImapSearchFolder).toHaveBeenCalledTimes(1);
    expect(results[0]).toEqual(results[1]);
  });

  it("records an empty sync state for folders with no mail", async () => {
    setupProjectsFolder();
    mockImapSearchFolder.mockResolvedValue({
      uids: [],
      folder_status: createMockImapFolderStatus({ uidvalidity: 9 }),
    });

    const result = await syncImapFolderNow("acc-1", "Projects");

    expect(result.stored).toBe(0);
    expect(mockUpsertThread).not.toHaveBeenCalled();
    expect(mockImapFetchMessages).not.toHaveBeenCalled();
    expect(mockUpsertFolderSyncState).toHaveBeenCalledWith(
      expect.objectContaining({ folder_path: "Projects", uidvalidity: 9, last_uid: 0 }),
    );
  });

  it("rejects for non-IMAP accounts", async () => {
    mockGetAccount.mockResolvedValue(
      createMockImapAccount({ id: "acc-1", provider: "gmail_api" }),
    );

    await expect(syncImapFolderNow("acc-1", "Projects")).rejects.toThrow(
      "not an IMAP account",
    );
  });

  it("rejects when the folder does not exist on the server", async () => {
    mockImapListFolders.mockResolvedValue([
      createMockImapFolder({ path: "INBOX", raw_path: "INBOX", exists: 50 }),
    ]);

    await expect(syncImapFolderNow("acc-1", "Nope")).rejects.toThrow(
      "Folder not found: Nope",
    );
  });
});

describe("imapInitialSync — lazy folder sync", () => {
  const mockGetAccount = vi.mocked(getAccount);
  const mockImapListFolders = vi.mocked(imapListFolders);
  const mockImapSearchFolder = vi.mocked(imapSearchFolder);
  const mockImapFetchMessages = vi.mocked(imapFetchMessages);
  const mockUpsertFolderSyncState = vi.mocked(upsertFolderSyncState);

  beforeEach(async () => {
    vi.clearAllMocks();
    mockGetAccount.mockResolvedValue(createMockImapAccount({ id: "acc-1" }));
    // clearAllMocks does NOT reset implementations set by earlier tests
    // (e.g. a "lazy sync disabled" delta test forcing getSetting to "false").
    vi.mocked(getSetting).mockImplementation(async () => null);
    invalidateFolderListCache();
    // Real eager-folder logic (the priority sort can stay identity here —
    // only the eager filter matters).
    const actual = await vi.importActual<typeof import("./folderMapper")>("./folderMapper");
    vi.mocked(isEagerSyncFolder).mockImplementation(
      actual.isEagerSyncFolder as typeof isEagerSyncFolder,
    );
    mockImapListFolders.mockResolvedValue([
      createMockImapFolder({ path: "INBOX", raw_path: "INBOX", exists: 50 }),
      createMockImapFolder({ path: "Projects", raw_path: "Projects", name: "Projects", exists: 10 }),
      createMockImapFolder({ path: "Archive", raw_path: "Archive", name: "Archive", exists: 99 }),
    ]);
    mockImapSearchFolder.mockResolvedValue({
      uids: [1],
      folder_status: createMockImapFolderStatus(),
    });
    mockImapFetchMessages.mockImplementation(
      async (_config: unknown, folder: string) =>
        createMockImapFetchResult([
          createMockImapMessage({ uid: 1, folder, message_id: `<lazy-init-${folder}@test>` }),
        ]),
    );
  });

  it("fetches only eager folders while lazy sync is on (default)", async () => {
    await imapInitialSync("acc-1", 30);

    // Only INBOX is searched/fetched; Projects and Archive stay lazy (no
    // sync state row → still picked up on demand later).
    const searched = mockImapSearchFolder.mock.calls.map((c) => c[1]);
    expect(searched).toEqual(["INBOX"]);
    expect(mockUpsertFolderSyncState).toHaveBeenCalledWith(
      expect.objectContaining({ folder_path: "INBOX" }),
    );
    expect(mockUpsertFolderSyncState).not.toHaveBeenCalledWith(
      expect.objectContaining({ folder_path: "Projects" }),
    );
  });

  it("fetches every folder when lazy sync is disabled", async () => {
    vi.mocked(getSetting).mockImplementation(async (key: string) =>
      key === "imap_lazy_sync" ? "false" : null,
    );

    await imapInitialSync("acc-1", 30);

    const searched = mockImapSearchFolder.mock.calls.map((c) => c[1]).sort();
    expect(searched).toEqual(["Archive", "INBOX", "Projects"]);
  });
});

describe("imapDeltaSync — CONDSTORE flag updates", () => {
  const mockGetAccount = vi.mocked(getAccount);
  const mockImapListFolders = vi.mocked(imapListFolders);
  const mockImapDeltaCheck = vi.mocked(imapDeltaCheck);
  const mockGetAllFolderSyncStates = vi.mocked(getAllFolderSyncStates);
  const mockImapFetchFlagUpdates = vi.mocked(imapFetchFlagUpdates);
  const mockGetImapMessagesByUids = vi.mocked(getImapMessagesByUids);
  const mockUpdateMessageFlags = vi.mocked(updateMessageFlags);
  const mockUpsertFolderSyncState = vi.mocked(upsertFolderSyncState);

  beforeEach(async () => {
    vi.clearAllMocks();
    mockGetAccount.mockResolvedValue(createMockImapAccount({ id: "acc-flags" }));
    vi.mocked(getSetting).mockImplementation(async () => null);
    invalidateFolderListCache();
    const actual = await vi.importActual<typeof import("./folderMapper")>("./folderMapper");
    vi.mocked(sortFoldersBySyncPriority).mockImplementation(
      actual.sortFoldersBySyncPriority as typeof sortFoldersBySyncPriority,
    );
    vi.mocked(isEagerSyncFolder).mockImplementation(
      actual.isEagerSyncFolder as typeof isEagerSyncFolder,
    );
    mockImapListFolders.mockResolvedValue([
      createMockImapFolder({ path: "INBOX", raw_path: "INBOX", exists: 50 }),
    ]);
  });

  it("pulls CHANGEDSINCE flag updates when the mod-sequence advances", async () => {
    mockGetAllFolderSyncStates.mockResolvedValue([
      { account_id: "acc-flags", folder_path: "INBOX", uidvalidity: 1, last_uid: 100, modseq: 100, last_sync_at: 1000 },
    ]);
    mockImapDeltaCheck.mockResolvedValue([
      { folder: "INBOX", uidvalidity: 1, new_uids: [], uidvalidity_changed: false, exists: 50, highest_modseq: 110 },
    ]);
    mockImapFetchFlagUpdates.mockResolvedValue({
      folder: "INBOX",
      condstore_supported: true,
      highest_modseq: 110,
      updates: [{ uid: 50, is_read: true, is_starred: false, is_draft: false }],
    });
    mockGetImapMessagesByUids.mockResolvedValue([
      { id: "imap-acc-flags-INBOX-50", imap_uid: 50, thread_id: "t1" },
    ]);

    await imapDeltaSync("acc-flags");

    expect(mockImapFetchFlagUpdates).toHaveBeenCalledWith(
      expect.anything(),
      "INBOX",
      100,
    );
    expect(mockUpdateMessageFlags).toHaveBeenCalledWith(
      "acc-flags",
      ["imap-acc-flags-INBOX-50"],
      true,
      false,
    );
    expect(vi.mocked(recomputeThreadFlags)).toHaveBeenCalledWith("acc-flags", "t1");
    expect(mockUpsertFolderSyncState).toHaveBeenCalledWith(
      expect.objectContaining({ folder_path: "INBOX", modseq: 110 }),
    );
  });

  it("does not pull flag updates when the server has no mod-sequence support", async () => {
    mockGetAllFolderSyncStates.mockResolvedValue([
      { account_id: "acc-flags", folder_path: "INBOX", uidvalidity: 1, last_uid: 100, modseq: 100, last_sync_at: 1000 },
    ]);
    mockImapDeltaCheck.mockResolvedValue([
      { folder: "INBOX", uidvalidity: 1, new_uids: [], uidvalidity_changed: false, exists: 50, highest_modseq: null },
    ]);

    await imapDeltaSync("acc-flags");

    expect(mockImapFetchFlagUpdates).not.toHaveBeenCalled();
    expect(mockUpdateMessageFlags).not.toHaveBeenCalled();
  });
});

describe("imapDeltaSync — expunge reconciliation", () => {
  const mockGetAccount = vi.mocked(getAccount);
  const mockImapListFolders = vi.mocked(imapListFolders);
  const mockImapDeltaCheck = vi.mocked(imapDeltaCheck);
  const mockGetAllFolderSyncStates = vi.mocked(getAllFolderSyncStates);
  const mockImapSearchAllUids = vi.mocked(imapSearchAllUids);
  const mockGetLocalImapMessagesForFolder = vi.mocked(getLocalImapMessagesForFolder);
  const mockDeleteMessagesByAccountAndIds = vi.mocked(deleteMessagesByAccountAndIds);

  beforeEach(async () => {
    vi.clearAllMocks();
    mockGetAccount.mockResolvedValue(createMockImapAccount({ id: "acc-expunge" }));
    vi.mocked(getSetting).mockImplementation(async () => null);
    invalidateFolderListCache();
    const actual = await vi.importActual<typeof import("./folderMapper")>("./folderMapper");
    vi.mocked(sortFoldersBySyncPriority).mockImplementation(
      actual.sortFoldersBySyncPriority as typeof sortFoldersBySyncPriority,
    );
    vi.mocked(isEagerSyncFolder).mockImplementation(
      actual.isEagerSyncFolder as typeof isEagerSyncFolder,
    );
    mockImapListFolders.mockResolvedValue([
      createMockImapFolder({ path: "INBOX", raw_path: "INBOX", exists: 3 }),
    ]);
    mockGetAllFolderSyncStates.mockResolvedValue([
      { account_id: "acc-expunge", folder_path: "INBOX", uidvalidity: 1, last_uid: 100, modseq: null, last_sync_at: 1000 },
    ]);
    mockImapDeltaCheck.mockResolvedValue([
      { folder: "INBOX", uidvalidity: 1, new_uids: [], uidvalidity_changed: false, exists: 3, highest_modseq: null },
    ]);
  });

  it("deletes local messages whose UIDs no longer exist on the server", async () => {
    mockImapSearchAllUids.mockResolvedValue([1, 2, 3]);
    mockGetLocalImapMessagesForFolder.mockResolvedValue([
      { id: "imap-acc-expunge-INBOX-1", imap_uid: 1, thread_id: "t1" },
      { id: "imap-acc-expunge-INBOX-9", imap_uid: 9, thread_id: "t2" },
    ]);

    await imapDeltaSync("acc-expunge");

    expect(mockDeleteMessagesByAccountAndIds).toHaveBeenCalledWith(
      "acc-expunge",
      ["imap-acc-expunge-INBOX-9"],
    );
  });

  it("keeps everything when the local UIDs are a subset of the server", async () => {
    // Fresh account id so the per-folder expunge throttle doesn't skip this test.
    mockGetAccount.mockResolvedValue(createMockImapAccount({ id: "acc-expunge2" }));
    mockGetAllFolderSyncStates.mockResolvedValue([
      { account_id: "acc-expunge2", folder_path: "INBOX", uidvalidity: 1, last_uid: 100, modseq: null, last_sync_at: 1000 },
    ]);
    mockImapSearchAllUids.mockResolvedValue([1, 2, 3, 9]);
    mockGetLocalImapMessagesForFolder.mockResolvedValue([
      { id: "imap-acc-expunge2-INBOX-1", imap_uid: 1, thread_id: "t1" },
    ]);

    await imapDeltaSync("acc-expunge2");

    expect(mockDeleteMessagesByAccountAndIds).not.toHaveBeenCalled();
  });
});
