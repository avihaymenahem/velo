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

  it("leaves Primary to the AI batch", () => {
    expect(prioritizeByRules({ category: "Primary" })).toBeNull();
  });

  it("marks Updates mail as fyi (automated notifications)", () => {
    expect(prioritizeByRules({ category: "Updates", subject: "Your order has shipped" })).toEqual({
      priority: "fyi",
      reason: "Updates email",
    });
    // No subject at all still counts as automated Updates mail
    expect(prioritizeByRules({ category: "Updates" })).toEqual({
      priority: "fyi",
      reason: "Updates email",
    });
  });

  it("sends security-looking Updates mail to the AI instead of the fyi fast path", () => {
    for (const subject of [
      "Your security code",
      "【某某】验证码：123456",
      "Password reset requested",
      "登录异常提醒",
      "账单异常，请尽快处理",
    ]) {
      expect(prioritizeByRules({ category: "Updates", subject })).toBeNull();
    }
  });

  it("marks frequent contacts as action when the user has replied to them", () => {
    expect(
      prioritizeByRules({ isFrequentContact: true, hasRepliedToSender: true, senderEmailCount: 12 }),
    ).toEqual({ priority: "action", reason: "Frequent contact" });
    // Unknown reply history keeps the old behavior
    expect(prioritizeByRules({ isFrequentContact: true })).toEqual({
      priority: "action",
      reason: "Frequent contact",
    });
  });

  it("marks never-replied senders as fyi (broadcast sources like daily reports)", () => {
    // Received plenty, never once replied
    expect(
      prioritizeByRules({ hasRepliedToSender: false, senderEmailCount: 5 }),
    ).toEqual({ priority: "fyi", reason: "Never replied" });
    expect(
      prioritizeByRules({ category: "Primary", hasRepliedToSender: false, senderEmailCount: 30 }),
    ).toEqual({ priority: "fyi", reason: "Never replied" });
    // Frequent contact the user has never once replied to is a one-way feed
    expect(
      prioritizeByRules({ isFrequentContact: true, hasRepliedToSender: false, senderEmailCount: 2 }),
    ).toEqual({ priority: "fyi", reason: "Never replied" });
  });

  it("does not treat a sender as broadcast mail without enough history", () => {
    expect(
      prioritizeByRules({ hasRepliedToSender: false, senderEmailCount: 4 }),
    ).toBeNull();
    expect(
      prioritizeByRules({ hasRepliedToSender: true, senderEmailCount: 40 }),
    ).toBeNull();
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
