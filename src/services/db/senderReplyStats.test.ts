import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@/services/db/connection", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/db/connection")>();
  return {
    ...actual,
    getDb: vi.fn(),
  };
});

import { getDb } from "@/services/db/connection";
import { getSenderReplyStats, getSenderReplyStatsBatch } from "./senderReplyStats";
import { createMockDb } from "@/test/mocks";

const mockDb = createMockDb();

describe("senderReplyStats service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getDb).mockResolvedValue(mockDb as unknown as Awaited<ReturnType<typeof getDb>>);
  });

  describe("getSenderReplyStats", () => {
    it("returns zero stats without querying replies when the sender has no mail", async () => {
      mockDb.select.mockResolvedValueOnce([{ cnt: 0 }]);

      const stats = await getSenderReplyStats("acc-1", "reports@corp.com");
      expect(stats).toEqual({ received: 0, replied: 0 });
      expect(mockDb.select).toHaveBeenCalledTimes(1);
    });

    it("counts received and replied mail", async () => {
      mockDb.select.mockResolvedValueOnce([{ cnt: 42 }]); // received
      mockDb.select.mockResolvedValueOnce([{ cnt: 3 }]); // replied (to/cc LIKE)

      const stats = await getSenderReplyStats("acc-1", "Boss@Corp.com ");
      expect(stats).toEqual({ received: 42, replied: 3 });

      const [sql, params] = mockDb.select.mock.calls[1]!;
      expect(sql).toContain("to_addresses LIKE $2");
      expect(params).toEqual(["acc-1", "%boss@corp.com%"]);
    });

    it("escapes LIKE wildcards in the address", async () => {
      mockDb.select.mockResolvedValueOnce([{ cnt: 1 }]); // received (from_address =)

      await getSenderReplyStats("acc-1", "a%b_c@corp.com");
      const [sql, params] = mockDb.select.mock.calls[1]!;
      expect(sql).toContain("ESCAPE '\\'");
      expect(params).toEqual(["acc-1", "%a\\%b\\_c@corp.com%"]);
    });
  });

  describe("getSenderReplyStatsBatch", () => {
    it("returns an empty map for no senders", async () => {
      const map = await getSenderReplyStatsBatch("acc-1", ["", "  "]);
      expect(map.size).toBe(0);
      expect(mockDb.select).not.toHaveBeenCalled();
    });

    it("uses one GROUP BY for received counts and skips reply queries for unknown senders", async () => {
      mockDb.select.mockResolvedValueOnce([{ sender: "reports@corp.com", cnt: 7 }]); // GROUP BY
      mockDb.select.mockResolvedValueOnce([{ cnt: 0 }]); // reply count for reports@corp.com

      const map = await getSenderReplyStatsBatch("acc-1", [
        "Reports@Corp.com ",
        "stranger@example.com",
      ]);
      expect(map.get("reports@corp.com")).toEqual({ received: 7, replied: 0 });
      expect(map.get("stranger@example.com")).toEqual({ received: 0, replied: 0 });
      // 1 GROUP BY + 1 reply count; the unknown sender never triggers a query
      expect(mockDb.select).toHaveBeenCalledTimes(2);

      const [groupSql] = mockDb.select.mock.calls[0]!;
      expect(groupSql).toContain("GROUP BY from_address");
    });

    it("counts replies per sender", async () => {
      mockDb.select.mockResolvedValueOnce([{ sender: "boss@corp.com", cnt: 10 }]);
      mockDb.select.mockResolvedValueOnce([{ cnt: 5 }]);

      const map = await getSenderReplyStatsBatch("acc-1", ["boss@corp.com"]);
      expect(map.get("boss@corp.com")).toEqual({ received: 10, replied: 5 });
    });
  });
});
