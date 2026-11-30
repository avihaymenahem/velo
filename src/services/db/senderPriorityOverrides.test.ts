import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@/services/db/connection", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/db/connection")>();
  return {
    ...actual,
    getDb: vi.fn(),
  };
});

import { getDb } from "@/services/db/connection";
import { getSenderPriorityOverrides, getSenderPriorityOverride, setSenderPriorityOverride } from "./senderPriorityOverrides";
import { createMockDb } from "@/test/mocks";

const mockDb = createMockDb();

describe("senderPriorityOverrides service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getDb).mockResolvedValue(mockDb as unknown as Awaited<ReturnType<typeof getDb>>);
  });

  describe("getSenderPriorityOverrides", () => {
    it("returns an empty map when nothing is saved", async () => {
      mockDb.select.mockResolvedValueOnce([]);

      const map = await getSenderPriorityOverrides("acc-1");
      expect(map.size).toBe(0);
    });

    it("maps rows to normalized emails and typed priorities", async () => {
      mockDb.select.mockResolvedValueOnce([
        { email_address: "Boss@Corp.com ", priority: "urgent" },
        { email_address: "reports@corp.com", priority: "fyi" },
      ]);

      const map = await getSenderPriorityOverrides("acc-1");
      expect(map.get("boss@corp.com")).toBe("urgent");
      expect(map.get("reports@corp.com")).toBe("fyi");
    });

    it("skips rows with unknown priority values", async () => {
      mockDb.select.mockResolvedValueOnce([{ email_address: "x@y.com", priority: "bogus" }]);

      const map = await getSenderPriorityOverrides("acc-1");
      expect(map.size).toBe(0);
    });
  });

  describe("getSenderPriorityOverride", () => {
    it("returns the saved priority", async () => {
      mockDb.select.mockResolvedValueOnce([{ email_address: "boss@corp.com", priority: "urgent" }]);

      expect(await getSenderPriorityOverride("acc-1", "BOSS@corp.com")).toBe("urgent");
    });

    it("returns null when there is no override", async () => {
      mockDb.select.mockResolvedValueOnce([]);

      expect(await getSenderPriorityOverride("acc-1", "x@y.com")).toBeNull();
    });
  });

  describe("setSenderPriorityOverride", () => {
    it("upserts a priority (normalized email)", async () => {
      await setSenderPriorityOverride("acc-1", "Boss@Corp.com ", "fyi");

      expect(mockDb.execute).toHaveBeenCalledTimes(1);
      const [sql, params] = mockDb.execute.mock.calls[0]!;
      expect(sql).toContain("ON CONFLICT(account_id, email_address) DO UPDATE");
      expect(params[1]).toBe("acc-1");
      expect(params[2]).toBe("boss@corp.com");
      expect(params[3]).toBe("fyi");
    });

    it("deletes the override when priority is null", async () => {
      await setSenderPriorityOverride("acc-1", "boss@corp.com", null);

      expect(mockDb.execute).toHaveBeenCalledTimes(1);
      const [sql, params] = mockDb.execute.mock.calls[0]!;
      expect(sql).toContain("DELETE FROM sender_priority_overrides");
      expect(params).toEqual(["acc-1", "boss@corp.com"]);
    });
  });
});
