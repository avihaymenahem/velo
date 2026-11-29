import { describe, it, expect } from "vitest";
import { prioritizeByRules } from "./priorityRules";

describe("prioritizeByRules", () => {
  it("marks VIP senders as urgent regardless of category", () => {
    expect(prioritizeByRules({ isVipSender: true, category: "Promotions" })).toEqual({
      priority: "urgent",
      reason: "VIP sender",
    });
  });

  it("marks bulk categories as low", () => {
    for (const category of ["Promotions", "Social", "Newsletters"]) {
      expect(prioritizeByRules({ category })).toEqual({
        priority: "low",
        reason: `${category} email`,
      });
    }
  });

  it("leaves Primary and Updates to the AI batch", () => {
    expect(prioritizeByRules({ category: "Primary" })).toBeNull();
    expect(prioritizeByRules({ category: "Updates" })).toBeNull();
  });

  it("marks frequent contacts as action", () => {
    expect(prioritizeByRules({ isFrequentContact: true })).toEqual({
      priority: "action",
      reason: "Frequent contact",
    });
  });

  it("prioritizes VIP over frequent contact", () => {
    expect(prioritizeByRules({ isVipSender: true, isFrequentContact: true })?.priority).toBe("urgent");
  });

  it("prioritizes bulk category over frequent contact", () => {
    expect(prioritizeByRules({ category: "Promotions", isFrequentContact: true })?.priority).toBe("low");
  });

  it("returns null when nothing matches so the thread goes to AI", () => {
    expect(prioritizeByRules({})).toBeNull();
    expect(prioritizeByRules({ category: null, fromAddress: "someone@example.com" })).toBeNull();
  });
});
