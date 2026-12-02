import type {
  ConditionClause,
  ConditionNode,
  RuleContext,
  RuleGraph,
  RuleGraphEdge,
  RuleGraphNode,
  RuleGraphOutcome,
} from "./graphTypes";

function containsAny(haystack: string | null, needles: string[] | undefined): boolean {
  if (!haystack || !needles || needles.length === 0) return false;
  const h = haystack.toLowerCase();
  return needles.some((n) => {
    const needle = n.trim().toLowerCase();
    return needle.length > 0 && h.includes(needle);
  });
}

function listHas(list: string[] | undefined, value: string | null): boolean {
  if (!value || !list || list.length === 0) return false;
  const v = value.toLowerCase();
  return list.some((item) => item.trim().toLowerCase() === v);
}

function domainOf(address: string | null): string | null {
  if (!address) return null;
  const at = address.lastIndexOf("@");
  if (at < 0) return null;
  return address.slice(at + 1).trim().toLowerCase();
}

function clauseMatches(clause: ConditionClause, ctx: RuleContext): boolean {
  switch (clause.field) {
    case "isVipSender":
      return ctx.isVipSender;
    case "isFrequentContact":
      return ctx.isFrequentContact;
    case "neverReplied":
      // Unknown reply history counts as "has replied" so the rule stays off.
      return ctx.hasRepliedToSender === false;
    case "receivedCountAtLeast":
      return (ctx.senderEmailCount ?? 0) >= (clause.number ?? 0);
    case "hasAttachment":
      return ctx.hasAttachment;
    case "subjectContains":
      return containsAny(ctx.subject, clause.values);
    case "fromEquals":
      return listHas(clause.values, ctx.fromAddress);
    case "domainEquals":
      return listHas(clause.values, domainOf(ctx.fromAddress));
    case "categoryIn":
      return listHas(clause.values, ctx.category);
    case "subjectMatches": {
      const pattern = clause.pattern?.trim();
      if (!pattern) return false;
      try {
        return new RegExp(pattern, "i").test(ctx.subject ?? "");
      } catch {
        return false;
      }
    }
    default:
      return false;
  }
}

function evaluateCondition(node: ConditionNode, ctx: RuleContext): boolean {
  if (node.clauses.length === 0) return false;
  if (node.match === "any") {
    return node.clauses.some((c) => clauseMatches(c, ctx));
  }
  return node.clauses.every((c) => clauseMatches(c, ctx));
}

function resolveReason(template: string | undefined, ctx: RuleContext, fallback: string): string {
  if (!template) return fallback;
  const substituted = template
    .replace(/\{category\}/g, ctx.category ?? "")
    .replace(/\{sender\}/g, ctx.fromAddress ?? "")
    .replace(/\{priority\}/g, fallback)
    .trim();
  return substituted || fallback;
}

function outgoingEdges(graph: RuleGraph, sourceId: string): RuleGraphEdge[] {
  return graph.edges.filter((e) => e.source === sourceId);
}

/**
 * Walk the rule graph for a single thread and return the decided priority.
 *
 * - Missing graph / no start node → `invalid` (caller treats as AI fallback).
 * - Cycle or missing edge → `dead_end` (caller treats as AI fallback).
 * - `ai_fallback` node → priority null.
 * - `priority` node → that priority.
 *
 * Pure and synchronous so it can be unit-tested without a database.
 */
export function evaluateRuleGraph(graph: RuleGraph, ctx: RuleContext): RuleGraphOutcome {
  const byId = new Map<string, RuleGraphNode>(graph.nodes.map((n) => [n.id, n]));
  const start = graph.nodes.find((n) => n.type === "start");
  if (!start) {
    return { priority: null, reason: "Rule graph has no start", path: [], terminal: "invalid" };
  }

  const path: string[] = [];
  const seen = new Set<string>();
  let current: RuleGraphNode | undefined = start;

  while (current) {
    if (seen.has(current.id)) {
      return { priority: null, reason: "Rule graph cycle", path, terminal: "dead_end" };
    }
    seen.add(current.id);
    path.push(current.id);

    if (current.type === "priority") {
      return {
        priority: current.priority,
        reason: resolveReason(current.reason, ctx, current.priority),
        path,
        terminal: "priority",
        matchedNodeId: current.id,
      };
    }
    if (current.type === "ai_fallback") {
      return { priority: null, reason: current.label ?? "AI fallback", path, terminal: "ai_fallback" };
    }

    let next: RuleGraphEdge | undefined;
    if (current.type === "start") {
      next = outgoingEdges(graph, current.id)[0];
    } else {
      const wanted = evaluateCondition(current, ctx) ? "true" : "false";
      const edges = outgoingEdges(graph, current.id);
      next = edges.find((e) => e.sourceHandle === wanted);
      if (!next) {
        // Allow a single unlabelled edge as the only exit of a condition.
        next = edges.find((e) => !e.sourceHandle);
      }
    }

    if (!next) {
      return { priority: null, reason: "No matching rule", path, terminal: "dead_end" };
    }
    const target = byId.get(next.target);
    if (!target) {
      return { priority: null, reason: "Rule graph edge points nowhere", path, terminal: "dead_end" };
    }
    current = target;
  }

  return { priority: null, reason: "No matching rule", path, terminal: "dead_end" };
}

/** Convenience: does this graph produce a priority, or defer to AI? */
export function decidePriority(graph: RuleGraph, ctx: RuleContext): RuleGraphOutcome {
  return evaluateRuleGraph(graph, ctx);
}
