import { create } from "zustand";
import { BUILTIN_CATEGORIES } from "@/services/classifier/types";
import { setCategoryRules } from "@/services/classifier";
import type { Category } from "@/services/db/categories";
import type { CategoryRule, RuleCondition } from "@/services/classifier/ruleEvaluator";

export interface CategoryDraft {
  conditions: RuleCondition[];
  matchAll: boolean;
  category: string;
}

interface CategoryStoreState {
  /** Ordered category names (kept as a flat list for display consumers). */
  categories: string[];
  /** Full ordered category records. */
  details: Category[];
  /** Global ordered rule list. */
  rules: CategoryRule[];
  loaded: boolean;

  load: () => Promise<void>;
  refresh: () => Promise<void>;

  addCategory: (name: string) => Promise<{ ok: boolean; error?: string }>;
  renameCategory: (oldName: string, newName: string) => Promise<{ ok: boolean; error?: string }>;
  updateCategory: (name: string, patch: Partial<Category>) => Promise<void>;
  deleteCategory: (name: string) => Promise<void>;
  moveCategory: (name: string, direction: -1 | 1) => Promise<void>;
  setDefault: (name: string) => Promise<void>;

  addRule: (draft: CategoryDraft) => Promise<void>;
  updateRule: (rule: CategoryRule) => Promise<void>;
  deleteRule: (id: string) => Promise<void>;
  toggleRule: (id: string) => Promise<void>;
  moveRule: (id: string, direction: -1 | 1) => Promise<void>;
  learnSenderRule: (fromAddress: string, category: string) => Promise<void>;
}

function makeRuleId(): string {
  return `rule-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalized(name: string): string {
  return name.trim().toLowerCase();
}

export const useCategoryStore = create<CategoryStoreState>((set, get) => ({
  categories: [...BUILTIN_CATEGORIES],
  details: [],
  rules: [],
  loaded: false,

  async load() {
    try {
      const { ensureCategoryData } = await import("@/services/categories/categorySeed");
      await ensureCategoryData();
    } catch (err) {
      console.error("Category data seed failed:", err);
    }
    await get().refresh();
    set({ loaded: true });
  },

  async refresh() {
    const [{ getCategories }, { getCategoryRules }] = await Promise.all([
      import("@/services/db/categories"),
      import("@/services/db/categoryRules"),
    ]);
    const [details, rules] = await Promise.all([getCategories(), getCategoryRules()]);
    const sortedRules = [...rules].sort((a, b) => a.position - b.position);
    const defaultCategory =
      details.find((d) => d.isDefault)?.name ?? details[0]?.name ?? "Primary";
    set({
      details,
      categories: details.map((d) => d.name),
      rules: sortedRules,
    });
    setCategoryRules(sortedRules, defaultCategory);
  },

  async addCategory(name) {
    const trimmed = name.trim();
    if (!trimmed) return { ok: false, error: "empty" };
    if (trimmed.length > 40) return { ok: false, error: "too_long" };
    if (get().details.some((c) => normalized(c.name) === normalized(trimmed))) {
      return { ok: false, error: "duplicate" };
    }
    const { insertCategory } = await import("@/services/db/categories");
    await insertCategory({
      name: trimmed,
      icon: "Tag",
      color: "#6b7280",
      position: get().details.length,
      archive: false,
      notify: true,
      description: null,
      isBuiltin: false,
      isDefault: false,
    });
    await get().refresh();
    return { ok: true };
  },

  async renameCategory(oldName, newName) {
    const trimmed = newName.trim();
    if (!trimmed) return { ok: false, error: "empty" };
    if (trimmed.length > 40) return { ok: false, error: "too_long" };
    if (
      get().details.some(
        (c) => normalized(c.name) === normalized(trimmed) && c.name !== oldName,
      )
    ) {
      return { ok: false, error: "duplicate" };
    }
    const [{ renameCategoryRow }, { renameCategoryRuleTarget }, { reassignCategory }] =
      await Promise.all([
        import("@/services/db/categories"),
        import("@/services/db/categoryRules"),
        import("@/services/db/threadCategories"),
      ]);
    await renameCategoryRow(oldName, trimmed);
    await renameCategoryRuleTarget(oldName, trimmed);
    await reassignCategory(oldName, trimmed);
    await get().refresh();
    return { ok: true };
  },

  async updateCategory(name, patch) {
    const { updateCategory } = await import("@/services/db/categories");
    await updateCategory(name, patch);
    if (patch.isDefault) {
      const { setDefaultCategory } = await import("@/services/db/categories");
      await setDefaultCategory(name);
    }
    await get().refresh();
  },

  async deleteCategory(name) {
    const target = get().details.find((c) => c.name === name);
    if (!target || target.isDefault) return;
    const fallback = get().details.find((c) => c.isDefault)?.name ?? "Primary";
    const [{ deleteCategoryRow }, { deleteCategoryRulesFor }, { reassignCategory }] =
      await Promise.all([
        import("@/services/db/categories"),
        import("@/services/db/categoryRules"),
        import("@/services/db/threadCategories"),
      ]);
    await deleteCategoryRulesFor(name);
    await deleteCategoryRow(name);
    await reassignCategory(name, fallback);
    await get().refresh();
  },

  async moveCategory(name, direction) {
    const details = [...get().details].sort((a, b) => a.position - b.position);
    const index = details.findIndex((c) => c.name === name);
    const swapWith = index + direction;
    if (index < 0 || swapWith < 0 || swapWith >= details.length) return;
    const a = details[index]!;
    const b = details[swapWith]!;
    const { updateCategory } = await import("@/services/db/categories");
    await updateCategory(a.name, { position: b.position });
    await updateCategory(b.name, { position: a.position });
    await get().refresh();
  },

  async setDefault(name) {
    const { setDefaultCategory } = await import("@/services/db/categories");
    await setDefaultCategory(name);
    await get().refresh();
  },

  async addRule(draft) {
    if (draft.conditions.length === 0 || !draft.category) return;
    const { insertCategoryRule } = await import("@/services/db/categoryRules");
    const position = get().rules.length;
    await insertCategoryRule({
      id: makeRuleId(),
      position,
      enabled: true,
      matchAll: draft.matchAll,
      conditions: draft.conditions,
      category: draft.category,
      createdBy: "user",
      createdAt: Math.floor(Date.now() / 1000),
    });
    await get().refresh();
  },

  async updateRule(rule) {
    const { updateCategoryRule } = await import("@/services/db/categoryRules");
    await updateCategoryRule(rule);
    await get().refresh();
  },

  async deleteRule(id) {
    const { deleteCategoryRule } = await import("@/services/db/categoryRules");
    await deleteCategoryRule(id);
    await get().refresh();
  },

  async toggleRule(id) {
    const rule = get().rules.find((r) => r.id === id);
    if (!rule) return;
    await get().updateRule({ ...rule, enabled: !rule.enabled });
  },

  async moveRule(id, direction) {
    const rules = [...get().rules].sort((a, b) => a.position - b.position);
    const index = rules.findIndex((r) => r.id === id);
    const swapWith = index + direction;
    if (index < 0 || swapWith < 0 || swapWith >= rules.length) return;
    const a = rules[index]!;
    const b = rules[swapWith]!;
    const { updateCategoryRule } = await import("@/services/db/categoryRules");
    await updateCategoryRule({ ...a, position: b.position });
    await updateCategoryRule({ ...b, position: a.position });
    await get().refresh();
  },

  async learnSenderRule(fromAddress, category) {
    const at = fromAddress.lastIndexOf("@");
    if (at === -1) return;
    const domain = fromAddress.slice(at + 1).trim().toLowerCase();
    if (!domain) return;
    const { insertCategoryRule, updateCategoryRule } = await import("@/services/db/categoryRules");

    const existing = get().rules.find(
      (r) =>
        r.createdBy === "learned" &&
        r.conditions.length === 1 &&
        r.conditions[0]?.field === "from_domain" &&
        r.conditions[0]?.operator === "is" &&
        r.conditions[0]?.value.trim().toLowerCase() === domain,
    );

    if (existing) {
      await updateCategoryRule({ ...existing, category, enabled: true });
    } else {
      const minPos = get().rules.reduce((min, r) => Math.min(min, r.position), 0);
      await insertCategoryRule({
        id: makeRuleId(),
        position: minPos - 1,
        enabled: true,
        matchAll: true,
        conditions: [{ field: "from_domain", operator: "is", value: domain }],
        category,
        createdBy: "learned",
        createdAt: Math.floor(Date.now() / 1000),
      });
    }
    await get().refresh();
  },
}));
