import { describe, it, expect } from "vitest";
import { buildDefaultRuleGraph } from "./defaultGraph";
import { validateRuleGraph } from "./graphValidation";
import type { RuleGraph } from "./graphTypes";

const pos = { x: 0, y: 0 };

describe("validateRuleGraph", () => {
  it("accepts the built-in default graph", () => {
    expect(validateRuleGraph(buildDefaultRuleGraph())).toEqual([]);
  });

  it("reports a condition missing its false branch", () => {
    const graph: RuleGraph = {
      version: 1,
      nodes: [
        { id: "s", type: "start", position: pos },
        { id: "c", type: "condition", match: "all", clauses: [{ field: "isVipSender" }], position: pos },
        { id: "p", type: "priority", priority: "urgent", position: pos },
      ],
      edges: [
        { id: "e1", source: "s", target: "c" },
        { id: "e2", source: "c", target: "p", sourceHandle: "true" },
      ],
    };
    const issues = validateRuleGraph(graph);
    expect(issues.some((i) => i.code === "condition_no_false" && i.level === "error")).toBe(true);
  });

  it("reports a cycle", () => {
    const graph: RuleGraph = {
      version: 1,
      nodes: [
        { id: "s", type: "start", position: pos },
        { id: "a", type: "condition", match: "all", clauses: [{ field: "isVipSender" }], position: pos },
        { id: "b", type: "condition", match: "all", clauses: [{ field: "hasAttachment" }], position: pos },
        { id: "ai", type: "ai_fallback", position: pos },
      ],
      edges: [
        { id: "e1", source: "s", target: "a" },
        { id: "e2", source: "a", target: "b", sourceHandle: "true" },
        { id: "e3", source: "a", target: "ai", sourceHandle: "false" },
        { id: "e4", source: "b", target: "a", sourceHandle: "true" },
        { id: "e5", source: "b", target: "ai", sourceHandle: "false" },
      ],
    };
    expect(validateRuleGraph(graph).some((i) => i.code === "cycle" && i.level === "error")).toBe(true);
  });

  it("warns about unreachable nodes", () => {
    const graph = buildDefaultRuleGraph();
    graph.nodes.push({ id: "orphan", type: "ai_fallback", position: pos });
    const issues = validateRuleGraph(graph);
    expect(issues.some((i) => i.code === "unreachable" && i.nodeId === "orphan")).toBe(true);
  });
});
