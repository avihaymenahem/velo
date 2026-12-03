import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const mockGenerateSmartReplies = vi.fn();

vi.mock("@/services/ai/providerManager", () => ({
  isAiAvailable: vi.fn(() => Promise.resolve(true)),
}));

vi.mock("@/services/ai/aiService", () => ({
  generateSmartReplies: (...args: unknown[]) => mockGenerateSmartReplies(...args),
  privacyBadgeLabel: (level: string, count: number) =>
    level === "L0"
      ? "L0 · Metadata only"
      : level === "L2"
        ? "L2 · Full body"
        : count > 0
          ? `L1 · Redacted (${count})`
          : "L1 · Redacted",
}));

vi.mock("@/services/db/aiCache", () => ({
  deleteAiCache: vi.fn(() => Promise.resolve()),
}));

import { SmartReplySuggestions } from "./SmartReplySuggestions";
import type { DbMessage } from "@/services/db/messages";

function makeMessage(id: string): DbMessage {
  return {
    id,
    account_id: "acc1",
    thread_id: "t1",
    from_address: "a@b.c",
    from_name: "Alice",
    to_addresses: null,
    cc_addresses: null,
    bcc_addresses: null,
    reply_to: null,
    subject: "Hello",
    snippet: "Hi",
    date: 1764000000,
    is_read: 0,
    is_starred: 0,
    body_html: null,
    body_text: "Hi there",
    body_cached: 0,
    raw_size: null,
    internal_date: null,
    list_unsubscribe: null,
    list_unsubscribe_post: null,
    auth_results: null,
    message_id_header: null,
    references_header: null,
    in_reply_to_header: null,
    imap_uid: null,
    imap_folder: null,
  };
}

const messages = [makeMessage("m1"), makeMessage("m2")];

describe("SmartReplySuggestions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders suggestions with a redaction badge at L1", async () => {
    mockGenerateSmartReplies.mockResolvedValue({
      value: ["Thanks!", "Got it.", "Will do."],
      level: "L1",
      redactionCount: 2,
    });
    render(
      <SmartReplySuggestions threadId="t1" accountId="acc1" messages={messages} />,
    );
    expect(await screen.findByText("Thanks!")).toBeTruthy();
    expect(screen.getByText("L1 · Redacted (2)")).toBeTruthy();
  });

  it("shows no badge when suggestions come from the local cache", async () => {
    mockGenerateSmartReplies.mockResolvedValue({
      value: ["Thanks!", "Got it.", "Will do."],
      level: null,
      redactionCount: 0,
    });
    render(
      <SmartReplySuggestions threadId="t1" accountId="acc1" messages={messages} />,
    );
    expect(await screen.findByText("Thanks!")).toBeTruthy();
    expect(
      screen.queryByText(/L0 · Metadata only|L1 · Redacted|L2 · Full body/),
    ).toBeNull();
  });

  it("renders nothing when reply is disabled", async () => {
    mockGenerateSmartReplies.mockResolvedValue({
      value: ["Thanks!"],
      level: "L1",
      redactionCount: 0,
    });
    const { container } = render(
      <SmartReplySuggestions threadId="t1" accountId="acc1" messages={messages} noReply />,
    );
    expect(container.innerHTML).toBe("");
  });
});
