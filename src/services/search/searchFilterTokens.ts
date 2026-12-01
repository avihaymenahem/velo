/**
 * Helpers for toggling search operator tokens from the result-page filter
 * chips. Every helper takes the current raw query string and returns a new
 * query string, so the search box stays the single source of truth.
 *
 * Example: toggleHasAttachment("invoice") -> "invoice has:attachment"
 */

export type IsFlag = "unread" | "read" | "starred";

/** Read the raw value of a single operator (first occurrence). */
export function getOperatorValue(query: string, operator: string): string | null {
  const re = new RegExp(`(?:^|\\s)${operator}:\\s*(?:"([^"]*)"|(\\S+))`, "i");
  const match = re.exec(query);
  if (!match) return null;
  return match[1] ?? match[2] ?? null;
}

/** Remove every occurrence of an operator (quoted or bare value). */
function stripOperator(query: string, operator: string): string {
  const re = new RegExp(`(?:^|\\s)${operator}:\\s*(?:"[^"]*"|\\S+)`, "gi");
  return query.replace(re, " ").replace(/\s+/g, " ").trim();
}

/** Append a token, normalising whitespace. */
function appendToken(query: string, token: string): string {
  const base = query.replace(/\s+/g, " ").trim();
  return base ? `${base} ${token}` : token;
}

function hasIsFlag(query: string, flag: IsFlag): boolean {
  return new RegExp(`(?:^|\\s)is:\\s*${flag}\\b`, "i").test(query);
}

function stripIsFlag(query: string, flag: IsFlag): string {
  return query
    .replace(new RegExp(`(?:^|\\s)is:\\s*${flag}\\b`, "gi"), " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function toggleHasAttachment(query: string): string {
  const isOn = (getOperatorValue(query, "has") ?? "").toLowerCase() === "attachment";
  const stripped = stripOperator(query, "has");
  return isOn ? stripped : appendToken(stripped, "has:attachment");
}

export function toggleIsFlag(query: string, flag: IsFlag): string {
  if (hasIsFlag(query, flag)) return stripIsFlag(query, flag);

  let next = query;
  // unread / read are mutually exclusive; only one is meaningful.
  if (flag === "unread") next = stripIsFlag(next, "read");
  if (flag === "read") next = stripIsFlag(next, "unread");
  return appendToken(next, `is:${flag}`);
}

export function toggleSender(query: string, address: string): string {
  const current = getOperatorValue(query, "from");
  const stripped = stripOperator(query, "from");
  if (current && current.toLowerCase() === address.toLowerCase()) return stripped;
  return appendToken(stripped, `from:${address}`);
}

export function toggleLabel(query: string, name: string): string {
  const current = getOperatorValue(query, "label");
  const stripped = stripOperator(query, "label");
  if (current && current.toLowerCase() === name.toLowerCase()) return stripped;
  const token = /\s/.test(name) ? `label:"${name.replace(/"/g, "")}"` : `label:${name}`;
  return appendToken(stripped, token);
}

/** Set (or toggle off) an `after:` date preset, e.g. "2026-11-30". */
export function toggleAfter(query: string, dateStr: string): string {
  const current = getOperatorValue(query, "after");
  const stripped = stripOperator(query, "after");
  if (current === dateStr) return stripped;
  return appendToken(stripped, `after:${dateStr}`);
}

/** Remove every chip-backed operator, keeping free text and subject:/to:. */
export function clearFilterTokens(query: string): string {
  let next = query;
  for (const operator of ["has", "from", "is", "after", "before", "label"]) {
    next = stripOperator(next, operator);
  }
  return next;
}