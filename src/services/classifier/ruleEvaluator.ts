import type { ClassifyInput } from "./types";

/**
 * Evaluation of user-authored, globally ordered classification rules.
 *
 * A rule is a small predicate over one email's metadata plus the category it
 * assigns. Rules are checked top-to-bottom and the first match wins. This is
 * the deterministic layer that sits between manual overrides and the optional
 * AI classifier.
 */

export type RuleField =
  | "from"
  | "to"
  | "from_domain"
  | "from_prefix"
  | "subject"
  | "body"
  | "has_attachment"
  | "label"
  | "list_unsubscribe";

export type RuleOperator = "is" | "contains" | "starts_with" | "has" | "not_has";

export interface RuleCondition {
  field: RuleField;
  operator: RuleOperator;
  /** One or more values, separated by newlines or commas (OR within a condition). */
  value: string;
}

export interface CategoryRule {
  id: string;
  position: number;
  enabled: boolean;
  /** true = all conditions must match (AND); false = any (OR). */
  matchAll: boolean;
  conditions: RuleCondition[];
  /** Target category name. */
  category: string;
  createdBy: "user" | "learned";
  createdAt?: number;
}

export interface RuleMatch {
  category: string;
  ruleId: string;
}

export const RULE_FIELDS: { value: RuleField; label: string }[] = [
  { value: "from", label: "发件人邮箱" },
  { value: "to", label: "收件人" },
  { value: "from_domain", label: "发件人域名" },
  { value: "from_prefix", label: "发件人前缀" },
  { value: "subject", label: "主题" },
  { value: "body", label: "正文" },
  { value: "has_attachment", label: "有附件" },
  { value: "label", label: "标签" },
  { value: "list_unsubscribe", label: "退订头" },
];

export const RULE_OPERATORS: { value: RuleOperator; label: string }[] = [
  { value: "is", label: "是" },
  { value: "contains", label: "包含" },
  { value: "starts_with", label: "开头是" },
  { value: "has", label: "有" },
  { value: "not_has", label: "没有" },
];

function domainOf(email: string | null): string {
  if (!email) return "";
  const at = email.lastIndexOf("@");
  return at === -1 ? "" : email.slice(at + 1).toLowerCase();
}

function localOf(email: string | null): string {
  if (!email) return "";
  const at = email.lastIndexOf("@");
  return at === -1 ? "" : email.slice(0, at).toLowerCase();
}

function splitValues(value: string): string[] {
  return value
    .split(/[\n,]+/)
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
}

function matchText(actual: string, operator: RuleOperator, value: string): boolean {
  const a = actual.toLowerCase();
  const options = splitValues(value);
  if (options.length === 0) return false;
  switch (operator) {
    case "is":
      return options.some((v) => a === v);
    case "contains":
    case "has":
      return options.some((v) => a.includes(v));
    case "starts_with":
      return options.some((v) => a.startsWith(v));
    case "not_has":
      return options.every((v) => !a.includes(v));
    default:
      return false;
  }
}

export function evaluateCondition(condition: RuleCondition, input: ClassifyInput): boolean {
  switch (condition.field) {
    case "from":
      return matchText(input.fromAddress ?? "", condition.operator, condition.value);
    case "to":
      return matchText(input.to ?? "", condition.operator, condition.value);
    case "from_domain":
      return matchText(domainOf(input.fromAddress), condition.operator, condition.value);
    case "from_prefix":
      return matchText(localOf(input.fromAddress), condition.operator, condition.value);
    case "subject":
      return matchText(input.subject ?? "", condition.operator, condition.value);
    case "body":
      return matchText(input.body ?? "", condition.operator, condition.value);
    case "has_attachment": {
      const present = Boolean(input.hasAttachment);
      return condition.operator === "not_has" ? !present : present;
    }
    case "label": {
      const labels = input.labelIds.map((l) => l.toLowerCase());
      const options = splitValues(condition.value);
      const anyMatch = options.some((v) => labels.some((l) => l === v || l.includes(v)));
      return condition.operator === "not_has" ? !anyMatch : anyMatch;
    }
    case "list_unsubscribe": {
      const present = Boolean(input.listUnsubscribe);
      return condition.operator === "not_has" ? !present : present;
    }
    default:
      return false;
  }
}

export function evaluateRule(
  rule: Pick<CategoryRule, "enabled" | "conditions" | "matchAll">,
  input: ClassifyInput,
): boolean {
  if (!rule.enabled) return false;
  if (rule.conditions.length === 0) return false;
  return rule.matchAll
    ? rule.conditions.every((c) => evaluateCondition(c, input))
    : rule.conditions.some((c) => evaluateCondition(c, input));
}

/** First enabled rule (by position) that matches wins. */
export function classifyByRuleList(
  rules: CategoryRule[],
  input: ClassifyInput,
): RuleMatch | null {
  const ordered = [...rules].sort((a, b) => a.position - b.position);
  for (const rule of ordered) {
    if (evaluateRule(rule, input)) {
      return { category: rule.category, ruleId: rule.id };
    }
  }
  return null;
}
