import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import type { ConditionClause, RuleGraphNode } from "@/services/priority/graphTypes";

export type RuleNodeData = { node: RuleGraphNode };
export type RuleNode = Node<RuleNodeData, string>;

const FIELD_LABELS: Record<ConditionClause["field"], string> = {
  subjectContains: "Subject contains",
  subjectMatches: "Subject matches",
  fromEquals: "From equals",
  domainEquals: "Domain equals",
  categoryIn: "Category is",
  isVipSender: "Is VIP",
  isFrequentContact: "Is frequent contact",
  neverReplied: "Never replied",
  receivedCountAtLeast: "Received ≥",
  hasAttachment: "Has attachment",
};

export function clauseSummary(clause: ConditionClause): string {
  const label = FIELD_LABELS[clause.field] ?? clause.field;
  if (clause.field === "receivedCountAtLeast") return `${label} ${clause.number ?? 0}`;
  if (clause.field === "subjectMatches") return `${label} /${truncate(clause.pattern ?? "")}/`;
  if (clause.values && clause.values.length > 0) return `${label}: ${truncate(clause.values.join(", "))}`;
  return label;
}

function truncate(s: string, n = 26): string {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

const PRIORITY_STYLES: Record<string, string> = {
  urgent: "border-danger/60 bg-danger/10 text-text-primary",
  action: "border-warning/60 bg-warning/10 text-text-primary",
  fyi: "border-border-primary bg-bg-secondary text-text-primary",
  low: "border-border-secondary bg-bg-tertiary text-text-secondary",
};

const PRIORITY_DOT: Record<string, string> = {
  urgent: "bg-danger",
  action: "bg-warning",
  fyi: "bg-accent",
  low: "bg-text-tertiary",
};

const baseNode =
  "rounded-lg border px-3 py-2 text-xs shadow-sm bg-bg-primary text-text-primary min-w-[150px] max-w-[210px]";

export function StartNodeView({ data }: NodeProps<RuleNode>) {
  return (
    <div className={`${baseNode} border-accent/60 bg-accent/10 font-semibold text-center`}>
      {data.node.label ?? "Start"}
      <Handle type="source" position={Position.Bottom} className="!bg-accent" />
    </div>
  );
}

export function ConditionNodeView({ data, selected }: NodeProps<RuleNode>) {
  const node = data.node;
  if (node.type !== "condition") return null;
  const summary = node.clauses.length > 0 ? node.clauses.map(clauseSummary).join(node.match === "any" ? " OR " : " AND ") : "No checks";
  return (
    <div className={`${baseNode} border-info/50 ${selected ? "ring-2 ring-accent" : ""}`}>
      <Handle type="target" position={Position.Top} className="!bg-info" />
      <div className="font-semibold mb-0.5">{node.label ?? "Condition"}</div>
      <div className="text-[10px] text-text-tertiary leading-snug break-words">{summary}</div>
      <Handle
        id="true"
        type="source"
        position={Position.Bottom}
        style={{ left: "30%" }}
        className="!bg-success"
      />
      <Handle
        id="false"
        type="source"
        position={Position.Bottom}
        style={{ left: "70%" }}
        className="!bg-text-tertiary"
      />
      <span className="absolute -bottom-4 left-[22%] text-[9px] font-semibold text-success">T</span>
      <span className="absolute -bottom-4 left-[62%] text-[9px] font-semibold text-text-tertiary">F</span>
    </div>
  );
}

export function PriorityNodeView({ data, selected }: NodeProps<RuleNode>) {
  const node = data.node;
  if (node.type !== "priority") return null;
  return (
    <div className={`${baseNode} ${PRIORITY_STYLES[node.priority] ?? ""} ${selected ? "ring-2 ring-accent" : ""}`}>
      <Handle type="target" position={Position.Top} className="!bg-border-primary" />
      <div className="flex items-center gap-1.5 font-semibold">
        <span className={`w-2 h-2 rounded-full ${PRIORITY_DOT[node.priority] ?? ""}`} />
        {node.label ?? node.priority}
      </div>
      <div className="text-[10px] text-text-tertiary mt-0.5">→ {node.priority}</div>
    </div>
  );
}

export function AiFallbackNodeView({ data, selected }: NodeProps<RuleNode>) {
  return (
    <div className={`${baseNode} border-dashed border-border-primary bg-bg-secondary ${selected ? "ring-2 ring-accent" : ""}`}>
      <Handle type="target" position={Position.Top} className="!bg-border-primary" />
      <div className="font-semibold">{data.node.label ?? "AI fallback"}</div>
      <div className="text-[10px] text-text-tertiary mt-0.5">Let the AI decide</div>
    </div>
  );
}
