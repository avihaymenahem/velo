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
  getThreadPriority,
  setThreadPriority,
  setThreadPrioritiesBatch,
  clearThreadPriority,
  getNeedsActionUnreadCount,
} from "./threadPriorities";
import { createMockDb } from "@/test/mocks";

const mockDb = createMockDb();

describe("threadPriorities service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getDb).mockResolvedValue(mockDb as unknown as Awaited<ReturnType<typeof getDb>>);
  });

  describe("getThreadPriority", () => {
    it("returns null when no row exists", async () => {
      mockDb.select.mockResolvedValueOnce([]);

      expect(await getThreadPriority("acc-1", "t1")).toBeNull();
    });

    it("maps a row to typed priority with manual flag", async () => {
      mockDb.select.mockResolvedValueOnce([
        { priority: "urgent", reason: "VIP sender", is_manual: 1 },
      ]);

      const result = await getThreadPriority("acc-1", "t1");
      expect(result).toEqual({ priority: "urgent", reason: "VIP sender", isManual: true });
    });

    it("rejects unknown priority values", async () => {
      mockDb.select.mockResolvedValueOnce([
        { priority: "bogus", reason: null, is_manual: 0 },
      ]);

      expect(await getThreadPriority("acc-1", "t1")).toBeNull();
    });
  });

  describe("setThreadPriority", () => {
    it("upserts with manual flag and reason", async () => {
      await setThreadPriority("acc-1", "t1", "action", true, "Frequent contact");

      expect(mockDb.execute).toHaveBeenCalledTimes(1);
      const [sql, params] = mockDb.execute.mock.calls[0]!;
      expect(sql).toContain("ON CONFLICT(account_id, thread_id) DO UPDATE");
      expect(params).toEqual(["acc-1", "t1", "action", "Frequent contact", 1]);
    });

    it("defaults to non-manual with null reason", async () => {
      await setThreadPriority("acc-1", "t1", "low");

      const [, params] = mockDb.execute.mock.calls[0]!;
      expect(params).toEqual(["acc-1", "t1", "low", null, 0]);
    });
  });

  describe("setThreadPrioritiesBatch", () => {
    it("does nothing for an empty map", async () => {
      await setThreadPrioritiesBatch("acc-1", new Map());

      expect(mockDb.execute).not.toHaveBeenCalled();
    });

    it("writes one guarded upsert per thread (WHERE is_manual = 0)", async () => {
      const batch = new Map([
        ["t1", { priority: "urgent" as const, reason: "VIP sender" }],
        ["t2", { priority: "low" as const, reason: null }],
      ]);

      await setThreadPrioritiesBatch("acc-1", batch);

      expect(mockDb.execute).toHaveBeenCalledTimes(2);
      for (const call of mockDb.execute.mock.calls) {
        const [sql, params] = call as [string, unknown[]];
        expect(sql).toContain("WHERE is_manual = 0");
        expect(sql).toContain("VALUES ($1, $2, $3, $4, 0)");
        expect(params[4]).toBeUndefined(); // only 4 params, is_manual is literal 0
      }
    });
  });

  describe("clearThreadPriority", () => {
    it("deletes the row", async () => {
      await clearThreadPriority("acc-1", "t1");

      expect(mockDb.execute).toHaveBeenCalledWith(
        "DELETE FROM thread_priorities WHERE account_id = $1 AND thread_id = $2",
        ["acc-1", "t1"],
      );
    });
  });

  describe("getNeedsActionUnreadCount", () => {
    it("returns the count from the first row", async () => {
      mockDb.select.mockResolvedValueOnce([{ count: 7 }]);

      expect(await getNeedsActionUnreadCount("acc-1")).toBe(7);
    });

    it("returns 0 when no rows", async () => {
      mockDb.select.mockResolvedValueOnce([]);

      expect(await getNeedsActionUnreadCount("acc-1")).toBe(0);
    });
  });
});
