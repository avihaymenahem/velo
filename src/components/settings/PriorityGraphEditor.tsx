import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  type Edge,
  type Connection,
  type NodeChangeset,
  type EdgeChangeset,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { X, Trash2, Plus, Play, Save, RotateCcw, ArrowLeft, CheckCircle2, AlertTriangle } from "lucide-react";
import { useT } from "@/i18n";
import { useAccountStore } from "@/stores/accountStore";
import { Button } from "@/components/ui/Button";
import { PRIORITY_LABELS, type ThreadPriority } from "@/services/db/threadPriorities";
import { buildDefaultRuleGraph } from "@/services/priority/defaultGraph";
import { getRuleGraph, saveRuleGraph } from "@/services/db/priorityGraph";
import { validateRuleGraph, graphHasErrors } from "@/services/priority/graphValidation";
import { runRuleGraphTest, applyRuleGraphToInbox, type RuleTestResult } from "@/services/priority/graphTestRun";
import type {
  ConditionClause,
  ConditionField,
  RuleGraph,
  RuleGraphNode,
} from "@/services/priority/graphTypes";
import {
  StartNodeView,
  ConditionNodeView,
  PriorityNodeView,
  AiFallbackNodeView,
  clauseSummary,
  type RuleNode,
} from "./PriorityGraphNode";

type Phase = "edit" | "result";

const CONDITION_FIELDS: { value: ConditionField; label: string }[] = [
  { value: "subjectContains", label: "Subject contains" },
  { value: "subjectMatches", label: "Subject matches (regex)" },
  { value: "fromEquals", label: "From equals" },
  { value: "domainEquals", label: "Domain equals" },
  { value: "categoryIn", label: "Category is" },
  { value: "isVipSender", label: "Is VIP sender" },
  { value: "isFrequentContact", label: "Is frequent contact" },
  { value: "neverReplied", label: "Never replied" },
  { value: "receivedCountAtLeast", label: "Received at least N" },
  { value: "hasAttachment", label: "Has attachment" },
];

const VALUE_FIELDS = new Set<ConditionField>([
  "subjectContains",
  "fromEquals",
  "domainEquals",
  "categoryIn",
]);

const nodeTypes: NodeTypes = {
  start: StartNodeView,
  condition: ConditionNodeView,
  priority: PriorityNodeView,
  ai_fallback: AiFallbackNodeView,
};

const PRIORITY_OPTIONS: ThreadPriority[] = ["urgent", "action", "fyi", "low"];

let seq = 0;
function nextId(prefix: string): string {
  seq += 1;
  return `${prefix}_${Date.now()}_${seq}`;
}

function toRfNodes(graph: RuleGraph, selectedId: string | null): RuleNode[] {
  return graph.nodes.map((n) => ({
    id: n.id,
    type: n.type,
    position: n.position,
    data: { node: n },
    selected: n.id === selectedId,
  }));
}

function toRfEdges(graph: RuleGraph): Edge[] {
  return graph.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle,
    type: "smoothstep",
    label: e.sourceHandle === "true" ? "TRUE" : e.sourceHandle === "false" ? "FALSE" : undefined,
    labelStyle: { fontSize: 9, fill: "var(--color-text-tertiary)" },
    style: { stroke: "var(--color-border-primary)" },
  }));
}

export function PriorityGraphEditor({ onClose }: { onClose: () => void }) {
  const t = useT();
  const account = useAccountStore((s) => s.accounts.find((a) => a.isActive));
  const [graph, setGraph] = useState<RuleGraph>(() => buildDefaultRuleGraph());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("edit");
  const [testResult, setTestResult] = useState<RuleTestResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getRuleGraph()
      .then((g) => {
        if (alive) setGraph(g);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const issues = useMemo(() => validateRuleGraph(graph), [graph]);
  const hasErrors = graphHasErrors(issues);
  const selected = graph.nodes.find((n) => n.id === selectedId) ?? null;

  const rfNodes = useMemo(() => toRfNodes(graph, selectedId), [graph, selectedId]);
  const rfEdges = useMemo(() => toRfEdges(graph), [graph]);

  const updateNode = useCallback((id: string, patch: Partial<RuleGraphNode>) => {
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === id ? ({ ...n, ...patch } as RuleGraphNode) : n)),
    }));
  }, []);

  const handleNodesChange = useCallback((changes: NodeChangeset<RuleNode>) => {
    setGraph((prev) => {
      let nodes = prev.nodes;
      let edges = prev.edges;
      for (const ch of changes) {
        if (ch.type === "position" && ch.position) {
          nodes = nodes.map((n) => (n.id === ch.id ? { ...n, position: ch.position! } : n));
        } else if (ch.type === "remove") {
          nodes = nodes.filter((n) => n.id !== ch.id);
          edges = edges.filter((e) => e.source !== ch.id && e.target !== ch.id);
        }
      }
      return nodes === prev.nodes && edges === prev.edges ? prev : { ...prev, nodes, edges };
    });
  }, []);

  const handleEdgesChange = useCallback((changes: EdgeChangeset<Edge>) => {
    setGraph((prev) => {
      let edges = prev.edges;
      for (const ch of changes) {
        if (ch.type === "remove") edges = edges.filter((e) => e.id !== ch.id);
      }
      return edges === prev.edges ? prev : { ...prev, edges };
    });
  }, []);

  const handleConnect = useCallback((c: Connection) => {
    if (!c.source || !c.target) return;
    const handle = c.sourceHandle === "true" || c.sourceHandle === "false" ? c.sourceHandle : undefined;
    setGraph((prev) => {
      let edges = prev.edges;
      if (handle) {
        edges = edges.filter((e) => !(e.source === c.source && e.sourceHandle === handle));
      }
      const id = nextId("e");
      edges = [
        ...edges,
        {
          id,
          source: c.source!,
          target: c.target!,
          ...(handle ? { sourceHandle: handle } : {}),
        },
      ];
      return { ...prev, edges };
    });
  }, []);

  const addNode = useCallback((type: RuleGraphNode["type"]) => {
    const id = nextId(type);
    const node: RuleGraphNode =
      type === "condition"
        ? {
            id,
            type: "condition",
            label: t("Condition"),
            match: "all",
            clauses: [{ field: "subjectContains", values: [] }],
            position: { x: 80, y: 80 },
          }
        : type === "priority"
          ? { id, type: "priority", label: t("Priority"), priority: "fyi", position: { x: 80, y: 80 } }
          : type === "ai_fallback"
            ? { id, type: "ai_fallback", label: t("AI fallback"), position: { x: 80, y: 80 } }
            : { id, type: "start", label: t("Start"), position: { x: 80, y: 80 } };
    setGraph((prev) => ({ ...prev, nodes: [...prev.nodes, node] }));
    setSelectedId(id);
  }, [t]);

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    const node = graph.nodes.find((n) => n.id === selectedId);
    if (!node || node.type === "start") return;
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => n.id !== selectedId),
      edges: prev.edges.filter((e) => e.source !== selectedId && e.target !== selectedId),
    }));
    setSelectedId(null);
  }, [graph.nodes, selectedId]);

  const resetDefault = useCallback(() => {
    setGraph(buildDefaultRuleGraph());
    setSelectedId(null);
    setMessage(t("Restored the built-in rules"));
  }, [t]);

  const startTest = useCallback(async () => {
    if (!account) {
      setMessage(t("Add an account first"));
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await runRuleGraphTest(graph, account.id, 120);
      setTestResult(result);
      setPhase("result");
    } catch (err) {
      console.error(err);
      setMessage(t("Test run failed"));
    } finally {
      setBusy(false);
    }
  }, [account, graph, t]);

  const confirmSave = useCallback(async () => {
    if (hasErrors) return;
    setBusy(true);
    try {
      await saveRuleGraph(graph);
      setMessage(t("Saved and enabled"));
      onClose();
    } catch (err) {
      console.error(err);
      setMessage(t("Save failed"));
    } finally {
      setBusy(false);
    }
  }, [graph, hasErrors, onClose, t]);

  const applyToInbox = useCallback(async () => {
    if (!account) {
      setMessage(t("Add an account first"));
      return;
    }
    setBusy(true);
    try {
      const res = await applyRuleGraphToInbox(graph, account.id, 500);
      setMessage(t("Re-graded {count} emails ({skipped} kept manual)", { count: res.updated, skipped: res.skippedManual }));
    } catch (err) {
      console.error(err);
      setMessage(t("Apply failed"));
    } finally {
      setBusy(false);
    }
  }, [account, graph, t]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-bg-primary">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-border-primary">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-text-primary">{t("Action Rules")}</h2>
          <p className="text-xs text-text-tertiary truncate">
            {t("Decide how each inbox email is sorted into Urgent, Action, FYI, or Low. Needs Action shows only unread Urgent and Action mail.")}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button variant="ghost" size="sm" icon={<RotateCcw size={14} />} onClick={resetDefault}>
            {t("Reset to default")}
          </Button>
          <Button variant="secondary" size="sm" icon={<Play size={14} />} onClick={startTest} disabled={busy}>
            {t("Test run")}
          </Button>
          <Button
            variant="primary"
            size="sm"
            icon={<Save size={14} />}
            onClick={phase === "result" ? confirmSave : startTest}
            disabled={busy || hasErrors}
            title={hasErrors ? t("Fix the errors before saving") : undefined}
          >
            {phase === "result" ? t("Confirm & save") : t("Save (runs a test first)")}
          </Button>
          <Button variant="ghost" size="sm" iconOnly icon={<X size={16} />} onClick={onClose} aria-label={t("Close")} />
        </div>
      </div>

      {message && (
        <div className="px-5 py-2 text-xs text-text-secondary bg-bg-secondary border-b border-border-primary">
          {message}
        </div>
      )}

      {phase === "result" && testResult ? (
        <TestResultPanel
          result={testResult}
          onBack={() => setPhase("edit")}
          onConfirm={confirmSave}
          onApply={applyToInbox}
          busy={busy}
        />
      ) : (
        <div className="flex flex-1 min-h-0">
          {/* Canvas */}
          <div className="flex-1 min-w-0 relative">
            <ReactFlow
              nodes={rfNodes}
              edges={rfEdges}
              nodeTypes={nodeTypes}
              onNodesChange={handleNodesChange}
              onEdgesChange={handleEdgesChange}
              onConnect={handleConnect}
              onNodeClick={(_, node) => setSelectedId(node.id)}
              onPaneClick={() => setSelectedId(null)}
              fitView
              defaultEdgeOptions={{ type: "smoothstep" }}
              proOptions={{ hideAttribution: false }}
            >
              <Background gap={18} size={1} />
              <Controls showInteractive={false} />
            </ReactFlow>
            <div className="absolute top-3 left-3 flex flex-col gap-1.5 z-10">
              <Button variant="secondary" size="xs" icon={<Plus size={12} />} onClick={() => addNode("condition")}>
                {t("Condition")}
              </Button>
              <Button variant="secondary" size="xs" icon={<Plus size={12} />} onClick={() => addNode("priority")}>
                {t("Priority")}
              </Button>
              <Button variant="secondary" size="xs" icon={<Plus size={12} />} onClick={() => addNode("ai_fallback")}>
                {t("AI fallback")}
              </Button>
            </div>
          </div>

          {/* Inspector + validation */}
          <div className="w-[320px] shrink-0 border-l border-border-primary overflow-y-auto p-4 space-y-4 bg-bg-secondary">
            {selected ? (
              <NodeInspector node={selected} onChange={(patch) => updateNode(selected.id, patch)} onDelete={deleteSelected} />
            ) : (
              <p className="text-xs text-text-tertiary">{t("Select a node to edit it. Drag from a condition's TRUE/FALSE handles to connect branches.")}</p>
            )}

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-text-tertiary mb-2">{t("Checks")}</h3>
              {issues.length === 0 ? (
                <p className="text-xs text-text-tertiary flex items-center gap-1">
                  <CheckCircle2 size={13} className="text-success" /> {t("No problems found")}
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {issues.map((issue, i) => (
                    <li key={i}>
                      <button
                        className={`text-left text-xs flex gap-1.5 ${issue.level === "error" ? "text-danger" : "text-warning"}`}
                        onClick={() => issue.nodeId && setSelectedId(issue.nodeId)}
                      >
                        <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                        <span>{t(issue.message)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function NodeInspector({
  node,
  onChange,
  onDelete,
}: {
  node: RuleGraphNode;
  onChange: (patch: Partial<RuleGraphNode>) => void;
  onDelete: () => void;
}) {
  const t = useT();
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-text-tertiary">
          {node.type === "condition"
            ? t("Condition")
            : node.type === "priority"
              ? t("Priority")
              : node.type === "ai_fallback"
                ? t("AI fallback")
                : t("Start")}
        </h3>
        {node.type !== "start" && (
          <Button variant="ghost" size="xs" icon={<Trash2 size={12} />} onClick={onDelete}>
            {t("Delete")}
          </Button>
        )}
      </div>

      <label className="block">
        <span className="text-[11px] text-text-tertiary">{t("Label")}</span>
        <input
          className="mt-1 w-full rounded border border-border-primary bg-bg-primary px-2 py-1 text-xs text-text-primary outline-none focus:border-accent"
          value={node.label ?? ""}
          onChange={(e) => onChange({ label: e.target.value })}
        />
      </label>

      {node.type === "condition" && <ConditionEditor node={node} onChange={onChange} />}
      {node.type === "priority" && <PriorityEditor node={node} onChange={onChange} />}
    </div>
  );
}

function ConditionEditor({
  node,
  onChange,
}: {
  node: Extract<RuleGraphNode, { type: "condition" }>;
  onChange: (patch: Partial<RuleGraphNode>) => void;
}) {
  const t = useT();
  const setClauses = (clauses: ConditionClause[]) => onChange({ clauses } as Partial<RuleGraphNode>);

  const updateClause = (idx: number, patch: Partial<ConditionClause>) => {
    setClauses(node.clauses.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  };

  return (
    <div className="space-y-2">
      <label className="block">
        <span className="text-[11px] text-text-tertiary">{t("Match")}</span>
        <select
          className="mt-1 w-full rounded border border-border-primary bg-bg-primary px-2 py-1 text-xs text-text-primary outline-none focus:border-accent"
          value={node.match}
          onChange={(e) => onChange({ match: e.target.value as "all" | "any" } as Partial<RuleGraphNode>)}
        >
          <option value="all">{t("All checks (AND)")}</option>
          <option value="any">{t("Any check (OR)")}</option>
        </select>
      </label>

      {node.clauses.map((clause, idx) => (
        <div key={idx} className="rounded border border-border-primary p-2 space-y-1.5 bg-bg-primary">
          <div className="flex items-center gap-1.5">
            <select
              className="flex-1 rounded border border-border-primary bg-bg-secondary px-1.5 py-1 text-[11px] text-text-primary outline-none focus:border-accent"
              value={clause.field}
              onChange={(e) => updateClause(idx, { field: e.target.value as ConditionField, values: undefined, pattern: undefined, number: undefined })}
            >
              {CONDITION_FIELDS.map((f) => (
                <option key={f.value} value={f.value}>
                  {t(f.label)}
                </option>
              ))}
            </select>
            <button
              className="p-1 text-text-tertiary hover:text-danger"
              onClick={() => setClauses(node.clauses.filter((_, i) => i !== idx))}
              aria-label={t("Remove")}
            >
              <X size={12} />
            </button>
          </div>

          {VALUE_FIELDS.has(clause.field) && (
            <input
              className="w-full rounded border border-border-primary bg-bg-secondary px-1.5 py-1 text-[11px] text-text-primary outline-none focus:border-accent"
              placeholder={t("Comma-separated values")}
              value={(clause.values ?? []).join(", ")}
              onChange={(e) =>
                updateClause(idx, {
                  values: e.target.value.split(",").map((v) => v.trim()),
                })
              }
            />
          )}
          {clause.field === "subjectMatches" && (
            <input
              className="w-full rounded border border-border-primary bg-bg-secondary px-1.5 py-1 text-[11px] font-mono text-text-primary outline-none focus:border-accent"
              placeholder="regex"
              value={clause.pattern ?? ""}
              onChange={(e) => updateClause(idx, { pattern: e.target.value })}
            />
          )}
          {clause.field === "receivedCountAtLeast" && (
            <input
              type="number"
              className="w-full rounded border border-border-primary bg-bg-secondary px-1.5 py-1 text-[11px] text-text-primary outline-none focus:border-accent"
              value={clause.number ?? 0}
              onChange={(e) => updateClause(idx, { number: Number(e.target.value) || 0 })}
            />
          )}
        </div>
      ))}

      <Button
        variant="secondary"
        size="xs"
        icon={<Plus size={12} />}
        onClick={() => setClauses([...node.clauses, { field: "subjectContains", values: [] }])}
      >
        {t("Add check")}
      </Button>
    </div>
  );
}

function PriorityEditor({
  node,
  onChange,
}: {
  node: Extract<RuleGraphNode, { type: "priority" }>;
  onChange: (patch: Partial<RuleGraphNode>) => void;
}) {
  const t = useT();
  return (
    <div className="space-y-2">
      <label className="block">
        <span className="text-[11px] text-text-tertiary">{t("Priority")}</span>
        <select
          className="mt-1 w-full rounded border border-border-primary bg-bg-primary px-2 py-1 text-xs text-text-primary outline-none focus:border-accent"
          value={node.priority}
          onChange={(e) => onChange({ priority: e.target.value as ThreadPriority } as Partial<RuleGraphNode>)}
        >
          {PRIORITY_OPTIONS.map((p) => (
            <option key={p} value={p}>
              {t(PRIORITY_LABELS[p])}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-[11px] text-text-tertiary">{t("Reason (shown on the thread)")}</span>
        <input
          className="mt-1 w-full rounded border border-border-primary bg-bg-primary px-2 py-1 text-xs text-text-primary outline-none focus:border-accent"
          value={node.reason ?? ""}
          placeholder="{category} email"
          onChange={(e) => onChange({ reason: e.target.value } as Partial<RuleGraphNode>)}
        />
      </label>
    </div>
  );
}

function TestResultPanel({
  result,
  onBack,
  onConfirm,
  onApply,
  busy,
}: {
  result: RuleTestResult;
  onBack: () => void;
  onConfirm: () => void;
  onApply: () => void;
  busy: boolean;
}) {
  const t = useT();
  const [showAll, setShowAll] = useState(false);
  const samples = showAll ? result.samples : result.samples.slice(0, 40);
  const changedCount = result.samples.filter((s) => s.changed).length;

  const countCards: { key: ThreadPriority | "ai"; label: string; tone: string }[] = [
    { key: "urgent", label: t("Urgent"), tone: "text-danger" },
    { key: "action", label: t("Action Needed"), tone: "text-warning" },
    { key: "fyi", label: t("FYI"), tone: "text-accent" },
    { key: "low", label: t("Low Priority"), tone: "text-text-secondary" },
    { key: "ai", label: t("AI decides"), tone: "text-text-tertiary" },
  ];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-text-primary">{t("Test run · most recent {count} emails", { count: result.total })}</h3>
          <p className="text-xs text-text-tertiary mt-0.5">{t("{changed} would change priority", { changed: changedCount })}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" icon={<ArrowLeft size={14} />} onClick={onBack}>
            {t("Back to editing")}
          </Button>
          <Button variant="secondary" size="sm" onClick={onApply} disabled={busy}>
            {t("Apply to inbox")}
          </Button>
          <Button variant="primary" size="sm" icon={<CheckCircle2 size={14} />} onClick={onConfirm} disabled={busy}>
            {t("Confirm & save")}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-5 gap-2">
        {countCards.map((c) => (
          <div key={c.key} className="rounded-lg border border-border-primary bg-bg-secondary px-3 py-2">
            <div className="text-[11px] text-text-tertiary">{c.label}</div>
            <div className={`text-lg font-semibold ${c.tone}`}>{result.counts[c.key]}</div>
          </div>
        ))}
      </div>

      {result.ruleHits.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-text-tertiary mb-2">{t("Rule hits")}</h4>
          <div className="flex flex-wrap gap-1.5">
            {result.ruleHits.map((hit) => (
              <span key={hit.nodeId} className="rounded-full border border-border-primary bg-bg-secondary px-2 py-0.5 text-[11px] text-text-secondary">
                {hit.label} · {hit.count}
              </span>
            ))}
          </div>
        </div>
      )}

      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wider text-text-tertiary mb-2">{t("Samples")}</h4>
        <div className="overflow-x-auto rounded border border-border-primary">
          <table className="w-full text-xs">
            <thead className="bg-bg-secondary text-text-tertiary">
              <tr>
                <th className="text-left px-2 py-1.5 font-medium">{t("Subject")}</th>
                <th className="text-left px-2 py-1.5 font-medium">{t("From")}</th>
                <th className="text-left px-2 py-1.5 font-medium">{t("Result")}</th>
                <th className="text-left px-2 py-1.5 font-medium">{t("Reason")}</th>
              </tr>
            </thead>
            <tbody>
              {samples.map((s) => (
                <tr key={s.threadId} className={`border-t border-border-primary ${s.changed ? "bg-warning/5" : ""}`}>
                  <td className="px-2 py-1.5 max-w-[260px] truncate" title={s.subject}>{s.subject || t("(no subject)")}</td>
                  <td className="px-2 py-1.5 max-w-[180px] truncate" title={s.fromAddress}>{s.fromAddress}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap">
                    {s.predicted ? (
                      <span className="font-medium">{t(PRIORITY_LABELS[s.predicted])}</span>
                    ) : (
                      <span className="text-text-tertiary">{t("AI decides")}</span>
                    )}
                    {s.viaSenderRule && <span className="ml-1 text-[10px] text-accent">({t("sender rule")})</span>}
                  </td>
                  <td className="px-2 py-1.5 text-text-tertiary max-w-[180px] truncate" title={s.reason}>{t(s.reason)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {result.samples.length > 40 && (
          <button className="mt-2 text-xs text-accent hover:underline" onClick={() => setShowAll((v) => !v)}>
            {showAll ? t("Show fewer") : t("Show all {count}", { count: result.samples.length })}
          </button>
        )}
      </div>
    </div>
  );
}

// Re-exported so the settings entry can surface a one-line summary if needed.
export { clauseSummary };
