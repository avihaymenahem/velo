import { describe, it, expect } from "vitest";
import { buildDefaultRuleGraph } from "./defaultGraph";
import { evaluateRuleGraph } from "./graphEvaluator";
import { prioritizeByRules, type PriorityRuleInput } from "./priorityRules";
import type { RuleContext } from "./graphTypes";

function ctxFrom(input: PriorityRuleInput): RuleContext {
  return {
    subject: input.subject ?? null,
    fromAddress: input.fromAddress ?? null,
    category: input.category ?? null,
    isVipSender: !!input.isVipSender,
    isFrequentContact: !!input.isFrequentContact,
    hasRepliedToSender: input.hasRepliedToSender,
    senderEmailCount: input.senderEmailCount,
    hasAttachment: false,
  };
}

/** The default graph must decide exactly what the old hard-coded rules did. */
function expectSameAsRules(input: PriorityRuleInput) {
  const expected = prioritizeByRules(input);
  const outcome = evaluateRuleGraph(buildDefaultRuleGraph(), ctxFrom(input));
  if (!expected) {
    expect(outcome.priority).toBeNull();
  } else {
    expect(outcome.priority).toBe(expected.priority);
    expect(outcome.reason).toBe(expected.reason);
  }
}

describe("default rule graph equals prioritizeByRules", () => {
  it("VIP senders are urgent", () => {
    expectSameAsRules({ isVipSender: true, category: "Promotions" });
    expectSameAsRules({ isVipSender: true, isFrequentContact: true });
  });

  it("bulk categories are low", () => {
    for (const category of ["Promotions", "Social", "Newsletters"]) {
      expectSameAsRules({ category });
    }
  });

  it("primary mail falls through to AI", () => {
    expectSameAsRules({ category: "Primary" });
    expectSameAsRules({});
  });

  it("Updates mail is fyi except security subjects", () => {
    expectSameAsRules({ category: "Updates", subject: "Your order has shipped" });
    expectSameAsRules({ category: "Updates" });
    for (const subject of [
      "Your security code",
      "【某某】验证码：123456",
      "Password reset requested",
      "登录异常提醒",
      "账单异常，请尽快处理",
    ]) {
      expectSameAsRules({ category: "Updates", subject });
    }
  });

  it("frequent contacts are action unless never replied", () => {
    expectSameAsRules({ isFrequentContact: true, hasRepliedToSender: true, senderEmailCount: 12 });
    expectSameAsRules({ isFrequentContact: true });
    expectSameAsRules({ isFrequentContact: true, hasRepliedToSender: false, senderEmailCount: 2 });
  });

  it("broadcast senders (never replied, ≥5 received) are fyi", () => {
    expectSameAsRules({ hasRepliedToSender: false, senderEmailCount: 5 });
    expectSameAsRules({ hasRepliedToSender: false, senderEmailCount: 30, category: "Primary" });
    expectSameAsRules({ hasRepliedToSender: false, senderEmailCount: 4 });
  });

  it("priority ordering matches (VIP > bulk > broadcast)", () => {
    expectSameAsRules({ isVipSender: true, category: "Promotions", hasRepliedToSender: false, senderEmailCount: 10 });
    expectSameAsRules({ category: "Promotions", isFrequentContact: true, hasRepliedToSender: false, senderEmailCount: 10 });
  });
});

describe("keyword skip node", () => {
  it("sends a matching subject to FYI even when Updates would apply", () => {
    const outcome = evaluateRuleGraph(buildDefaultRuleGraph(), {
      ...ctxFrom({ category: "Updates", subject: "【告警】云治理中心高危风险告警 2026-12-02" }),
    });
    expect(outcome.priority).toBe("fyi");
    expect(outcome.reason).toBe("Keyword skip");
    expect(outcome.matchedNodeId).toBe("p_keyword_fyi");
  });

  it("is case-insensitive", () => {
    const graph = buildDefaultRuleGraph();
    graph.nodes = graph.nodes.map((n) =>
      n.id === "c_keyword" && n.type === "condition"
        ? { ...n, clauses: [{ field: "subjectContains", values: ["Daily Digest"] }] }
        : n,
    );
    expect(
      evaluateRuleGraph(graph, ctxFrom({ subject: "your DAILY digest for today" })).reason,
    ).toBe("Keyword skip");
  });

  it("does not override VIP senders", () => {
    const outcome = evaluateRuleGraph(
      buildDefaultRuleGraph(),
      ctxFrom({ isVipSender: true, subject: "云治理中心高危风险告警" }),
    );
    expect(outcome.priority).toBe("urgent");
  });
});
