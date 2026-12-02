import { describe, it, expect } from "vitest";
import { evaluateRuleGraph } from "./graphEvaluator";
import type { RuleContext, RuleGraph } from "./graphTypes";

const baseCtx: RuleContext = {
  subject: null,
  fromAddress: null,
  category: null,
  isVipSender: false,
  isFrequentContact: false,
  hasAttachment: false,
};

function g(nodes: RuleGraph["nodes"], edges: RuleGraph["edges"]): RuleGraph {
  return { version: 1, nodes, edges };
}

const pos = { x: 0, y: 0 };

describe("evaluateRuleGraph", () => {
  it("returns invalid when there is no start node", () => {
    const graph = g(
      [{ id: "p", type: "priority", priority: "fyi", position: pos }],
      [],
    );
    expect(evaluateRuleGraph(graph, baseCtx).terminal).toBe("invalid");
  });

  it("follows the true and false handles", () => {
    const graph = g(
      [
        { id: "s", type: "start", position: pos },
        {
          id: "c",
          type: "condition",
          match: "all",
          clauses: [{ field: "subjectContains", values: ["foo"] }],
          position: pos,
        },
        { id: "yes", type: "priority", priority: "action", reason: "Yes", position: pos },
        { id: "no", type: "priority", priority: "low", reason: "No", position: pos },
      ],
      [
        { id: "e1", source: "s", target: "c" },
        { id: "e2", source: "c", target: "yes", sourceHandle: "true" },
        { id: "e3", source: "c", target: "no", sourceHandle: "false" },
      ],
    );
    expect(evaluateRuleGraph(graph, { ...baseCtx, subject: "a FOO b" }).priority).toBe("action");
    expect(evaluateRuleGraph(graph, { ...baseCtx, subject: "bar" }).priority).toBe("low");
  });

  it("supports match any and all", () => {
    const anyGraph = g(
      [
        { id: "s", type: "start", position: pos },
        {
          id: "c",
          type: "condition",
          match: "any",
          clauses: [{ field: "isVipSender" }, { field: "hasAttachment" }],
          position: pos,
        },
        { id: "t", type: "priority", priority: "urgent", position: pos },
        { id: "f", type: "ai_fallback", position: pos },
      ],
      [
        { id: "e1", source: "s", target: "c" },
        { id: "e2", source: "c", target: "t", sourceHandle: "true" },
        { id: "e3", source: "c", target: "f", sourceHandle: "false" },
      ],
    );
    expect(evaluateRuleGraph(anyGraph, { ...baseCtx, hasAttachment: true }).priority).toBe("urgent");
    expect(evaluateRuleGraph(anyGraph, baseCtx).priority).toBeNull();
  });

  it("treats unknown reply history as 'has replied' for neverReplied", () => {
    const graph = g(
      [
        { id: "s", type: "start", position: pos },
        {
          id: "c",
          type: "condition",
          match: "all",
          clauses: [{ field: "neverReplied" }],
          position: pos,
        },
        { id: "t", type: "priority", priority: "fyi", position: pos },
        { id: "f", type: "ai_fallback", position: pos },
      ],
      [
        { id: "e1", source: "s", target: "c" },
        { id: "e2", source: "c", target: "t", sourceHandle: "true" },
        { id: "e3", source: "c", target: "f", sourceHandle: "false" },
      ],
    );
    expect(evaluateRuleGraph(graph, baseCtx).priority).toBeNull();
    expect(evaluateRuleGraph(graph, { ...baseCtx, hasRepliedToSender: false }).priority).toBe("fyi");
    expect(evaluateRuleGraph(graph, { ...baseCtx, hasRepliedToSender: true }).priority).toBeNull();
  });

  it("substitutes {category} into the reason", () => {
    const graph = g(
      [
        { id: "s", type: "start", position: pos },
        { id: "p", type: "priority", priority: "low", reason: "{category} email", position: pos },
      ],
      [{ id: "e1", source: "s", target: "p" }],
    );
    expect(evaluateRuleGraph(graph, { ...baseCtx, category: "Promotions" }).reason).toBe(
      "Promotions email",
    );
  });

  it("detects cycles instead of looping forever", () => {
    const graph = g(
      [
        { id: "s", type: "start", position: pos },
        {
          id: "c1",
          type: "condition",
          match: "all",
          clauses: [{ field: "isVipSender" }],
          position: pos,
        },
        {
          id: "c2",
          type: "condition",
          match: "all",
          clauses: [{ field: "hasAttachment" }],
          position: pos,
        },
      ],
      [
        { id: "e1", source: "s", target: "c1" },
        { id: "e2", source: "c1", target: "c2", sourceHandle: "false" },
        { id: "e3", source: "c2", target: "c1", sourceHandle: "false" },
      ],
    );
    const outcome = evaluateRuleGraph(graph, baseCtx);
    expect(outcome.terminal).toBe("dead_end");
    expect(outcome.priority).toBeNull();
  });

  it("returns dead_end when an edge is missing", () => {
    const graph = g(
      [
        { id: "s", type: "start", position: pos },
        {
          id: "c",
          type: "condition",
          match: "all",
          clauses: [{ field: "isVipSender" }],
          position: pos,
        },
        { id: "t", type: "priority", priority: "urgent", position: pos },
      ],
      [
        { id: "e1", source: "s", target: "c" },
        { id: "e2", source: "c", target: "t", sourceHandle: "true" },
      ],
    );
    expect(evaluateRuleGraph(graph, baseCtx).terminal).toBe("dead_end");
  });

  it("treats an invalid regex as no match", () => {
    const graph = g(
      [
        { id: "s", type: "start", position: pos },
        {
          id: "c",
          type: "condition",
          match: "all",
          clauses: [{ field: "subjectMatches", pattern: "([unclosed" }],
          position: pos,
        },
        { id: "t", type: "priority", priority: "fyi", position: pos },
        { id: "f", type: "priority", priority: "low", position: pos },
      ],
      [
        { id: "e1", source: "s", target: "c" },
        { id: "e2", source: "c", target: "t", sourceHandle: "true" },
        { id: "e3", source: "c", target: "f", sourceHandle: "false" },
      ],
    );
    expect(evaluateRuleGraph(graph, { ...baseCtx, subject: "anything" }).priority).toBe("low");
  });

  it("matches sender address and domain", () => {
    const graph = g(
      [
        { id: "s", type: "start", position: pos },
        {
          id: "c",
          type: "condition",
          match: "all",
          clauses: [{ field: "domainEquals", values: ["example.com"] }],
          position: pos,
        },
        { id: "t", type: "priority", priority: "action", position: pos },
        { id: "f", type: "ai_fallback", position: pos },
      ],
      [
        { id: "e1", source: "s", target: "c" },
        { id: "e2", source: "c", target: "t", sourceHandle: "true" },
        { id: "e3", source: "c", target: "f", sourceHandle: "false" },
      ],
    );
    expect(evaluateRuleGraph(graph, { ...baseCtx, fromAddress: "a@Example.com" }).priority).toBe(
      "action",
    );
    expect(evaluateRuleGraph(graph, { ...baseCtx, fromAddress: "a@other.com" }).priority).toBeNull();
  });
});
