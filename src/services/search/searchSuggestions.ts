/**
 * Pure helpers for search input autocomplete (Phase ③).
 *
 * The query string is the single source of truth: suggestions are derived
 * from the token around the caret, and applying one rewrites that token.
 * Kept free of React/store imports so the logic stays unit-testable.
 */

export type SearchOperator =
  | "from"
  | "to"
  | "subject"
  | "has"
  | "is"
  | "before"
  | "after"
  | "label";

export const SEARCH_OPERATORS: readonly SearchOperator[] = [
  "from",
  "to",
  "subject",
  "has",
  "is",
  "before",
  "after",
  "label",
];

const OPERATOR_DESCRIPTION_KEYS: Record<SearchOperator, string> = {
  from: "From",
  to: "To",
  subject: "Subject",
  has: "Has attachments",
  is: "Read status",
  before: "Before a date",
  after: "After a date",
  label: "Label",
};

export function isSearchOperator(value: string): value is SearchOperator {
  return (SEARCH_OPERATORS as readonly string[]).includes(value);
}

export function getOperatorDescriptionKey(operator: SearchOperator): string {
  return OPERATOR_DESCRIPTION_KEYS[operator];
}

export type SuggestionKind = "operator" | "contact" | "label" | "value" | "history";

export interface SuggestionDescriptor {
  id: string;
  kind: SuggestionKind;
  /** Literal display text. Overridden by labelKey when set. */
  label: string;
  labelKey?: string;
  /** Literal secondary text. Overridden by detailKey when set. */
  detail?: string;
  detailKey?: string;
  /** Text that replaces the active token (usually ends with a space). */
  insert: string;
}

export interface SuggestionContext {
  kind: "operator" | "value" | "none";
  /** Start of the token under the caret (inclusive). */
  tokenStart: number;
  /** End of the token under the caret (exclusive). */
  tokenEnd: number;
  operator?: SearchOperator;
  /** Partial operator name, or the unquoted partial value. */
  prefix: string;
}

/**
 * Find the token that contains the caret, honouring quoted values (spaces
 * inside double quotes do not end a token).
 */
function findTokenBounds(value: string, caret: number): { start: number; end: number } {
  let start = 0;
  let inQuote = false;
  for (let i = 0; i < caret; i++) {
    const ch = value.charAt(i);
    if (ch === '"') {
      inQuote = !inQuote;
    } else if (!inQuote && /\s/.test(ch)) {
      start = i + 1;
    }
  }

  let end = caret;
  for (let i = caret; i < value.length; i++) {
    const ch = value.charAt(i);
    if (ch === '"') {
      inQuote = !inQuote;
      end = i + 1;
      continue;
    }
    if (!inQuote && /\s/.test(ch)) break;
    end = i + 1;
  }

  return { start, end };
}

function stripQuotes(text: string): string {
  let out = text;
  if (out.startsWith('"')) out = out.slice(1);
  if (out.endsWith('"')) out = out.slice(0, -1);
  return out;
}

/**
 * Stricter matching used to decide whether a bare word is meant as an
 * operator. Prefixes always match; typos and subsequence abbreviations must
 * keep the first character (and, for subsequences, the last one) so ordinary
 * short words like "at", "or" or "form" stay free text.
 */
function operatorMatches(operator: string, prefix: string): boolean {
  const op = operator.toLowerCase();
  const p = prefix.toLowerCase();
  if (!p) return true;
  if (op.startsWith(p)) return true;
  if (p.length >= 4 && op.slice(0, 2) === p.slice(0, 2) && withinOneEdit(op, p)) {
    return true;
  }
  if (p.length >= 3 && op[0] === p[0] && op[op.length - 1] === p[p.length - 1]) {
    let cursor = 0;
    let gaps = 0;
    for (const char of p) {
      const index = op.indexOf(char, cursor);
      if (index === -1) return false;
      gaps += index - cursor;
      cursor = index + 1;
    }
    return gaps <= 2 && cursor === op.length;
  }
  return false;
}

/**
 * True when two strings are at most one insertion, deletion, substitution or
 * adjacent transposition apart.
 */
function withinOneEdit(a: string, b: string): boolean {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 1) return false;

  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    edits++;
    if (edits > 1) return false;
    if (m === n) {
      // An adjacent transposition (e.g. "lable" -> "label") counts as one edit.
      if (a[i] === b[j + 1] && a[i + 1] === b[j]) {
        i += 2;
        j += 2;
        continue;
      }
      i++;
      j++;
    } else if (m > n) {
      i++;
    } else {
      j++;
    }
  }
  return edits + (m - i) + (n - j) <= 1;
}

/**
 * Case-insensitive fuzzy score for a suggestion candidate against the typed
 * prefix. Higher is better; `null` means the candidate does not match.
 *
 * Ranking: exact prefix > substring > ordered subsequence > single typo.
 * Typo tolerance is deliberately conservative (both strings at least 4 chars
 * and the first two characters must match) so ordinary words like "form" or
 * "its" are not mistaken for an operator.
 */
export function fuzzyScore(
  candidate: string,
  query: string,
  allowSubsequence = true,
): number | null {
  const c = candidate.toLowerCase();
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  if (!c) return null;

  if (c.startsWith(q)) return 1000 - (c.length - q.length);

  const index = c.indexOf(q);
  if (index >= 0) return 700 - index * 3 - (c.length - q.length);

  if (allowSubsequence && q.length >= 2) {
    let cursor = 0;
    let gaps = 0;
    let first = -1;
    let matched = true;
    for (const ch of q) {
      const found = c.indexOf(ch, cursor);
      if (found === -1) {
        matched = false;
        break;
      }
      if (first === -1) first = found;
      gaps += found - cursor;
      cursor = found + 1;
    }
    if (matched) return 400 - gaps * 2 - first;
  }

  if (
    q.length >= 4 &&
    c.length >= 4 &&
    c.slice(0, 2) === q.slice(0, 2) &&
    withinOneEdit(c, q)
  ) {
    return 200;
  }

  return null;
}

function rankFuzzy<T>(items: readonly T[], query: string, text: (item: T) => string): T[] {
  return items
    .map((item) => ({ item, score: fuzzyScore(text(item), query) }))
    .filter((entry): entry is { item: T; score: number } => entry.score !== null)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
}

/**
 * Determine what kind of completion applies at the caret:
 * - `operator`  the token is a partial operator name (e.g. "fr") or empty.
 * - `value`     the token is `<operator>:<partial value>`.
 * - `none`      plain free text, no suggestions.
 */
export function getSuggestionContext(value: string, caret: number): SuggestionContext {
  const safeCaret = Math.max(0, Math.min(caret, value.length));
  const { start, end } = findTokenBounds(value, safeCaret);
  const tokenSoFar = value.slice(start, safeCaret);

  const operatorMatch = /^([a-zA-Z]+):(.*)$/.exec(tokenSoFar);
  if (operatorMatch) {
    const operator = operatorMatch[1]!.toLowerCase();
    if (isSearchOperator(operator)) {
      return {
        kind: "value",
        tokenStart: start,
        tokenEnd: end,
        operator,
        prefix: stripQuotes(operatorMatch[2] ?? ""),
      };
    }
  }

  if (/^[a-zA-Z]+$/.test(tokenSoFar)) {
    const prefix = tokenSoFar.toLowerCase();
    const matchesOperator = SEARCH_OPERATORS.some((op) => operatorMatches(op, prefix));
    if (matchesOperator) {
      return { kind: "operator", tokenStart: start, tokenEnd: end, prefix };
    }
  }

  // Focusing an empty search box lists every operator as a starting point.
  if (tokenSoFar === "" && value.trim() === "") {
    return { kind: "operator", tokenStart: start, tokenEnd: end, prefix: "" };
  }

  return { kind: "none", tokenStart: start, tokenEnd: end, prefix: "" };
}

/** Operator completions for a partial operator name (prefix first, then fuzzy). */
export function getOperatorSuggestions(prefix: string): SuggestionDescriptor[] {
  const p = prefix.toLowerCase();
  const prefixMatches = SEARCH_OPERATORS.filter((op) => op.startsWith(p));
  const operators =
    p === ""
      ? SEARCH_OPERATORS
      : prefixMatches.length > 0
        ? prefixMatches
        : rankFuzzy(SEARCH_OPERATORS, p, (op) => op);

  return operators.map((op) => ({
    id: `operator:${op}`,
    kind: "operator",
    label: `${op}:`,
    detailKey: getOperatorDescriptionKey(op),
    insert: `${op}:`,
  }));
}

interface ValueOption {
  value: string;
  labelKey: string;
}

const IS_OPTIONS: ValueOption[] = [
  { value: "unread", labelKey: "Unread" },
  { value: "read", labelKey: "Read" },
  { value: "starred", labelKey: "Starred" },
];

const HAS_OPTIONS: ValueOption[] = [{ value: "attachment", labelKey: "Has attachments" }];

function formatDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function daysAgo(now: Date, days: number): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - days);
  return d;
}

function datePresets(now: Date): { date: string; labelKey: string }[] {
  return [
    { date: formatDate(daysAgo(now, 0)), labelKey: "Today" },
    { date: formatDate(daysAgo(now, 7)), labelKey: "Last 7 days" },
    { date: formatDate(daysAgo(now, 30)), labelKey: "Last 30 days" },
  ];
}

/**
 * Value completions that need no database lookup: `is:`, `has:`, and the
 * `before:` / `after:` date presets. `from:` / `to:` / `label:` are handled
 * by the caller with contacts and labels respectively.
 */
export function getStaticValueSuggestions(
  operator: SearchOperator,
  prefix: string,
  now: Date = new Date(),
): SuggestionDescriptor[] {
  if (operator === "is" || operator === "has") {
    const options = operator === "is" ? IS_OPTIONS : HAS_OPTIONS;
    const p = prefix.toLowerCase();
    const prefixMatches = options.filter((o) => p === "" || o.value.startsWith(p));
    const matches =
      prefixMatches.length > 0
        ? prefixMatches
        : rankFuzzy(options, p, (o) => o.value);
    return matches.map((o) => ({
      id: `${operator}:${o.value}`,
      kind: "value",
      label: "",
      labelKey: o.labelKey,
      insert: `${operator}:${o.value} `,
    }));
  }

  if (operator === "before" || operator === "after") {
    return datePresets(now).map((preset) => ({
      id: `${operator}:${preset.date}`,
      kind: "value",
      label: "",
      labelKey: preset.labelKey,
      detail: preset.date,
      insert: `${operator}:${preset.date} `,
    }));
  }

  return [];
}

/** Quote a value when it contains whitespace (search operators accept "..."). */
export function quoteValue(value: string): string {
  return /\s/.test(value) ? `"${value.replace(/"/g, "")}"` : value;
}

export function buildLabelSuggestions(
  labels: { name: string }[],
  prefix: string,
  limit = 8,
): SuggestionDescriptor[] {
  return rankFuzzy(labels, prefix, (label) => label.name)
    .slice(0, limit)
    .map((label) => ({
      id: `label:${label.name}`,
      kind: "label",
      label: label.name,
      insert: `label:${quoteValue(label.name)} `,
    }));
}

export interface ContactSuggestionInput {
  email: string;
  display_name: string | null;
}

export function buildContactSuggestions(
  operator: "from" | "to",
  contacts: ContactSuggestionInput[],
  limit = 6,
  query = "",
): SuggestionDescriptor[] {
  const seen = new Set<string>();
  const scored: { email: string; name: string | undefined; score: number }[] = [];

  for (const contact of contacts) {
    const email = contact.email.trim();
    if (!email || seen.has(email.toLowerCase())) continue;
    seen.add(email.toLowerCase());

    const name = contact.display_name?.trim() || undefined;
    const score = query
      ? Math.max(
          fuzzyScore(email, query, false) ?? Number.NEGATIVE_INFINITY,
          fuzzyScore(name ?? "", query) ?? Number.NEGATIVE_INFINITY,
        )
      : 0;
    if (score === Number.NEGATIVE_INFINITY) continue;
    scored.push({ email, name, score });
  }

  if (query) scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map((contact) => ({
    id: `contact:${operator}:${contact.email}`,
    kind: "contact",
    label: contact.name || contact.email,
    detail: contact.name ? contact.email : undefined,
    insert: `${operator}:${contact.email} `,
  }));
}

/**
 * Recent searches, shown when the empty input is focused so a previous query
 * can be restored with one click.
 */
export function buildHistorySuggestions(
  entries: readonly { query: string }[],
  limit = 5,
): SuggestionDescriptor[] {
  return entries.slice(0, limit).map((entry) => ({
    id: `history:${entry.query}`,
    kind: "history",
    label: entry.query,
    insert: entry.query,
  }));
}