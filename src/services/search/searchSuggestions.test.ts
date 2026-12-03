import { describe, it, expect } from "vitest";
import {
  buildContactSuggestions,
  buildLabelSuggestions,
  fuzzyScore,
  getOperatorSuggestions,
  getStaticValueSuggestions,
  getSuggestionContext,
  quoteValue,
} from "./searchSuggestions";

describe("getSuggestionContext", () => {
  it("lists operators for an empty query", () => {
    const ctx = getSuggestionContext("", 0);
    expect(ctx.kind).toBe("operator");
    expect(ctx.prefix).toBe("");
  });

  it("detects a partial operator name", () => {
    const ctx = getSuggestionContext("fr", 2);
    expect(ctx).toMatchObject({ kind: "operator", prefix: "fr", tokenStart: 0, tokenEnd: 2 });
  });

  it("detects a partial operator after free text", () => {
    const ctx = getSuggestionContext("budget fr", 9);
    expect(ctx).toMatchObject({ kind: "operator", prefix: "fr", tokenStart: 7, tokenEnd: 9 });
  });

  it("detects an operator with an empty value", () => {
    const ctx = getSuggestionContext("from:", 5);
    expect(ctx).toMatchObject({ kind: "value", operator: "from", prefix: "" });
  });

  it("extracts a partial value", () => {
    const ctx = getSuggestionContext("from:ali", 8);
    expect(ctx).toMatchObject({ kind: "value", operator: "from", prefix: "ali" });
  });

  it("handles quoted values containing spaces", () => {
    const ctx = getSuggestionContext('label:"My La', 12);
    expect(ctx).toMatchObject({ kind: "value", operator: "label", prefix: "My La" });
  });

  it("strips quotes from a completed quoted value", () => {
    const ctx = getSuggestionContext('label:"My Label"', 16);
    expect(ctx).toMatchObject({ kind: "value", operator: "label", prefix: "My Label" });
  });

  it("returns none for plain free text", () => {
    expect(getSuggestionContext("budget", 6).kind).toBe("none");
    expect(getSuggestionContext("budget report", 13).kind).toBe("none");
  });

  it("keeps short common words as free text", () => {
    expect(getSuggestionContext("at", 2).kind).toBe("none");
    expect(getSuggestionContext("or", 2).kind).toBe("none");
    expect(getSuggestionContext("form", 4).kind).toBe("none");
    expect(getSuggestionContext("was", 3).kind).toBe("none");
  });

  it("recognises typo and abbreviation forms of an operator", () => {
    expect(getSuggestionContext("frm", 3)).toMatchObject({ kind: "operator", prefix: "frm" });
    expect(getSuggestionContext("lbl", 3)).toMatchObject({ kind: "operator", prefix: "lbl" });
    expect(getSuggestionContext("lable", 5)).toMatchObject({ kind: "operator", prefix: "lable" });
    expect(getSuggestionContext("sect", 4).kind).toBe("none");
  });

  it("uses the caret position, not just the end of the string", () => {
    const value = "from:alice to:bob";
    const ctx = getSuggestionContext(value, 6);
    expect(ctx).toMatchObject({ kind: "value", operator: "from", prefix: "a", tokenStart: 0, tokenEnd: 10 });
  });

  it("returns none after a trailing space", () => {
    expect(getSuggestionContext("from:alice ", 11).kind).toBe("none");
  });

  it("handles an unknown operator as free text", () => {
    expect(getSuggestionContext("foo:bar", 7).kind).toBe("none");
  });
});

describe("getOperatorSuggestions", () => {
  it("returns every operator for an empty prefix", () => {
    expect(getOperatorSuggestions("").length).toBe(8);
  });

  it("filters by prefix", () => {
    const result = getOperatorSuggestions("fr");
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ label: "from:", insert: "from:" });
  });

  it("returns nothing when no operator matches", () => {
    expect(getOperatorSuggestions("zz")).toEqual([]);
  });
});

describe("getStaticValueSuggestions", () => {
  it("returns the read statuses for is:", () => {
    const result = getStaticValueSuggestions("is", "");
    expect(result.map((s) => s.id)).toEqual(["is:unread", "is:read", "is:starred"]);
    expect(result[0]!.insert).toBe("is:unread ");
  });

  it("filters read statuses by prefix", () => {
    const result = getStaticValueSuggestions("is", "re");
    expect(result.map((s) => s.insert)).toEqual(["is:read "]);
  });

  it("returns the attachment option for has:", () => {
    const result = getStaticValueSuggestions("has", "at");
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ id: "has:attachment", insert: "has:attachment " });
  });

  it("returns date presets for after: with a fixed clock", () => {
    const now = new Date(2026, 11, 1); // Dec 1 2026, local time
    const result = getStaticValueSuggestions("after", "", now);
    expect(result.map((s) => s.insert)).toEqual([
      "after:2026-12-01 ",
      "after:2026-11-24 ",
      "after:2026-11-01 ",
    ]);
    expect(result.map((s) => s.labelKey)).toEqual(["Today", "Last 7 days", "Last 30 days"]);
  });

  it("returns date presets for before:", () => {
    const now = new Date(2026, 11, 1);
    expect(getStaticValueSuggestions("before", "", now).map((s) => s.insert)).toEqual([
      "before:2026-12-01 ",
      "before:2026-11-24 ",
      "before:2026-11-01 ",
    ]);
  });

  it("has no suggestions for subject:", () => {
    expect(getStaticValueSuggestions("subject", "")).toEqual([]);
  });
});

describe("buildLabelSuggestions", () => {
  it("matches label names case-insensitively and quotes spaced names", () => {
    const labels = [{ name: "Work" }, { name: "My Label" }, { name: "Personal" }];
    const result = buildLabelSuggestions(labels, "my");
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ label: "My Label", insert: 'label:"My Label" ' });
  });

  it("limits the number of suggestions", () => {
    const labels = Array.from({ length: 20 }, (_, i) => ({ name: `Label ${i}` }));
    expect(buildLabelSuggestions(labels, "").length).toBe(8);
  });
});

describe("buildContactSuggestions", () => {
  it("prefers the display name and falls back to the email", () => {
    const result = buildContactSuggestions("from", [
      { email: "a@example.com", display_name: null },
      { email: "b@example.com", display_name: "Bob" },
    ]);
    expect(result[0]).toMatchObject({ label: "a@example.com", insert: "from:a@example.com " });
    expect(result[1]).toMatchObject({ label: "Bob", detail: "b@example.com", insert: "from:b@example.com " });
  });

  it("deduplicates addresses case-insensitively", () => {
    const result = buildContactSuggestions("to", [
      { email: "A@example.com", display_name: null },
      { email: "a@example.com", display_name: "A" },
    ]);
    expect(result).toHaveLength(1);
  });
});

describe("quoteValue", () => {
  it("quotes values with whitespace and strips embedded quotes", () => {
    expect(quoteValue("Work")).toBe("Work");
    expect(quoteValue('My "Label"')).toBe('"My Label"');
  });
});

describe("fuzzyScore", () => {
  it("prefers prefix matches over substring matches", () => {
    expect(fuzzyScore("alice", "ali")!).toBeGreaterThan(fuzzyScore("malice", "ali")!);
  });

  it("matches ordered subsequences", () => {
    expect(fuzzyScore("from", "frm")).not.toBeNull();
  });

  it("tolerates a single typo when the first two characters match", () => {
    expect(fuzzyScore("label", "lable")).not.toBeNull();
    expect(fuzzyScore("unread", "unraed")).not.toBeNull();
  });

  it("does not mistake ordinary words for operators", () => {
    expect(fuzzyScore("from", "form")).toBeNull();
    expect(fuzzyScore("is", "its")).toBeNull();
    expect(fuzzyScore("to", "too")).toBeNull();
    expect(fuzzyScore("has", "was")).toBeNull();
  });

  it("returns null for unrelated text", () => {
    expect(fuzzyScore("from", "zz")).toBeNull();
  });
});

describe("fuzzy suggestions", () => {
  it("completes a mistyped operator", () => {
    expect(getOperatorSuggestions("frm").map((s) => s.insert)).toEqual(["from:"]);
  });

  it("completes a mistyped read status", () => {
    expect(getStaticValueSuggestions("is", "unraed").map((s) => s.insert)).toEqual(["is:unread "]);
  });

  it("matches a mistyped label", () => {
    const labels = [{ name: "Billing" }, { name: "Invoices" }];
    expect(buildLabelSuggestions(labels, "invoics").map((s) => s.label)).toEqual(["Invoices"]);
    expect(buildLabelSuggestions(labels, "invo").map((s) => s.label)).toEqual(["Invoices"]);
  });

  it("filters and ranks contacts by the typed query", () => {
    const contacts = [
      { email: "alicia@example.com", display_name: "Alicia" },
      { email: "alice@example.com", display_name: "Alice" },
      { email: "bob@example.com", display_name: "Bob" },
    ];
    expect(buildContactSuggestions("from", contacts, 6, "ali").map((s) => s.label)).toEqual([
      "Alice",
      "Alicia",
    ]);
    expect(buildContactSuggestions("from", contacts, 6, "alce").map((s) => s.label)).toEqual([
      "Alice",
    ]);
    expect(buildContactSuggestions("from", contacts, 6, "zz")).toEqual([]);
  });
});