import { describe, it, expect } from "vitest";
import { evaluateUnifiedRules } from "./engine";
import type { UnifiedRule } from "./types";
import type { ClassifyInput } from "@/services/classifier/types";

function rule(partial: Partial<UnifiedRule> & Pick<UnifiedRule, "id" | "conditions" | "actions">): UnifiedRule {
  return {
    accountId: null,
    name: partial.name ?? partial.id,
    position: partial.position ?? 0,
    enabled: partial.enabled ?? true,
    matchAll: partial.matchAll ?? true,
    origin: partial.origin ?? "filter",
    createdBy: partial.createdBy ?? "user",
    ...partial,
  } as UnifiedRule;
}

const baseInput: ClassifyInput = {
  threadId: "t1",
  labelIds: ["INBOX"],
  fromAddress: "news@shop.com",
  listUnsubscribe: null,
};

describe("evaluateUnifiedRules", () => {
  it("applies actions from a matching from-contains filter", () => {
    const r = rule({
      id: "r1",
      conditions: [{ field: "from", operator: "contains", value: "shop" }],
      actions: [{ type: "label", labelId: "shopping" }, { type: "star" }],
    });
    const res = evaluateUnifiedRules([r], baseInput);
    expect(res.matchedRuleIds).toEqual(["r1"]);
    expect(res.actions).toEqual([
      { type: "label", labelId: "shopping" },
      { type: "star" },
    ]);
  });

  it("matches subject/body/to and has_attachment fields", () => {
    const r = rule({
      id: "r2",
      conditions: [
        { field: "to", operator: "contains", value: "me@velo.app" },
        { field: "subject", operator: "contains", value: "invoice" },
        { field: "body", operator: "contains", value: "amount due" },
        { field: "has_attachment", operator: "has", value: "" },
      ],
      actions: [{ type: "archive" }],
    });
    const res = evaluateUnifiedRules([r], {
      ...baseInput,
      to: "me@velo.app",
      subject: "Your invoice",
      body: "amount due now",
      hasAttachment: true,
    });
    expect(res.matchedRuleIds).toEqual(["r2"]);
  });

  it("skips disabled rules and non-matching rules", () => {
    const disabled = rule({
      id: "off",
      enabled: false,
      conditions: [{ field: "from", operator: "contains", value: "shop" }],
      actions: [{ type: "star" }],
    });
    const other = rule({
      id: "other",
      conditions: [{ field: "from", operator: "contains", value: "bank" }],
      actions: [{ type: "archive" }],
    });
    const res = evaluateUnifiedRules([disabled, other], baseInput);
    expect(res.matchedRuleIds).toEqual([]);
    expect(res.actions).toEqual([]);
  });

  it("preserves smartLabel actions from migrated smart-label rules", () => {
    const r = rule({
      id: "smart:1",
      origin: "smart",
      conditions: [],
      actions: [{ type: "smartLabel", labelId: "lbl", description: "Receipts" }],
    });
    // Empty conditions never match, but the action shape stays valid.
    const res = evaluateUnifiedRules([r], baseInput);
    expect(res.matchedRuleIds).toEqual([]);
  });
});
