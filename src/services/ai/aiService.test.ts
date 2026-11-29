import { describe, it, expect, beforeEach, vi } from "vitest";

const mockComplete = vi.fn();

vi.mock("./providerManager", () => ({
  getActiveProvider: vi.fn(() => ({
    complete: mockComplete,
    testConnection: vi.fn(() => Promise.resolve(true)),
  })),
}));

vi.mock("@/services/db/aiCache", () => ({
  getAiCache: vi.fn(() => Promise.resolve(null)),
  setAiCache: vi.fn(),
}));

import { classifyThreadsBySmartLabels, prioritizeThreads, generateDailyDigest } from "./aiService";

describe("classifyThreadsBySmartLabels", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const threads = [
    { id: "t1", subject: "Software Engineer Position", snippet: "We're hiring...", fromAddress: "recruiter@company.com" },
    { id: "t2", subject: "Your order shipped", snippet: "Package tracking...", fromAddress: "orders@shop.com" },
    { id: "t3", subject: "Team standup notes", snippet: "Meeting recap...", fromAddress: "pm@work.com" },
  ];

  const labelRules = [
    { labelId: "label-jobs", description: "Job applications and career opportunities" },
    { labelId: "label-orders", description: "Shopping orders and delivery updates" },
  ];

  it("parses valid AI response into assignments map", async () => {
    mockComplete.mockResolvedValueOnce("t1:label-jobs\nt2:label-orders");

    const result = await classifyThreadsBySmartLabels(threads, labelRules);

    expect(result.get("t1")).toEqual(["label-jobs"]);
    expect(result.get("t2")).toEqual(["label-orders"]);
    expect(result.has("t3")).toBe(false);
  });

  it("supports multi-label assignments", async () => {
    mockComplete.mockResolvedValueOnce("t1:label-jobs,label-orders");

    const result = await classifyThreadsBySmartLabels(threads, labelRules);

    expect(result.get("t1")).toEqual(["label-jobs", "label-orders"]);
  });

  it("ignores invalid thread IDs", async () => {
    mockComplete.mockResolvedValueOnce("invalid-id:label-jobs\nt1:label-jobs");

    const result = await classifyThreadsBySmartLabels(threads, labelRules);

    expect(result.size).toBe(1);
    expect(result.has("invalid-id")).toBe(false);
    expect(result.get("t1")).toEqual(["label-jobs"]);
  });

  it("ignores invalid label IDs", async () => {
    mockComplete.mockResolvedValueOnce("t1:label-jobs,fake-label");

    const result = await classifyThreadsBySmartLabels(threads, labelRules);

    expect(result.get("t1")).toEqual(["label-jobs"]);
  });

  it("skips threads where all labels are invalid", async () => {
    mockComplete.mockResolvedValueOnce("t1:fake-label");

    const result = await classifyThreadsBySmartLabels(threads, labelRules);

    expect(result.size).toBe(0);
  });

  it("handles empty AI response", async () => {
    mockComplete.mockResolvedValueOnce("");

    const result = await classifyThreadsBySmartLabels(threads, labelRules);

    expect(result.size).toBe(0);
  });

  it("handles blank lines and whitespace in response", async () => {
    mockComplete.mockResolvedValueOnce("\n  t1:label-jobs  \n\n  t2:label-orders\n");

    const result = await classifyThreadsBySmartLabels(threads, labelRules);

    expect(result.size).toBe(2);
    expect(result.get("t1")).toEqual(["label-jobs"]);
    expect(result.get("t2")).toEqual(["label-orders"]);
  });

  it("passes label definitions and thread data to AI", async () => {
    mockComplete.mockResolvedValueOnce("");

    await classifyThreadsBySmartLabels(threads, labelRules);

    expect(mockComplete).toHaveBeenCalledTimes(1);
    const callArgs = mockComplete.mock.calls[0]![0] as { userContent: string };
    expect(callArgs.userContent).toContain("label-jobs");
    expect(callArgs.userContent).toContain("Job applications");
    expect(callArgs.userContent).toContain("t1");
    expect(callArgs.userContent).toContain("recruiter@company.com");
  });
});

describe("prioritizeThreads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const threads = [
    { id: "t1", subject: "Server outage", snippet: "Prod is down", fromAddress: "ops@work.com" },
    { id: "t2", subject: "Weekly newsletter", snippet: "News...", fromAddress: "news@site.com" },
  ];

  it("parses THREAD_ID:PRIORITY:REASON lines into a map", async () => {
    mockComplete.mockResolvedValueOnce("t1:urgent:生产服务宕机\nt2:low:订阅邮件");

    const result = await prioritizeThreads(threads);

    expect(result.get("t1")).toEqual({ priority: "urgent", reason: "生产服务宕机" });
    expect(result.get("t2")).toEqual({ priority: "low", reason: "订阅邮件" });
  });

  it("keeps colons inside the reason", async () => {
    mockComplete.mockResolvedValueOnce("t1:action:回复: 确认会议时间");

    const result = await prioritizeThreads(threads);

    expect(result.get("t1")).toEqual({ priority: "action", reason: "回复: 确认会议时间" });
  });

  it("accepts lines without a reason", async () => {
    mockComplete.mockResolvedValueOnce("t1:fyi");

    const result = await prioritizeThreads(threads);

    expect(result.get("t1")).toEqual({ priority: "fyi", reason: null });
  });

  it("ignores invalid thread IDs and priority levels", async () => {
    mockComplete.mockResolvedValueOnce("hacker:urgent:注入\nt1:bogus:bad level\nt2:action:需要回复");

    const result = await prioritizeThreads(threads);

    expect(result.size).toBe(1);
    expect(result.get("t2")).toEqual({ priority: "action", reason: "需要回复" });
  });

  it("truncates over-long reasons to 100 chars", async () => {
    mockComplete.mockResolvedValueOnce(`t1:low:${"很".repeat(200)}`);

    const result = await prioritizeThreads(threads);

    expect(result.get("t1")!.reason!.length).toBe(100);
  });

  it("handles empty AI response", async () => {
    mockComplete.mockResolvedValueOnce("");

    const result = await prioritizeThreads(threads);

    expect(result.size).toBe(0);
  });

  it("wraps each thread in email_content tags for prompt-injection safety", async () => {
    mockComplete.mockResolvedValueOnce("");

    await prioritizeThreads(threads);

    const callArgs = mockComplete.mock.calls[0]![0] as { userContent: string };
    expect(callArgs.userContent).toContain("<email_content>ID:t1");
    expect(callArgs.userContent).toContain("ops@work.com");
  });
});

describe("generateDailyDigest", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns empty string without calling AI for no items", async () => {
    const result = await generateDailyDigest([]);

    expect(result).toBe("");
    expect(mockComplete).not.toHaveBeenCalled();
  });

  it("sends sender/subject/snippet items to AI", async () => {
    mockComplete.mockResolvedValueOnce("今天有 3 封可略过的邮件。");

    const result = await generateDailyDigest([
      { fromAddress: "news@site.com", subject: "Weekly digest", snippet: "Top stories" },
      { fromAddress: null, subject: null, snippet: null },
    ]);

    expect(result).toBe("今天有 3 封可略过的邮件。");
    const callArgs = mockComplete.mock.calls[0]![0] as { userContent: string };
    expect(callArgs.userContent).toContain("news@site.com");
    expect(callArgs.userContent).toContain("Weekly digest");
    expect(callArgs.userContent).toContain("unknown"); // null sender falls back
  });
});
