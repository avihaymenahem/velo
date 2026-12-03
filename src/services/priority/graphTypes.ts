import type { ThreadPriority } from "@/services/db/threadPriorities";

/**
 * Data model for the editable "Action Rules" graph.
 *
 * The graph decides a thread's processing priority (urgent / action / fyi /
 * low) or hands it to the AI fallback. It is a directed graph that starts at a
 * single `start` node; every `condition` node has exactly two outgoing edges
 * (`true` / `false`); `priority` and `ai_fallback` nodes are terminals.
 */

export type RulePriority = ThreadPriority;

export type ConditionField =
  | "subjectContains"
  | "subjectMatches"
  | "fromEquals"
  | "domainEquals"
  | "categoryIn"
  | "isVipSender"
  | "isFrequentContact"
  | "neverReplied"
  | "receivedCountAtLeast"
  | "hasAttachment";

export interface ConditionClause {
  field: ConditionField;
  /** String list for subjectContains / fromEquals / domainEquals / categoryIn. */
  values?: string[];
  /** Regex source for subjectMatches (case-insensitive). */
  pattern?: string;
  /** Threshold for receivedCountAtLeast. */
  number?: number;
}

export type ConditionMatch = "all" | "any";

export interface GraphPosition {
  x: number;
  y: number;
}

export interface GraphNodeBase {
  id: string;
  position: GraphPosition;
  /** Optional display label. */
  label?: string;
}

export interface StartNode extends GraphNodeBase {
  type: "start";
}

export interface ConditionNode extends GraphNodeBase {
  type: "condition";
  match: ConditionMatch;
  clauses: ConditionClause[];
}

export interface PriorityNode extends GraphNodeBase {
  type: "priority";
  priority: RulePriority;
  /**
   * Stable English reason key stored in `thread_priorities.reason` and
   * translated at display time. `{category}`, `{sender}` and `{priority}` are
   * substituted from the evaluation context.
   */
  reason?: string;
}

export interface AiFallbackNode extends GraphNodeBase {
  type: "ai_fallback";
}

export type RuleGraphNode = StartNode | ConditionNode | PriorityNode | AiFallbackNode;

export type EdgeHandle = "true" | "false";

export interface RuleGraphEdge {
  id: string;
  source: string;
  target: string;
  /** Only condition nodes use handles. */
  sourceHandle?: EdgeHandle;
}

export interface RuleGraph {
  version: 1;
  nodes: RuleGraphNode[];
  edges: RuleGraphEdge[];
}

/** Context a single thread is evaluated against. */
export interface RuleContext {
  subject: string | null;
  fromAddress: string | null;
  category: string | null;
  isVipSender: boolean;
  isFrequentContact: boolean;
  /** undefined = unknown reply history (never-replied rules stay off). */
  hasRepliedToSender?: boolean;
  senderEmailCount?: number;
  hasAttachment: boolean;
}

export type RuleGraphTerminal = "priority" | "ai_fallback" | "dead_end" | "invalid";

export interface RuleGraphOutcome {
  /** null means "hand to the AI batch". */
  priority: RulePriority | null;
  /** Stable English reason key (translate at display time). */
  reason: string;
  /** Node ids visited, in order (for the read-only "why" view / test run). */
  path: string[];
  terminal: RuleGraphTerminal;
  /** The node that produced the decision, when it was a priority node. */
  matchedNodeId?: string;
}

export function isRuleGraph(value: unknown): value is RuleGraph {
  if (!value || typeof value !== "object") return false;
  const g = value as Partial<RuleGraph>;
  if (g.version !== 1 || !Array.isArray(g.nodes) || !Array.isArray(g.edges)) return false;
  const validType = new Set(["start", "condition", "priority", "ai_fallback"]);
  for (const n of g.nodes) {
    if (!n || typeof n !== "object") return false;
    const node = n as Partial<RuleGraphNode>;
    if (typeof node.id !== "string" || typeof node.type !== "string" || !validType.has(node.type)) {
      return false;
    }
    if (!node.position || typeof node.position.x !== "number" || typeof node.position.y !== "number") {
      return false;
    }
    if (node.type === "condition" && !Array.isArray((node as ConditionNode).clauses)) return false;
  }
  for (const e of g.edges) {
    if (!e || typeof e !== "object") return false;
    const edge = e as Partial<RuleGraphEdge>;
    if (typeof edge.id !== "string" || typeof edge.source !== "string" || typeof edge.target !== "string") {
      return false;
    }
  }
  return true;
}
