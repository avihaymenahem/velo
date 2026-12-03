import type { RuleGraph, RuleGraphNode } from "./graphTypes";

export interface GraphValidationIssue {
  level: "error" | "warning";
  code: string;
  /** English key or sentence, translated at display time when a key exists. */
  message: string;
  nodeId?: string;
}

const PRIORITIES = new Set(["urgent", "action", "fyi", "low"]);

/**
 * Structural validation for the Action Rules graph. Errors block saving;
 * warnings are shown but do not.
 */
export function validateRuleGraph(graph: RuleGraph): GraphValidationIssue[] {
  const issues: GraphValidationIssue[] = [];
  const ids = new Set<string>();

  for (const node of graph.nodes) {
    if (ids.has(node.id)) {
      issues.push({ level: "error", code: "duplicate_id", message: "Duplicate node id", nodeId: node.id });
    }
    ids.add(node.id);
  }

  const starts = graph.nodes.filter((n) => n.type === "start");
  if (starts.length === 0) {
    issues.push({ level: "error", code: "no_start", message: "Rule graph needs exactly one Start node" });
  } else if (starts.length > 1) {
    issues.push({ level: "error", code: "multiple_start", message: "Rule graph has more than one Start node" });
  }

  for (const edge of graph.edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) {
      issues.push({
        level: "error",
        code: "dangling_edge",
        message: "An edge points to a node that does not exist",
      });
    }
  }

  const outgoing = new Map<string, typeof graph.edges>();
  for (const edge of graph.edges) {
    const list = outgoing.get(edge.source) ?? [];
    list.push(edge);
    outgoing.set(edge.source, list);
  }

  for (const node of graph.nodes) {
    const edges = outgoing.get(node.id) ?? [];
    if (node.type === "start") {
      if (edges.length === 0) {
        issues.push({ level: "error", code: "start_no_exit", message: "Start has no outgoing edge", nodeId: node.id });
      }
    } else if (node.type === "condition") {
      if (edges.length === 0) {
        issues.push({ level: "error", code: "condition_no_exit", message: "Condition has no outgoing edge", nodeId: node.id });
      } else {
        if (!edges.some((e) => e.sourceHandle === "true")) {
          issues.push({ level: "error", code: "condition_no_true", message: "Condition is missing its TRUE branch", nodeId: node.id });
        }
        if (!edges.some((e) => e.sourceHandle === "false")) {
          issues.push({ level: "error", code: "condition_no_false", message: "Condition is missing its FALSE branch", nodeId: node.id });
        }
      }
      if (node.clauses.length === 0) {
        issues.push({ level: "warning", code: "condition_empty", message: "Condition has no checks and will always be false", nodeId: node.id });
      }
    } else if (node.type === "priority") {
      if (!PRIORITIES.has(node.priority)) {
        issues.push({ level: "error", code: "bad_priority", message: "Unknown priority level", nodeId: node.id });
      }
      if (edges.length > 0) {
        issues.push({ level: "warning", code: "priority_has_exit", message: "Priority node has outgoing edges that are ignored", nodeId: node.id });
      }
    } else if (node.type === "ai_fallback" && edges.length > 0) {
      issues.push({ level: "warning", code: "ai_has_exit", message: "AI fallback is a terminal node; its outgoing edges are ignored", nodeId: node.id });
    }
  }

  // Reachability + cycles from the start node.
  const start = starts[0];
  if (start) {
    const reachable = new Set<string>();
    const stack = [start.id];
    while (stack.length > 0) {
      const id = stack.pop();
      if (!id || reachable.has(id)) continue;
      reachable.add(id);
      for (const edge of outgoing.get(id) ?? []) {
        if (ids.has(edge.target)) stack.push(edge.target);
      }
    }
    for (const node of graph.nodes) {
      if (!reachable.has(node.id)) {
        issues.push({ level: "warning", code: "unreachable", message: "Node is not reachable from Start", nodeId: node.id });
      }
    }

    const state = new Map<string, 0 | 1 | 2>(); // 0 unvisited, 1 visiting, 2 done
    const byId = new Map<string, RuleGraphNode>(graph.nodes.map((n) => [n.id, n]));
    let cycleAt: string | null = null;
    const visit = (id: string): void => {
      if (cycleAt) return;
      const s = state.get(id) ?? 0;
      if (s === 1) {
        cycleAt = id;
        return;
      }
      if (s === 2) return;
      state.set(id, 1);
      for (const edge of outgoing.get(id) ?? []) {
        if (byId.has(edge.target)) visit(edge.target);
      }
      state.set(id, 2);
    };
    visit(start.id);
    if (cycleAt) {
      issues.push({ level: "error", code: "cycle", message: "Rule graph contains a cycle", nodeId: cycleAt });
    }
  }

  return issues;
}

export function graphHasErrors(issues: GraphValidationIssue[]): boolean {
  return issues.some((i) => i.level === "error");
}
