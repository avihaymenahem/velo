import { describe, it, expect } from "vitest";
import {
  getOperatorValue,
  toggleHasAttachment,
  toggleIsFlag,
  toggleSender,
  toggleLabel,
  toggleAfter,
  clearFilterTokens,
} from "./searchFilterTokens";

describe("getOperatorValue", () => {
  it("reads bare and quoted values", () => {
    expect(getOperatorValue("invoice from:a@b.com", "from")).toBe("a@b.com");
    expect(getOperatorValue('label:"My Label" x', "label")).toBe("My Label");
    expect(getOperatorValue("no operators", "from")).toBeNull();
  });
});

describe("toggleHasAttachment", () => {
  it("appends then removes the token", () => {
    expect(toggleHasAttachment("invoice")).toBe("invoice has:attachment");
    expect(toggleHasAttachment("invoice has:attachment")).toBe("invoice");
  });

  it("treats has:attachment case-insensitively", () => {
    expect(toggleHasAttachment("invoice HAS:Attachment")).toBe("invoice");
  });
});

describe("toggleIsFlag", () => {
  it("toggles a flag on and off", () => {
    expect(toggleIsFlag("report", "unread")).toBe("report is:unread");
    expect(toggleIsFlag("report is:unread", "unread")).toBe("report");
  });

  it("keeps other is: flags", () => {
    expect(toggleIsFlag("x is:starred", "unread")).toBe("x is:starred is:unread");
    expect(toggleIsFlag("x is:starred is:unread", "unread")).toBe("x is:starred");
  });

  it("swaps unread for read instead of conflicting", () => {
    expect(toggleIsFlag("x is:read", "unread")).toBe("x is:unread");
    expect(toggleIsFlag("x is:unread", "read")).toBe("x is:read");
  });
});

describe("toggleSender", () => {
  it("replaces an existing sender", () => {
    expect(toggleSender("x from:old@a.com", "new@a.com")).toBe("x from:new@a.com");
  });

  it("toggles off when the same sender is clicked", () => {
    expect(toggleSender("x from:a@b.com", "A@B.com")).toBe("x");
  });
});

describe("toggleLabel", () => {
  it("quotes labels containing spaces", () => {
    expect(toggleLabel("x", "My Label")).toBe('x label:"My Label"');
  });

  it("removes an existing quoted label", () => {
    expect(toggleLabel('x label:"My Label" y', "my label")).toBe("x y");
  });
});

describe("toggleAfter", () => {
  it("sets, replaces and toggles off a date preset", () => {
    expect(toggleAfter("x", "2026-11-30")).toBe("x after:2026-11-30");
    expect(toggleAfter("x after:2026-11-30", "2026-11-23")).toBe("x after:2026-11-23");
    expect(toggleAfter("x after:2026-11-30", "2026-11-30")).toBe("x");
  });
});

describe("clearFilterTokens", () => {
  it("removes chip operators but keeps free text and subject:", () => {
    const query = 'invoice has:attachment from:a@b.com is:unread after:2026-11-30 label:"My Label" subject:Q3';
    expect(clearFilterTokens(query)).toBe("invoice subject:Q3");
  });

  it("handles a query made only of filters", () => {
    expect(clearFilterTokens("has:attachment is:unread")).toBe("");
  });
});