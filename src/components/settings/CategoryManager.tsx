import { useEffect, useState } from "react";
import {
  Plus,
  Trash2,
  Pencil,
  ChevronUp,
  ChevronDown,
  Check,
  X,
  Sparkles,
  ShieldCheck,
  Star,
} from "lucide-react";
import { useCategoryStore } from "@/stores/categoryStore";
import { getSetting, setSetting } from "@/services/db/settings";
import {
  RULE_FIELDS,
  RULE_OPERATORS,
  type CategoryRule,
  type RuleCondition,
  type RuleField,
  type RuleOperator,
} from "@/services/classifier/ruleEvaluator";

type AiLevel = "conservative" | "balanced" | "aggressive";

const AI_LEVELS: { value: AiLevel; label: string; hint: string }[] = [
  { value: "conservative", label: "保守", hint: "更少自动归类" },
  { value: "balanced", label: "均衡", hint: "推荐" },
  { value: "aggressive", label: "积极", hint: "更多自动归类" },
];

interface RuleEditorState {
  id?: string;
  conditions: RuleCondition[];
  matchAll: boolean;
  category: string;
}

function fieldLabel(field: string): string {
  return RULE_FIELDS.find((f) => f.value === field)?.label ?? field;
}

function operatorLabel(op: string): string {
  return RULE_OPERATORS.find((o) => o.value === op)?.label ?? op;
}

function summarize(rule: CategoryRule): string {
  if (rule.conditions.length === 0) return "（无条件）";
  const joiner = rule.matchAll ? " 且 " : " 或 ";
  const parts = rule.conditions.map((c) => {
    const value =
      c.field === "list_unsubscribe"
        ? ""
        : ` ${c.value.split(/[\n,]+/).filter(Boolean).join(" / ")}`;
    return `${fieldLabel(c.field)} ${operatorLabel(c.operator)}${value}`;
  });
  return `当 ${parts.join(joiner)} → 归入「${rule.category}」`;
}

export function CategoryManager() {
  const details = useCategoryStore((s) => s.details);
  const rules = useCategoryStore((s) => s.rules);
  const loaded = useCategoryStore((s) => s.loaded);
  const load = useCategoryStore((s) => s.load);
  const addCategory = useCategoryStore((s) => s.addCategory);
  const renameCategory = useCategoryStore((s) => s.renameCategory);
  const updateCategory = useCategoryStore((s) => s.updateCategory);
  const deleteCategory = useCategoryStore((s) => s.deleteCategory);
  const moveCategory = useCategoryStore((s) => s.moveCategory);
  const setDefault = useCategoryStore((s) => s.setDefault);
  const addRule = useCategoryStore((s) => s.addRule);
  const updateRule = useCategoryStore((s) => s.updateRule);
  const deleteRule = useCategoryStore((s) => s.deleteRule);
  const toggleRule = useCategoryStore((s) => s.toggleRule);
  const moveRule = useCategoryStore((s) => s.moveRule);

  const [newName, setNewName] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [editingName, setEditingName] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState("");
  const [editor, setEditor] = useState<RuleEditorState | null>(null);
  const [aiEnabled, setAiEnabled] = useState(true);
  const [aiLevel, setAiLevel] = useState<AiLevel>("balanced");

  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);

  useEffect(() => {
    void (async () => {
      const enabled = await getSetting("ai_auto_categorize");
      setAiEnabled(enabled !== "false");
      const level = await getSetting("ai_classify_level");
      setAiLevel(
        level === "conservative" || level === "aggressive" ? level : "balanced",
      );
    })();
  }, []);

  const commitAdd = async () => {
    const result = await addCategory(newName);
    if (result.ok) {
      setNewName("");
      setAddError(null);
    } else {
      setAddError(
        result.error === "duplicate"
          ? "已存在同名分类"
          : result.error === "too_long"
            ? "名称过长"
            : "请输入分类名称",
      );
    }
  };

  const commitRename = async () => {
    if (!editingName) return;
    const result = await renameCategory(editingName, editingValue);
    if (result.ok) {
      setEditingName(null);
      setEditingValue("");
    }
  };

  const openAddRule = () => {
    setEditor({
      conditions: [{ field: "from_domain", operator: "is", value: "" }],
      matchAll: true,
      category: details[0]?.name ?? "Primary",
    });
  };

  const openEditRule = (rule: CategoryRule) => {
    setEditor({
      id: rule.id,
      conditions: rule.conditions.length
        ? rule.conditions.map((c) => ({ ...c }))
        : [{ field: "from_domain", operator: "is", value: "" }],
      matchAll: rule.matchAll,
      category: rule.category,
    });
  };

  const saveEditor = async () => {
    if (!editor) return;
    const conditions = editor.conditions.filter(
      (c) => c.field === "list_unsubscribe" || c.value.trim() !== "",
    );
    if (conditions.length === 0) return;
    if (editor.id) {
      const original = rules.find((r) => r.id === editor.id);
      if (!original) return;
      await updateRule({
        ...original,
        conditions,
        matchAll: editor.matchAll,
        category: editor.category,
      });
    } else {
      await addRule({ conditions, matchAll: editor.matchAll, category: editor.category });
    }
    setEditor(null);
  };

  const toggleAi = async (next: boolean) => {
    setAiEnabled(next);
    await setSetting("ai_auto_categorize", next ? "true" : "false");
  };

  const chooseLevel = async (level: AiLevel) => {
    setAiLevel(level);
    await setSetting("ai_classify_level", level);
  };

  return (
    <div className="max-w-3xl space-y-8">
      <div>
        <h2 className="text-lg font-semibold text-text-primary">分类管理</h2>
        <p className="mt-1 text-sm text-text-secondary">
          邮件按下面的「规则」从上到下匹配，命中即归入对应分类；未命中时由 AI
          判断，最后落到默认分类。手动调整过的邮件不会被规则或 AI 覆盖。
        </p>
      </div>

      {/* AI */}
      <section className="rounded-xl border border-border-primary bg-bg-secondary p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <Sparkles size={18} className="mt-0.5 text-accent" />
            <div>
              <div className="text-sm font-medium text-text-primary">AI 智能分类</div>
              <div className="text-xs text-text-secondary">
                未命中规则时，用本地模型智能判断（默认开启，本地优先）。
              </div>
            </div>
          </div>
          <Switch checked={aiEnabled} onChange={toggleAi} />
        </div>
        <div
          className={`mt-4 ${aiEnabled ? "" : "pointer-events-none opacity-40"}`}
        >
          <div className="mb-2 text-xs font-medium text-text-secondary">判定积极程度</div>
          <div className="inline-flex overflow-hidden rounded-lg border border-border-primary">
            {AI_LEVELS.map((level) => (
              <button
                key={level.value}
                type="button"
                onClick={() => chooseLevel(level.value)}
                className={`px-3 py-1.5 text-sm transition-colors ${
                  aiLevel === level.value
                    ? "bg-accent text-white"
                    : "bg-bg-primary text-text-secondary hover:bg-bg-hover"
                }`}
                title={level.hint}
              >
                {level.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Categories */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-text-primary">分类</h3>
          <span className="text-xs text-text-tertiary">从上到下的顺序即展示顺序</span>
        </div>

        <div className="space-y-2">
          {details.map((cat, index) => (
            <div
              key={cat.name}
              className="flex items-center gap-3 rounded-lg border border-border-primary bg-bg-secondary px-3 py-2"
            >
              <span
                className="h-3 w-3 shrink-0 rounded-full"
                style={{ backgroundColor: cat.color ?? "#6b7280" }}
              />
              {editingName === cat.name ? (
                <div className="flex flex-1 items-center gap-2">
                  <input
                    autoFocus
                    value={editingValue}
                    onChange={(e) => setEditingValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void commitRename();
                      if (e.key === "Escape") setEditingName(null);
                    }}
                    className="flex-1 rounded border border-border-primary bg-bg-primary px-2 py-1 text-sm"
                  />
                  <IconButton onClick={() => void commitRename()} title="保存">
                    <Check size={15} />
                  </IconButton>
                  <IconButton onClick={() => setEditingName(null)} title="取消">
                    <X size={15} />
                  </IconButton>
                </div>
              ) : (
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="truncate text-sm text-text-primary">{cat.name}</span>
                  {cat.isBuiltin && <Badge>内置</Badge>}
                  {cat.isDefault && (
                    <Badge tone="accent">
                      <Star size={10} className="mr-0.5 inline" />
                      默认
                    </Badge>
                  )}
                  {cat.description && (
                    <span className="truncate text-xs text-text-tertiary">
                      {cat.description}
                    </span>
                  )}
                </div>
              )}

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void updateCategory(cat.name, { archive: !cat.archive })}
                  className={`rounded px-2 py-1 text-xs ${
                    cat.archive
                      ? "bg-accent/15 text-accent"
                      : "text-text-tertiary hover:bg-bg-hover"
                  }`}
                  title="收到后自动归档"
                >
                  自动归档
                </button>
                <button
                  type="button"
                  onClick={() => void updateCategory(cat.name, { notify: !cat.notify })}
                  className={`rounded px-2 py-1 text-xs ${
                    cat.notify
                      ? "bg-accent/15 text-accent"
                      : "text-text-tertiary hover:bg-bg-hover"
                  }`}
                  title="通知提醒"
                >
                  通知
                </button>
                {!cat.isDefault && (
                  <IconButton onClick={() => void setDefault(cat.name)} title="设为默认">
                    <Star size={15} />
                  </IconButton>
                )}
                <IconButton
                  onClick={() => void moveCategory(cat.name, -1)}
                  disabled={index === 0}
                  title="上移"
                >
                  <ChevronUp size={15} />
                </IconButton>
                <IconButton
                  onClick={() => void moveCategory(cat.name, 1)}
                  disabled={index === details.length - 1}
                  title="下移"
                >
                  <ChevronDown size={15} />
                </IconButton>
                <IconButton
                  onClick={() => {
                    setEditingName(cat.name);
                    setEditingValue(cat.name);
                  }}
                  title="重命名"
                >
                  <Pencil size={15} />
                </IconButton>
                <IconButton
                  onClick={() => void deleteCategory(cat.name)}
                  disabled={cat.isDefault}
                  title={cat.isDefault ? "默认分类不可删除" : "删除"}
                >
                  <Trash2 size={15} />
                </IconButton>
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <input
            value={newName}
            onChange={(e) => {
              setNewName(e.target.value);
              setAddError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") void commitAdd();
            }}
            placeholder="新建分类名称"
            className="flex-1 rounded-lg border border-border-primary bg-bg-primary px-3 py-1.5 text-sm"
          />
          <button
            type="button"
            onClick={() => void commitAdd()}
            className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-sm text-white hover:bg-accent-hover"
          >
            <Plus size={15} /> 新建分类
          </button>
        </div>
        {addError && <p className="text-xs text-danger">{addError}</p>}
      </section>

      {/* Rules */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
            <ShieldCheck size={15} /> 分类规则
          </h3>
          <button
            type="button"
            onClick={openAddRule}
            className="inline-flex items-center gap-1 rounded-lg border border-border-primary px-3 py-1.5 text-sm text-text-primary hover:bg-bg-hover"
          >
            <Plus size={15} /> 添加规则
          </button>
        </div>
        <p className="text-xs text-text-tertiary">
          按顺序匹配，命中第一条即停止。用换行或逗号分隔多个值表示「任一匹配」。
        </p>

        {editor && (
          <RuleEditor
            state={editor}
            categories={details.map((d) => d.name)}
            onChange={setEditor}
            onCancel={() => setEditor(null)}
            onSave={() => void saveEditor()}
          />
        )}

        <div className="space-y-2">
          {rules.length === 0 && (
            <div className="rounded-lg border border-dashed border-border-primary px-3 py-6 text-center text-sm text-text-tertiary">
              还没有规则，点「添加规则」创建第一条。
            </div>
          )}
          {rules.map((rule, index) => (
            <div
              key={rule.id}
              className={`flex items-center gap-3 rounded-lg border border-border-primary bg-bg-secondary px-3 py-2 ${
                rule.enabled ? "" : "opacity-50"
              }`}
            >
              <Switch
                checked={rule.enabled}
                onChange={() => void toggleRule(rule.id)}
                small
              />
              <span className="min-w-0 flex-1 truncate text-sm text-text-secondary">
                {summarize(rule)}
              </span>
              <span
                className="shrink-0 rounded-full px-2 py-0.5 text-xs"
                style={categoryChipStyle(details, rule.category)}
              >
                {rule.category}
              </span>
              <IconButton
                onClick={() => void moveRule(rule.id, -1)}
                disabled={index === 0}
                title="上移"
              >
                <ChevronUp size={15} />
              </IconButton>
              <IconButton
                onClick={() => void moveRule(rule.id, 1)}
                disabled={index === rules.length - 1}
                title="下移"
              >
                <ChevronDown size={15} />
              </IconButton>
              <IconButton onClick={() => openEditRule(rule)} title="编辑">
                <Pencil size={15} />
              </IconButton>
              <IconButton onClick={() => void deleteRule(rule.id)} title="删除">
                <Trash2 size={15} />
              </IconButton>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function categoryChipStyle(
  details: { name: string; color: string | null }[],
  name: string,
): React.CSSProperties {
  const color = details.find((d) => d.name === name)?.color ?? "#6b7280";
  return { backgroundColor: `${color}22`, color };
}

function Badge({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone?: "accent";
}) {
  return (
    <span
      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] ${
        tone === "accent"
          ? "bg-accent/15 text-accent"
          : "bg-bg-tertiary text-text-tertiary"
      }`}
    >
      {children}
    </span>
  );
}

function IconButton({
  children,
  onClick,
  title,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  title?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      disabled={disabled}
      className="rounded p-1 text-text-tertiary hover:bg-bg-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-30"
    >
      {children}
    </button>
  );
}

function Switch({
  checked,
  onChange,
  small,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  small?: boolean;
}) {
  const w = small ? "w-8" : "w-10";
  const h = small ? "h-4" : "h-5";
  const knob = small ? "h-3 w-3" : "h-4 w-4";
  const translate = small ? "translate-x-4" : "translate-x-5";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex ${w} ${h} shrink-0 items-center rounded-full transition-colors ${
        checked ? "bg-accent" : "bg-bg-tertiary"
      }`}
    >
      <span
        className={`inline-block ${knob} transform rounded-full bg-white transition-transform ${
          checked ? translate : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

function RuleEditor({
  state,
  categories,
  onChange,
  onCancel,
  onSave,
}: {
  state: RuleEditorState;
  categories: string[];
  onChange: (next: RuleEditorState) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const updateCondition = (index: number, patch: Partial<RuleCondition>) => {
    const conditions = state.conditions.map((c, i) =>
      i === index ? { ...c, ...patch } : c,
    );
    onChange({ ...state, conditions });
  };
  const addCondition = () => {
    onChange({
      ...state,
      conditions: [
        ...state.conditions,
        { field: "from_domain", operator: "is", value: "" },
      ],
    });
  };
  const removeCondition = (index: number) => {
    onChange({
      ...state,
      conditions: state.conditions.filter((_, i) => i !== index),
    });
  };

  return (
    <div className="space-y-3 rounded-lg border border-accent/40 bg-bg-secondary p-3">
      <div className="flex items-center gap-2 text-xs text-text-secondary">
        <span>条件之间</span>
        <div className="inline-flex overflow-hidden rounded border border-border-primary">
          {[
            { v: true, label: "全部满足（且）" },
            { v: false, label: "任一满足（或）" },
          ].map((opt) => (
            <button
              key={String(opt.v)}
              type="button"
              onClick={() => onChange({ ...state, matchAll: opt.v })}
              className={`px-2 py-1 ${
                state.matchAll === opt.v
                  ? "bg-accent text-white"
                  : "bg-bg-primary text-text-secondary hover:bg-bg-hover"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        {state.conditions.map((cond, index) => (
          <div key={index} className="flex items-center gap-2">
            <select
              value={cond.field}
              onChange={(e) =>
                updateCondition(index, { field: e.target.value as RuleField })
              }
              className="rounded border border-border-primary bg-bg-primary px-2 py-1 text-sm"
            >
              {RULE_FIELDS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
            <select
              value={cond.operator}
              onChange={(e) =>
                updateCondition(index, { operator: e.target.value as RuleOperator })
              }
              className="rounded border border-border-primary bg-bg-primary px-2 py-1 text-sm"
            >
              {RULE_OPERATORS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            {cond.field !== "list_unsubscribe" && (
              <input
                value={cond.value}
                onChange={(e) => updateCondition(index, { value: e.target.value })}
                placeholder="值（多个用换行或逗号分隔）"
                className="min-w-0 flex-1 rounded border border-border-primary bg-bg-primary px-2 py-1 text-sm"
              />
            )}
            {state.conditions.length > 1 && (
              <IconButton onClick={() => removeCondition(index)} title="移除条件">
                <X size={15} />
              </IconButton>
            )}
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={addCondition}
        className="text-xs text-accent hover:underline"
      >
        ＋ 添加条件
      </button>

      <div className="flex items-center gap-2 border-t border-border-primary pt-3">
        <span className="text-sm text-text-secondary">归入</span>
        <select
          value={state.category}
          onChange={(e) => onChange({ ...state, category: e.target.value })}
          className="rounded border border-border-primary bg-bg-primary px-2 py-1 text-sm"
        >
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded px-3 py-1.5 text-sm text-text-secondary hover:bg-bg-hover"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onSave}
            className="rounded bg-accent px-3 py-1.5 text-sm text-white hover:bg-accent-hover"
          >
            保存规则
          </button>
        </div>
      </div>
    </div>
  );
}
