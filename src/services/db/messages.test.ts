import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@/services/db/connection", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/db/connection")>();
  return {
    ...actual,
    getDb: vi.fn(),
  };
});

import { getDb } from "@/services/db/connection";
import {
  deleteAllMessagesForAccount,
  deleteMessagesByAccountAndIds,
  updateMessageThreadIds,
} from "./messages";
import { createMockDb } from "@/test/mocks";

const mockDb = createMockDb();

describe("messages service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getDb).mockResolvedValue(mockDb as unknown as Awaited<ReturnType<typeof getDb>>);
  });

  describe("deleteAllMessagesForAccount", () => {
    it("deletes all messages for the given account", async () => {
      await deleteAllMessagesForAccount("acc-1");

      expect(mockDb.execute).toHaveBeenCalledWith(
        "DELETE FROM messages WHERE account_id = $1",
        ["acc-1"],
      );
    });
  });

  describe("deleteMessagesByAccountAndIds", () => {
    it("deletes attachments first, then messages, for a small batch", async () => {
      await deleteMessagesByAccountAndIds("acc-1", ["msg-1", "msg-2"]);

      expect(mockDb.execute).toHaveBeenCalledTimes(2);
      expect(mockDb.execute).toHaveBeenNthCalledWith(
        1,
        "DELETE FROM attachments WHERE account_id = $1 AND message_id IN ($2, $3)",
        ["acc-1", "msg-1", "msg-2"],
      );
      expect(mockDb.execute).toHaveBeenNthCalledWith(
        2,
        "DELETE FROM messages WHERE account_id = $1 AND id IN ($2, $3)",
        ["acc-1", "msg-1", "msg-2"],
      );
    });

    it("handles empty message list without calling db", async () => {
      await deleteMessagesByAccountAndIds("acc-1", []);

      expect(mockDb.execute).not.toHaveBeenCalled();
    });

    it("chunks large batches (500 per chunk, attachments + messages per chunk)", async () => {
      const messageIds = Array.from({ length: 1200 }, (_, i) => `msg-${i}`);
      await deleteMessagesByAccountAndIds("acc-1", messageIds);

      // 3 chunks × 2 statements (attachments then messages)
      expect(mockDb.execute).toHaveBeenCalledTimes(6);

      // First statement: attachments for the first chunk
      const firstCall = mockDb.execute.mock.calls[0]!;
      expect(firstCall[0]).toContain("DELETE FROM attachments");
      expect(firstCall[1]).toHaveLength(501); // accountId + 500 IDs

      // Second statement: messages for the first chunk
      const secondCall = mockDb.execute.mock.calls[1]!;
      expect(secondCall[0]).toContain("DELETE FROM messages");
      expect(secondCall[1]).toHaveLength(501);

      // Last chunk: 200 IDs
      const lastCall = mockDb.execute.mock.calls[5]!;
      expect(lastCall[0]).toContain("DELETE FROM messages");
      expect(lastCall[1]).toHaveLength(201);
    });

    it("handles exactly 500 messages in a single chunk", async () => {
      const messageIds = Array.from({ length: 500 }, (_, i) => `msg-${i}`);
      await deleteMessagesByAccountAndIds("acc-1", messageIds);

      expect(mockDb.execute).toHaveBeenCalledTimes(2);
    });
  });

  describe("updateMessageThreadIds", () => {
    it("updates thread_id for a small batch of messages", async () => {
      await updateMessageThreadIds("acc-1", ["msg-1", "msg-2", "msg-3"], "thread-abc");

      expect(mockDb.execute).toHaveBeenCalledTimes(1);
      expect(mockDb.execute).toHaveBeenCalledWith(
        "UPDATE messages SET thread_id = $1 WHERE account_id = $2 AND id IN ($3, $4, $5)",
        ["thread-abc", "acc-1", "msg-1", "msg-2", "msg-3"],
      );
    });

    it("chunks large batches to stay within SQLite variable limit", async () => {
      // Create 1200 message IDs to force 3 chunks (500 + 500 + 200)
      const messageIds = Array.from({ length: 1200 }, (_, i) => `msg-${i}`);
      await updateMessageThreadIds("acc-1", messageIds, "thread-xyz");

      expect(mockDb.execute).toHaveBeenCalledTimes(3);

      // First chunk: 500 messages
      const firstCall = mockDb.execute.mock.calls[0]!;
      const firstPlaceholders = (firstCall[0] as string).match(/\$\d+/g)!;
      // $1 (threadId) + $2 (accountId) + 500 message placeholders = 502
      expect(firstPlaceholders).toHaveLength(502);
      expect(firstCall[1]).toHaveLength(502); // threadId + accountId + 500 IDs

      // Second chunk: 500 messages
      const secondCall = mockDb.execute.mock.calls[1]!;
      expect(secondCall[1]).toHaveLength(502);

      // Third chunk: 200 messages
      const thirdCall = mockDb.execute.mock.calls[2]!;
      expect(thirdCall[1]).toHaveLength(202); // threadId + accountId + 200 IDs
    });

    it("handles empty message list without calling db", async () => {
      await updateMessageThreadIds("acc-1", [], "thread-abc");

      expect(mockDb.execute).not.toHaveBeenCalled();
    });

    it("handles exactly 500 messages in a single chunk", async () => {
      const messageIds = Array.from({ length: 500 }, (_, i) => `msg-${i}`);
      await updateMessageThreadIds("acc-1", messageIds, "thread-abc");

      expect(mockDb.execute).toHaveBeenCalledTimes(1);
    });

    it("handles 501 messages in two chunks", async () => {
      const messageIds = Array.from({ length: 501 }, (_, i) => `msg-${i}`);
      await updateMessageThreadIds("acc-1", messageIds, "thread-abc");

      expect(mockDb.execute).toHaveBeenCalledTimes(2);

      // Second chunk should have just 1 message
      const secondCall = mockDb.execute.mock.calls[1]!;
      expect(secondCall[1]).toHaveLength(3); // threadId + accountId + 1 ID
    });
  });
});
