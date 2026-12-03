import { describe, it, expect, beforeEach, vi } from "vitest";

const mockComplete = vi.fn();

vi.mock("./providerManager", () => ({
  getActiveProvider: vi.fn(() => ({
    complete: mockComplete,
    testConnection: vi.fn(() => Promise.resolve(true)),
  })),
  getActiveProviderName: vi.fn(() => Promise.resolve("claude")),
  isAiAvailable: vi.fn(() => Promise.resolve(true)),
  isDecisionAvailable: vi.fn(() => Promise.resolve(false)),
  getJetDecisionClient: vi.fn(() => Promise.resolve(null)),
}));

vi.mock("@/services/db/aiAudit", () => ({
  addAuditEntry: vi.fn(() => Promise.resolve()),
}));

vi.mock("@/services/db/aiCache", () => ({
  getAiCache: vi.fn(() => Promise.resolve(null)),
  setAiCache: vi.fn(),
}));

const mockGetSetting = vi.fn((_key: string) => Promise.resolve<string | null>(null));

vi.mock("@/services/db/settings", () => ({
  getSetting: (key: string) => mockGetSetting(key),
}));

import {
  categorizeThreads,
  classifyThreadsBySmartLabels,
  decideNotification,
  prioritizeThreads,
  generateDailyDigest,
} from "./aiService";
import { getJetDecisionClient, isAiAvailable, isDecisionAvailable } from "./providerManager";
import type { DecisionClient, DecisionQuestion } from "./types";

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

describe("Jet decision path", () => {
  const mockDecide = vi.fn();

  const threads = [
    { id: "t1", subject: "Your invoice is ready", snippet: "Monthly invoice", fromAddress: "billing@stripe.com" },
    { id: "t2", subject: "Server outage", snippet: "Prod is down", fromAddress: "ops@work.com" },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSetting.mockResolvedValue(null);
    vi.mocked(isDecisionAvailable).mockResolvedValue(true);
    vi.mocked(isAiAvailable).mockResolvedValue(true);
    vi.mocked(getJetDecisionClient).mockResolvedValue({
      decide: mockDecide,
      testConnection: vi.fn(() => Promise.resolve(true)),
    } as unknown as DecisionClient);
  });

  it("classifies one email per request and keeps confident answers", async () => {
    mockDecide.mockImplementation(async (state: string) => ({
      answers: {
        category: {
          type: "choice",
          choice: state.includes("stripe") ? "Updates" : "Primary",
          confidence: 0.9,
          probabilities: {},
        },
      },
      latencyMs: 100,
    }));

    const result = await categorizeThreads(threads);

    expect(mockDecide).toHaveBeenCalledTimes(2);
    expect(result.get("t1")).toBe("Updates");
    expect(result.get("t2")).toBe("Primary");
    expect(mockComplete).not.toHaveBeenCalled();
  });

  it("falls back to the LLM below the confidence threshold", async () => {
    mockDecide.mockResolvedValue({
      answers: { category: { type: "choice", choice: "Promotions", confidence: 0.2, probabilities: {} } },
      latencyMs: 80,
    });
    mockComplete.mockResolvedValueOnce("t1:Updates");

    const result = await categorizeThreads([threads[0]!]);

    expect(result.get("t1")).toBe("Updates");
    expect(mockComplete).toHaveBeenCalledTimes(1);
  });

  it("honors a category confidence threshold from settings", async () => {
    mockGetSetting.mockResolvedValueOnce("0.95");
    mockDecide.mockResolvedValue({
      answers: { category: { type: "choice", choice: "Updates", confidence: 0.9, probabilities: {} } },
      latencyMs: 50,
    });
    mockComplete.mockResolvedValueOnce("t1:Promotions");

    const result = await categorizeThreads([threads[0]!]);

    expect(result.get("t1")).toBe("Promotions");
    expect(mockComplete).toHaveBeenCalledTimes(1);
  });

  it("keeps Jet's best guess when no chat provider is configured", async () => {
    vi.mocked(isAiAvailable).mockResolvedValue(false);
    mockDecide.mockResolvedValue({
      answers: { category: { type: "choice", choice: "Promotions", confidence: 0.2, probabilities: {} } },
      latencyMs: 80,
    });

    const result = await categorizeThreads([threads[0]!]);

    expect(result.get("t1")).toBe("Promotions");
    expect(mockComplete).not.toHaveBeenCalled();
  });

  it("falls back to the LLM when a decision request fails", async () => {
    mockDecide.mockRejectedValue(new Error("server down"));
    mockComplete.mockResolvedValueOnce("t1:Updates");

    const result = await categorizeThreads([threads[0]!]);

    expect(result.get("t1")).toBe("Updates");
  });

  it("maps priority choice answers with a null reason", async () => {
    mockDecide.mockResolvedValue({
      answers: { priority: { type: "choice", choice: "urgent", confidence: 0.88, probabilities: {} } },
      latencyMs: 90,
    });

    const result = await prioritizeThreads([threads[1]!]);

    expect(result.get("t2")).toEqual({ priority: "urgent", reason: null });
  });

  it("uses one declarative noul question per label and applies the threshold", async () => {
    mockDecide.mockImplementation(async (_state: string, questions: Record<string, DecisionQuestion>) => {
      const answers: Record<string, { type: "noul"; noul: number }> = {};
      for (const id of Object.keys(questions)) {
        answers[id] = { type: "noul", noul: id === "label-jobs" ? 0.8 : 0.2 };
      }
      return { answers, latencyMs: 100 };
    });

    const result = await classifyThreadsBySmartLabels(
      [threads[0]!],
      [
        { labelId: "label-jobs", description: "Job applications" },
        { labelId: "label-orders", description: "Shopping orders" },
      ],
    );

    expect(result.get("t1")).toEqual(["label-jobs"]);
    expect(mockDecide).toHaveBeenCalledTimes(1);
    const questions = mockDecide.mock.calls[0]![1] as Record<string, DecisionQuestion>;
    expect(questions["label-jobs"]).toMatchObject({ type: "noul" });
    expect((questions["label-jobs"] as { instructions: string }).instructions).toBe(
      "This email matches the label: Job applications.",
    );
  });

  it("asks for category and notify in a single decision", async () => {
    mockDecide.mockResolvedValue({
      answers: {
        category: { type: "choice", choice: "Primary", confidence: 0.9, probabilities: {} },
        notify: { type: "choice", choice: "notify", confidence: 0.8, probabilities: {} },
      },
      latencyMs: 90,
    });

    const result = await decideNotification(threads[1]!);

    expect(result).toEqual({ category: "Primary", notify: "notify", confidence: 0.8 });
    expect(mockDecide).toHaveBeenCalledTimes(1);
    const questions = mockDecide.mock.calls[0]![1] as Record<string, DecisionQuestion>;
    expect(questions.category).toMatchObject({ type: "choice" });
    expect(questions.notify).toMatchObject({ type: "choice" });
  });

  it("returns a silent decision when Jet says the email can wait", async () => {
    mockDecide.mockResolvedValue({
      answers: {
        category: { type: "choice", choice: "Updates", confidence: 0.9, probabilities: {} },
        notify: { type: "choice", choice: "silent", confidence: 0.85, probabilities: {} },
      },
      latencyMs: 70,
    });

    const result = await decideNotification(threads[0]!);

    expect(result).toEqual({ category: "Updates", notify: "silent", confidence: 0.85 });
  });

  it("returns null when the notify answer is below its threshold", async () => {
    mockDecide.mockResolvedValue({
      answers: {
        category: { type: "choice", choice: "Primary", confidence: 0.9, probabilities: {} },
        notify: { type: "choice", choice: "notify", confidence: 0.2, probabilities: {} },
      },
      latencyMs: 60,
    });

    expect(await decideNotification(threads[0]!)).toBeNull();
  });

  it("returns null without calling Jet when the decision provider is unavailable", async () => {
    vi.mocked(isDecisionAvailable).mockResolvedValue(false);

    expect(await decideNotification(threads[0]!)).toBeNull();
    expect(mockDecide).not.toHaveBeenCalled();
  });
});
