import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@/services/db/connection", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/db/connection")>();
  return {
    ...actual,
    getDb: vi.fn(),
  };
});

import { getDb } from "@/services/db/connection";
import { getLabelById, updateLabelSortOrder } from "./labels";
import { createMockDb } from "@/test/mocks";

const mockDb = createMockDb();

describe("labels service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getDb).mockResolvedValue(mockDb as unknown as Awaited<ReturnType<typeof getDb>>);
  });

  describe("getLabelById", () => {
    it("returns the label row when found", async () => {
      const row = {
        id: "folder-Work",
        account_id: "acc-1",
        name: "Work",
        type: "user",
        imap_folder_path: "Work",
        imap_special_use: null,
      };
      mockDb.select.mockResolvedValue([row]);

      const result = await getLabelById("acc-1", "folder-Work");

      expect(mockDb.select).toHaveBeenCalledWith(
        "SELECT * FROM labels WHERE account_id = $1 AND id = $2",
        ["acc-1", "folder-Work"],
      );
      expect(result).toEqual(row);
    });

    it("returns null when not found", async () => {
      mockDb.select.mockResolvedValue([]);

      const result = await getLabelById("acc-1", "missing");

      expect(result).toBeNull();
    });
  });

  describe("updateLabelSortOrder", () => {
    it("executes all updates in parallel", async () => {
      const orders = [
        { id: "label-1", sortOrder: 0 },
        { id: "label-2", sortOrder: 1 },
        { id: "label-3", sortOrder: 2 },
      ];

      await updateLabelSortOrder("acc-1", orders);

      expect(mockDb.execute).toHaveBeenCalledTimes(3);
      expect(mockDb.execute).toHaveBeenCalledWith(
        expect.stringContaining("UPDATE labels SET sort_order"),
        [0, "acc-1", "label-1"],
      );
      expect(mockDb.execute).toHaveBeenCalledWith(
        expect.stringContaining("UPDATE labels SET sort_order"),
        [2, "acc-1", "label-3"],
      );
    });

    it("handles empty array", async () => {
      await updateLabelSortOrder("acc-1", []);
      expect(mockDb.execute).not.toHaveBeenCalled();
    });
  });
});
