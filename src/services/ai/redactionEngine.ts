/**
 * Local redaction engine — the single place where sensitive values are
 * detected and replaced with placeholders before any email content is sent
 * to an AI provider.
 *
 * Design rules:
 * - Pure and synchronous: no network, no DB. Callers pass options loaded
 *   from settings; the engine never reads settings itself.
 * - Original values never leave the return value and are never persisted.
 *   Only counts, types and masked previews are exposed for the UI badge
 *   ("已脱敏 N 处") and the audit trail.
 * - False positives cost little (a placeholder in a summary); false
 *   negatives leak secrets. Detectors are tuned to err on the side of
 *   redacting.
 *
 * The AI still sees the *semantics* ("⟨API_KEY_1⟩" tells it "an API key
 * goes here") so summaries and replies stay useful, but the value itself
 * never reaches the provider.
 */

export type RedactionType =
  | "API_KEY"
  | "OTP"
  | "ID_CARD"
  | "BANK_CARD"
  | "PHONE"
  | "SECRET"
  | "KEYWORD";

export interface RedactionOptions {
  /** Known provider token formats (sk-…, ghp_…, AKIA…, JWTs, Bearer …). */
  apiKeys?: boolean;
  /** Digit codes near verification-code keywords (验证码/OTP/code…). */
  otp?: boolean;
  /** Chinese national ID cards (18 digits with X check digit). */
  idCards?: boolean;
  /** 13-19 digit numbers passing a Luhn check (bank cards). */
  bankCards?: boolean;
  /** Chinese mobile numbers. */
  phones?: boolean;
  /** High-entropy token detection (generated passwords, random secrets). */
  entropy?: boolean;
  /** User-defined literal terms (project codenames, client names…). */
  customTerms?: string[];
}

export interface RedactionItem {
  placeholder: string;
  type: RedactionType;
  /** Length of the redacted original value. */
  length: number;
  /** Masked preview safe to show in the UI, e.g. "sk-…f2e". */
  preview: string;
}

export interface RedactionResult {
  text: string;
  count: number;
  items: RedactionItem[];
}

interface Span {
  start: number;
  end: number;
  type: RedactionType;
}

/**
 * Known provider token formats. Deliberately broad: matching a random
 * long token is cheap (a placeholder), missing a real key is not.
 */
const API_KEY_PATTERNS: { re: RegExp; capture?: number }[] = [
  // GitHub tokens
  { re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g },
  { re: /\bgithub_pat_[A-Za-z0-9_]{20,}/g },
  // Slack tokens
  { re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/g },
  // Stripe-style keys
  { re: /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g },
  // AWS access key IDs
  { re: /\bAKIA[0-9A-Z]{16}\b/g },
  // Google API keys
  { re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  // OpenAI/Anthropic-style keys and generic sk- prefixed secrets
  { re: /\bsk-(?:ant-)?api0\d-[A-Za-z0-9_-]{20,}/g },
  { re: /\bsk-[A-Za-z0-9_-]{28,}/g },
  // JWTs (eyJ… header)
  { re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  // Bearer tokens — redact only the token, keep the word "Bearer"
  { re: /\bBearer[ \t]+([A-Za-z0-9._=+-]{16,})/g, capture: 1 },
];

/**
 * Digit verification codes near a keyword. Covers Chinese (验证码/授权码…)
 * and English (OTP/verification code/pin…). Matches spaced codes like
 * "839 201" and bare 4-8 digit runs. A year after the word "code"
 * ("code of 2026") is occasionally caught — accepted as harmless.
 */
const OTP_PATTERN =
  /(?:验证码|校验码|动态码|动态口令|动态密码|授权码|一次性密码|口令|识别码|码|\b(?:password|passcode|pin\s?code|pin|otp|one[-\s]?time\s(?:code|password|pin)|verification\scode|security\scode|auth(?:entication)?\scode|code)\b)[^0-9\n]{0,20}(\d{3}[-\s]\d{3}|\d{4,8})(?!\d)/gi;

/** Chinese national ID card: 6-digit region + birth date + sequence + check. */
const ID_CARD_PATTERN = /\b\d{6}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx]\b/g;

/** Candidate: 13+ digits possibly spaced/dashed; validated with Luhn below. */
const BANK_CANDIDATE_PATTERN = /\b\d(?:[ -]?\d){12,23}\b/g;

/** Chinese mobile numbers, optionally prefixed with +86. */
const PHONE_PATTERN = /(?:^|[^+\d])((?:\+?86[-\s]?)?1[3-9]\d{9})(?!\d)/g;

/** Tokens that may be generated secrets, validated by entropy below. */
const ENTROPY_TOKEN_PATTERN = /[A-Za-z0-9_+=/-]{12,}/g;

/** Min bits/char for the entropy detector. English words sit around 3.5-4.0;
 * random keys comfortably above 4.5. Chosen to catch the latter, not prose. */
const ENTROPY_THRESHOLD = 4.2;
/** Entropy tokens shorter than this are too likely to be ordinary words. */
const ENTROPY_MIN_LENGTH = 16;

function shannonEntropy(s: string): number {
  const freq = new Map<string, number>();
  for (const ch of s) freq.set(ch, (freq.get(ch) ?? 0) + 1);
  let entropy = 0;
  for (const count of freq.values()) {
    const p = count / s.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

/** Luhn checksum — filters bank-card candidates out of long digit runs. */
function luhnValid(digits: string): boolean {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (alt) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    alt = !alt;
  }
  return sum % 10 === 0;
}

/** Masked preview of a redacted value — safe for the UI and audit display. */
function maskPreview(value: string): string {
  if (value.length <= 6) return "•".repeat(value.length);
  return `${value.slice(0, 3)}…${value.slice(-2)}`;
}

function pushSpans(
  text: string,
  re: RegExp,
  type: RedactionType,
  spans: Span[],
  capture = 0,
): void {
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex++;
      continue;
    }
    const value = capture > 0 ? (m[capture] ?? m[0]) : m[0];
    const offset = value === m[0] ? 0 : m[0].indexOf(value);
    const start = m.index + Math.max(offset, 0);
    const end = start + value.length;
    if (end > start) spans.push({ start, end, type });
  }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Replace sensitive values with type-numbered placeholders
 * (⟨API_KEY_1⟩, ⟨OTP_2⟩, …). Original values are returned nowhere except
 * inside `text` as placeholders — the `items` list carries only counts,
 * types, lengths and masked previews.
 */
export function redactText(input: string, options: RedactionOptions = {}): RedactionResult {
  const opts = {
    apiKeys: true,
    otp: true,
    idCards: true,
    bankCards: true,
    phones: true,
    entropy: true,
    customTerms: [] as string[],
    ...options,
  };

  if (!input) return { text: input, count: 0, items: [] };

  // Detection order = priority when spans overlap: structured detectors
  // first, the heuristic entropy detector last.
  const spans: Span[] = [];

  if (opts.apiKeys) {
    for (const { re, capture } of API_KEY_PATTERNS) {
      pushSpans(input, re, "API_KEY", spans, capture ?? 0);
    }
  }

  if (opts.otp) {
    pushSpans(input, new RegExp(OTP_PATTERN.source, "gi"), "OTP", spans, 1);
  }

  if (opts.idCards) {
    pushSpans(input, new RegExp(ID_CARD_PATTERN.source, "g"), "ID_CARD", spans);
  }

  if (opts.bankCards) {
    const re = new RegExp(BANK_CANDIDATE_PATTERN.source, "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const digits = m[0].replace(/\D/g, "");
      if (digits.length >= 13 && digits.length <= 19 && luhnValid(digits)) {
        spans.push({ start: m.index, end: m.index + m[0].length, type: "BANK_CARD" });
      }
    }
  }

  if (opts.phones) {
    pushSpans(input, new RegExp(PHONE_PATTERN.source, "g"), "PHONE", spans, 1);
  }

  const terms = opts.customTerms.filter((t) => t.length > 0);
  for (const term of terms) {
    pushSpans(input, new RegExp(escapeRegExp(term), "gi"), "KEYWORD", spans);
  }

  if (opts.entropy) {
    const re = new RegExp(ENTROPY_TOKEN_PATTERN.source, "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const token = m[0];
      if (token.length < ENTROPY_MIN_LENGTH) continue;
      // Random secrets nearly always mix digits with case (or symbols).
      if (!/\d/.test(token)) continue;
      if (!/[A-Z]/.test(token)) continue;
      if (!(/[a-z]/.test(token) || /[_+=/-]/.test(token))) continue;
      if (shannonEntropy(token) < ENTROPY_THRESHOLD) continue;
      spans.push({ start: m.index, end: m.index + token.length, type: "SECRET" });
    }
  }

  return buildResult(input, spans);
}

function buildResult(input: string, spans: Span[]): RedactionResult {
  // Sort by position; stable sort keeps detector priority for equal starts.
  spans.sort((a, b) => a.start - b.start || b.end - a.end);

  // Drop overlaps — the earlier (higher-priority) span wins.
  const merged: Span[] = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last && span.start < last.end) continue;
    merged.push(span);
  }

  const counters = new Map<RedactionType, number>();
  const items: RedactionItem[] = [];
  let out = "";
  let pos = 0;

  for (const span of merged) {
    const original = input.slice(span.start, span.end);
    const n = (counters.get(span.type) ?? 0) + 1;
    counters.set(span.type, n);
    const placeholder = `⟨${span.type}_${n}⟩`;
    out += input.slice(pos, span.start) + placeholder;
    pos = span.end;
    items.push({
      placeholder,
      type: span.type,
      length: original.length,
      preview: maskPreview(original),
    });
  }

  out += input.slice(pos);
  return { text: out, count: merged.length, items };
}
