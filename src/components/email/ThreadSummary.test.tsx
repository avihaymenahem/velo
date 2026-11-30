import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

const mockSummarizeThread = vi.fn();

vi.mock("@/services/ai/providerManager", () => ({
  isAiAvailable: vi.fn(() => Promise.resolve(true)),
}));

vi.mock("@/services/ai/aiService", () => ({
  summarizeThread: (...args: unknown[]) => mockSummarizeThread(...args),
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

import { ThreadSummary } from "./ThreadSummary";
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

describe("ThreadSummary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the summary with a redaction badge at L1", async () => {
    mockSummarizeThread.mockResolvedValue({
      value: "A two-line summary",
      level: "L1",
      redactionCount: 3,
    });
    render(<ThreadSummary threadId="t1" accountId="acc1" messages={messages} />);
    expect(await screen.findByText("A two-line summary")).toBeTruthy();
    expect(screen.getByText("L1 · Redacted (3)")).toBeTruthy();
  });

  it("shows the metadata-only badge at L0", async () => {
    mockSummarizeThread.mockResolvedValue({
      value: "Meta summary",
      level: "L0",
      redactionCount: 0,
    });
    render(<ThreadSummary threadId="t1" accountId="acc1" messages={messages} />);
    expect(await screen.findByText("Meta summary")).toBeTruthy();
    expect(screen.getByText("L0 · Metadata only")).toBeTruthy();
  });

  it("shows no badge when the summary comes from the local cache", async () => {
    mockSummarizeThread.mockResolvedValue({
      value: "Cached summary",
      level: null,
      redactionCount: 0,
    });
    render(<ThreadSummary threadId="t1" accountId="acc1" messages={messages} />);
    expect(await screen.findByText("Cached summary")).toBeTruthy();
    expect(
      screen.queryByText(/L0 · Metadata only|L1 · Redacted|L2 · Full body/),
    ).toBeNull();
  });

  it("updates the badge after a refresh", async () => {
    mockSummarizeThread
      .mockResolvedValueOnce({ value: "First summary", level: "L1", redactionCount: 3 })
      .mockResolvedValueOnce({ value: "Second summary", level: "L2", redactionCount: 0 });
    render(<ThreadSummary threadId="t1" accountId="acc1" messages={messages} />);
    expect(await screen.findByText("First summary")).toBeTruthy();
    expect(screen.getByText("L1 · Redacted (3)")).toBeTruthy();
    fireEvent.click(screen.getByTitle("Refresh summary"));
    expect(await screen.findByText("Second summary")).toBeTruthy();
    expect(screen.getByText("L2 · Full body")).toBeTruthy();
    expect(screen.queryByText("L1 · Redacted (3)")).toBeNull();
  });
});
