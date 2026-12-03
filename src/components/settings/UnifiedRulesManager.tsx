import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Plus,
  Trash2,
  Pencil,
  ChevronUp,
  ChevronDown,
  Check,
  X,
} from "lucide-react";
import {
  getRules,
  insertRule,
  updateRule,
  deleteRule,
} from "@/services/db/rules";
import type { UnifiedRule, RuleAction, RuleOrigin } from "@/services/rules/types";
import {
  RULE_FIELDS,
  RULE_OPERATORS,
  type RuleCondition,
  type RuleField,
  type RuleOperator,
} from "@/services/classifier/ruleEvaluator";
import { useCategoryStore } from "@/stores/categoryStore";
import {
  getCategoryRules,
  insertCategoryRule,
  updateCategoryRule,
  deleteCategoryRule,
} from "@/services/db/categoryRules";

function categoryOf(rule: UnifiedRule): string | null {
  const a = rule.actions.find((x) => x.type === "setCategory");
  return a && a.type === "setCategory" ? a.category : null;
}

async function syncCategoryMirror(rule: UnifiedRule): Promise<void> {
  const category = categoryOf(rule);
  if (!category) return;
  const exists = (await getCategoryRules()).some((r) => r.id === rule.id);
  const cr = {
    id: rule.id,
    position: rule.position,
    enabled: rule.enabled,
    matchAll: rule.matchAll,
    conditions: rule.conditions,
    category,
    createdBy: rule.createdBy,
    createdAt: rule.createdAt,
  };
  if (exists) await updateCategoryRule(cr);
  else await insertCategoryRule(cr);
}

const ORIGIN_META: Record<RuleOrigin, { label: string; cls: string }> = {
  category: { label: "分类", cls: "bg-accent/15 text-accent" },
  filter: { label: "过滤器", cls: "bg-blue-500/15 text-blue-500" },
  smart: { label: "智能标签", cls: "bg-purple-500/15 text-purple-500" },
  user: { label: "自定义", cls: "bg-bg-tertiary text-text-secondary" },
};

const ACTION_TYPES: { value: RuleAction["type"]; label: string }[] = [
  { value: "setCategory", label: "归入分类" },
  { value: "label", label: "打/移除标签" },
  { value: "archive", label: "归档" },
  { value: "star", label: "加星标" },
  { value: "markRead", label: "标为已读" },
  { value: "trash", label: "移到垃圾箱" },
  { value: "notify", label: "通知" },
  { value: "smartLabel", label: "智能标签 (AI)" },
];

function fieldLabel(field: string): string {
  return RULE_FIELDS.find((f) => f.value === field)?.label ?? field;
}

function operatorLabel(op: string): string {
  return RULE_OPERATORS.find((o) => o.value === op)?.label ?? op;
}

function actionSummary(action: RuleAction): string {
  switch (action.type) {
    case "setCategory":
      return `归入「${action.category || "?"}」`;
    case "label":
      return action.remove ? `移除标签 ${action.labelId || "?"}` : `打标签 ${action.labelId || "?"}`;
    case "archive":
      return "归档";
    case "star":
      return "加星标";
    case "markRead":
      return "标为已读";
    case "trash":
      return "移到垃圾箱";
    case "notify":
      return "通知";
    case "smartLabel":
      return `智能标签 ${action.labelId || "?"}`;
    default:
      return "";
  }
}

function summarize(rule: UnifiedRule): string {
  const cond =
    rule.conditions.length === 0
      ? "（无条件）"
      : rule.conditions
          .map((c) => {
            const value =
              c.field === "has_attachment" ? "" : ` ${c.value.split(/[\n,]+/).filter(Boolean).join(" / ")}`;
            return `${fieldLabel(c.field)} ${operatorLabel(c.operator)}${value}`;
          })
          .join(rule.matchAll ? " 且 " : " 或 ");
  const acts = rule.actions.length ? rule.actions.map(actionSummary).join("，") : "（无动作）";
  return `当 ${cond} → ${acts}`;
}

function makeAction(type: RuleAction["type"]): RuleAction {
  switch (type) {
    case "setCategory":
      return { type: "setCategory", category: "" };
    case "label":
      return { type: "label", labelId: "" };
    case "archive":
      return { type: "archive" };
    case "star":
      return { type: "star" };
    case "markRead":
      return { type: "markRead" };
    case "trash":
      return { type: "trash" };
    case "notify":
      return { type: "notify" };
    case "smartLabel":
      return { type: "smartLabel", labelId: "", description: "" };
    default:
      return { type: "archive" };
  }
}

function Switch({ checked, onToggle }: { checked: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`w-9 h-5 rounded-full transition-colors relative shrink-0 ${checked ? "bg-accent" : "bg-bg-tertiary"}`}
      aria-pressed={checked}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${checked ? "translate-x-4" : ""}`}
      />
    </button>
  );
}

export function UnifiedRulesManager() {
  const categories = useCategoryStore((s) => s.categories);
  const [rules, setRules] = useState<UnifiedRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [originFilter, setOriginFilter] = useState<RuleOrigin | "all">("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<UnifiedRule | null>(null);

  const load = useCallback(async () => {
    const all = await getRules();
    setRules(all);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const sorted = useMemo(
    () => [...rules].sort((a, b) => a.position - b.position || (a.createdAt ?? 0) - (b.createdAt ?? 0)),
    [rules],
  );
  const visible = useMemo(
    () => (originFilter === "all" ? sorted : sorted.filter((r) => r.origin === originFilter)),
    [sorted, originFilter],
  );

  const toggle = async (rule: UnifiedRule) => {
    const next = { ...rule, enabled: !rule.enabled };
    await updateRule(next);
    await syncCategoryMirror(next);
    await useCategoryStore.getState().refresh();
    await load();
  };

  const move = async (rule: UnifiedRule, dir: -1 | 1) => {
    const order = [...sorted];
    const idx = order.findIndex((r) => r.id === rule.id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= order.length) return;
    const a = order[idx];
    const b = order[target];
    if (!a || !b) return;
    order[idx] = b;
    order[target] = a;
    await Promise.all(
      order.map((r, i) => (r.position === i ? Promise.resolve() : updateRule({ ...r, position: i }))),
    );
    for (let i = 0; i < order.length; i += 1) {
      const r = order[i];
      if (r) await syncCategoryMirror({ ...r, position: i });
    }
    await useCategoryStore.getState().refresh();
    await load();
  };

  const remove = async (rule: UnifiedRule) => {
    await deleteRule(rule.id);
    if (categoryOf(rule)) await deleteCategoryRule(rule.id);
    await useCategoryStore.getState().refresh();
    if (editingId === rule.id) {
      setEditingId(null);
      setDraft(null);
    }
    await load();
  };

  const startEdit = (rule: UnifiedRule) => {
    setEditingId(rule.id);
    setDraft(JSON.parse(JSON.stringify(rule)) as UnifiedRule);
  };

  const startNew = () => {
    const id = `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setEditingId(id);
    setDraft({
      id,
      accountId: null,
      name: "新规则",
      position: sorted.length,
      enabled: true,
      matchAll: true,
      conditions: [{ field: "from", operator: "contains", value: "" }],
      actions: [{ type: "setCategory", category: categories[0] ?? "" }],
      origin: "user",
      createdBy: "user",
      createdAt: Math.floor(Date.now() / 1000),
    });
  };

  const save = async () => {
    if (!draft) return;
    const conditions = draft.conditions.filter(
      (c) => c.field === "has_attachment" || c.value.trim() !== "",
    );
    const actions = draft.actions.filter((a) => {
      if (a.type === "setCategory") return a.category.trim() !== "";
      if (a.type === "label" || a.type === "smartLabel") return a.labelId.trim() !== "";
      return true;
    });
    const rule: UnifiedRule = {
      ...draft,
      name: draft.name.trim() || "未命名规则",
      conditions,
      actions,
    };
    const exists = rules.some((r) => r.id === rule.id);
    if (exists) await updateRule(rule);
    else await insertRule(rule);
    await syncCategoryMirror(rule);
    await useCategoryStore.getState().refresh();
    setEditingId(null);
    setDraft(null);
    await load();
  };

  const patchDraft = (patch: Partial<UnifiedRule>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
  };

  const updateCondition = (index: number, patch: Partial<RuleCondition>) => {
    setDraft((d) => {
      if (!d) return d;
      const conditions = d.conditions.map((c, i) => (i === index ? { ...c, ...patch } : c));
      return { ...d, conditions };
    });
  };

  const addCondition = () => {
    setDraft((d) =>
      d ? { ...d, conditions: [...d.conditions, { field: "from", operator: "contains", value: "" }] } : d,
    );
  };

  const removeCondition = (index: number) => {
    setDraft((d) =>
      d ? { ...d, conditions: d.conditions.filter((_, i) => i !== index) } : d,
    );
  };

  const updateAction = (index: number, patch: Partial<RuleAction>) => {
    setDraft((d) => {
      if (!d) return d;
      const actions = d.actions.map((a, i) => (i === index ? ({ ...a, ...patch } as RuleAction) : a));
      return { ...d, actions };
    });
  };

  const changeActionType = (index: number, type: RuleAction["type"]) => {
    setDraft((d) => {
      if (!d) return d;
      const actions = d.actions.map((a, i) => (i === index ? makeAction(type) : a));
      return { ...d, actions };
    });
  };

  const addAction = () => {
    setDraft((d) => (d ? { ...d, actions: [...d.actions, makeAction("setCategory")] } : d));
  };

  const removeAction = (index: number) => {
    setDraft((d) => (d ? { ...d, actions: d.actions.filter((_, i) => i !== index) } : d));
  };

  const renderEditor = () => {
    if (!draft) return null;
    return (
      <div className="pl-6 pr-3 py-3 border-t border-border-secondary bg-bg-tertiary/40 space-y-3">
        <div className="flex items-center gap-2">
          <input
            value={draft.name}
            onChange={(e) => patchDraft({ name: e.target.value })}
            placeholder="规则名称"
            className="flex-1 text-sm bg-bg-primary border border-border-primary rounded px-2 py-1"
          />
          <button
            type="button"
            onClick={() => patchDraft({ matchAll: !draft.matchAll })}
            className="text-xs px-2 py-1 rounded bg-bg-secondary border border-border-primary"
            title="切换 且 / 或"
          >
            {draft.matchAll ? "满足全部 (且)" : "满足任一 (或)"}
          </button>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium text-text-tertiary">条件</div>
          {draft.conditions.map((c, i) => {
            const boolField = c.field === "has_attachment";
            return (
              <div key={i} className="flex items-center gap-1.5">
                <select
                  value={c.field}
                  onChange={(e) => updateCondition(i, { field: e.target.value as RuleField })}
                  className="text-xs bg-bg-primary border border-border-primary rounded px-1.5 py-1"
                >
                  {RULE_FIELDS.map((f) => (
                    <option key={f.value} value={f.value}>{f.label}</option>
                  ))}
                </select>
                <select
                  value={c.operator}
                  onChange={(e) => updateCondition(i, { operator: e.target.value as RuleOperator })}
                  className="text-xs bg-bg-primary border border-border-primary rounded px-1.5 py-1"
                >
                  {RULE_OPERATORS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
                {!boolField && (
                  <input
                    value={c.value}
                    onChange={(e) => updateCondition(i, { value: e.target.value })}
                    placeholder="值（多值换行/逗号分隔）"
                    className="flex-1 text-xs bg-bg-primary border border-border-primary rounded px-2 py-1"
                  />
                )}
                <button type="button" onClick={() => removeCondition(i)} className="text-text-tertiary hover:text-danger">
                  <X size={14} />
                </button>
              </div>
            );
          })}
          <button type="button" onClick={addCondition} className="text-xs text-accent flex items-center gap-1">
            <Plus size={12} /> 添加条件
          </button>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium text-text-tertiary">动作</div>
          {draft.actions.map((a, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <select
                value={a.type}
                onChange={(e) => changeActionType(i, e.target.value as RuleAction["type"])}
                className="text-xs bg-bg-primary border border-border-primary rounded px-1.5 py-1"
              >
                {ACTION_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
              {a.type === "setCategory" && (
                <select
                  value={a.category}
                  onChange={(e) => updateAction(i, { category: e.target.value })}
                  className="text-xs bg-bg-primary border border-border-primary rounded px-1.5 py-1"
                >
                  <option value="">选择分类</option>
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              )}
              {a.type === "label" && (
                <>
                  <input
                    value={a.labelId}
                    onChange={(e) => updateAction(i, { labelId: e.target.value })}
                    placeholder="标签 ID"
                    className="flex-1 text-xs bg-bg-primary border border-border-primary rounded px-2 py-1"
                  />
                  <label className="text-xs text-text-secondary flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={Boolean(a.remove)}
                      onChange={(e) => updateAction(i, { remove: e.target.checked })}
                    />
                    移除
                  </label>
                </>
              )}
              {a.type === "smartLabel" && (
                <>
                  <input
                    value={a.labelId}
                    onChange={(e) => updateAction(i, { labelId: e.target.value })}
                    placeholder="标签 ID"
                    className="w-28 text-xs bg-bg-primary border border-border-primary rounded px-2 py-1"
                  />
                  <input
                    value={a.description}
                    onChange={(e) => updateAction(i, { description: e.target.value })}
                    placeholder="AI 描述"
                    className="flex-1 text-xs bg-bg-primary border border-border-primary rounded px-2 py-1"
                  />
                </>
              )}
              <button type="button" onClick={() => removeAction(i)} className="text-text-tertiary hover:text-danger">
                <X size={14} />
              </button>
            </div>
          ))}
          <button type="button" onClick={addAction} className="text-xs text-accent flex items-center gap-1">
            <Plus size={12} /> 添加动作
          </button>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={save}
            className="text-xs px-3 py-1 rounded bg-accent text-white flex items-center gap-1"
          >
            <Check size={13} /> 保存
          </button>
          <button
            type="button"
            onClick={() => { setEditingId(null); setDraft(null); }}
            className="text-xs px-3 py-1 rounded bg-bg-secondary border border-border-primary"
          >
            取消
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-text-primary">自动化规则</h2>
          <p className="text-xs text-text-tertiary mt-0.5">
            统一管理分类、过滤器与智能标签规则。按顺序评估，命中后执行对应动作。
          </p>
        </div>
        <button
          type="button"
          onClick={startNew}
          className="text-xs px-3 py-1.5 rounded bg-accent text-white flex items-center gap-1"
        >
          <Plus size={14} /> 新建规则
        </button>
      </div>

      <div className="flex items-center gap-1.5 flex-wrap">
        {(["all", "category", "filter", "smart", "user"] as const).map((o) => (
          <button
            key={o}
            type="button"
            onClick={() => setOriginFilter(o)}
            className={`text-xs px-2.5 py-1 rounded-full border ${
              originFilter === o
                ? "bg-accent text-white border-accent"
                : "bg-bg-secondary border-border-primary text-text-secondary"
            }`}
          >
            {o === "all" ? "全部" : ORIGIN_META[o].label}
            <span className="ml-1 opacity-70">
              {o === "all" ? rules.length : rules.filter((r) => r.origin === o).length}
            </span>
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-sm text-text-tertiary py-6 text-center">加载中…</div>
      ) : visible.length === 0 ? (
        <div className="text-sm text-text-tertiary py-6 text-center">暂无规则</div>
      ) : (
        <div className="border border-border-primary rounded-lg overflow-hidden divide-y divide-border-secondary">
          {visible.map((rule) => {
            const meta = ORIGIN_META[rule.origin] ?? ORIGIN_META.user;
            const editing = editingId === rule.id;
            return (
              <div key={rule.id}>
                <div className="flex items-center gap-2.5 px-3 py-2.5">
                  <Switch checked={rule.enabled} onToggle={() => void toggle(rule)} />
                  <span className={`text-[0.625rem] px-1.5 py-0.5 rounded-full shrink-0 ${meta.cls}`}>
                    {meta.label}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-text-primary truncate">{rule.name}</div>
                    <div className="text-xs text-text-tertiary truncate">{summarize(rule)}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button type="button" onClick={() => void move(rule, -1)} className="p-1 text-text-tertiary hover:text-text-primary" title="上移">
                      <ChevronUp size={14} />
                    </button>
                    <button type="button" onClick={() => void move(rule, 1)} className="p-1 text-text-tertiary hover:text-text-primary" title="下移">
                      <ChevronDown size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => (editing ? (setEditingId(null), setDraft(null)) : startEdit(rule))}
                      className="p-1 text-text-tertiary hover:text-accent"
                      title="编辑"
                    >
                      <Pencil size={14} />
                    </button>
                    <button type="button" onClick={() => void remove(rule)} className="p-1 text-text-tertiary hover:text-danger" title="删除">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                {editing && renderEditor()}
              </div>
            );
          })}
        </div>
      )}

      {editingId !== null && !rules.some((r) => r.id === editingId) && (
        <div className="border border-border-primary rounded-lg overflow-hidden">{renderEditor()}</div>
      )}
    </div>
  );
}

export type { RuleField, RuleOperator };
