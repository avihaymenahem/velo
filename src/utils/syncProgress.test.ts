import { describe, it, expect } from "vitest";
import { aggregateSync, progressFraction, type AccountSyncState } from "./syncProgress";

const map = (...entries: Array<[string, AccountSyncState]>) => new Map(entries);

describe("progressFraction", () => {
  it("returns null without progress", () => {
    expect(progressFraction(undefined)).toBeNull();
  });

  it("treats checking as indeterminate", () => {
    expect(progressFraction({ phase: "checking", current: 0, total: 0 })).toBeNull();
  });

  it("weights phases so later phases never go backwards", () => {
    const labelsDone = progressFraction({ phase: "labels", current: 1, total: 1 })!;
    const threadsMid = progressFraction({ phase: "threads", current: 1, total: 2 })!;
    const messagesMid = progressFraction({ phase: "messages", current: 50, total: 100 })!;
    expect(labelsDone).toBeCloseTo(0.05);
    expect(threadsMid).toBeGreaterThan(labelsDone);
    expect(messagesMid).toBeGreaterThan(threadsMid);
    expect(progressFraction({ phase: "done", current: 2, total: 2 })).toBe(1);
  });

  it("returns null when a phase has no total", () => {
    expect(progressFraction({ phase: "messages", current: 3, total: 0 })).toBeNull();
  });
});

describe("aggregateSync", () => {
  it("returns null with no accounts", () => {
    expect(aggregateSync(new Map())).toBeNull();
  });

  it("reports overall percentage while syncing", () => {
    const display = aggregateSync(
      map(["a", { status: "syncing", progress: { phase: "messages", current: 50, total: 100 } }]),
    )!;
    expect(display.tone).toBe("syncing");
    expect(display.accountCount).toBe(1);
    expect(display.percent).toBe(60); // 20% before + 80% * 0.5
    expect(display.current).toBe(50);
    expect(display.total).toBe(100);
  });

  it("does not clear while another account is still syncing", () => {
    const display = aggregateSync(
      map(
        ["a", { status: "done" }],
        ["b", { status: "syncing", progress: { phase: "messages", current: 10, total: 20 } }],
      ),
    )!;
    expect(display.tone).toBe("syncing");
    expect(display.accountCount).toBe(1);
  });

  it("shows done only when every account finished", () => {
    const display = aggregateSync(map(["a", { status: "done" }], ["b", { status: "done" }]))!;
    expect(display.tone).toBe("done");
    expect(display.percent).toBe(100);
  });

  it("surfaces an error when nothing is syncing", () => {
    const display = aggregateSync(map(["a", { status: "error", error: "boom" }]))!;
    expect(display.tone).toBe("error");
    expect(display.error).toBe("boom");
  });

  it("sums counts across multiple syncing accounts", () => {
    const display = aggregateSync(
      map(
        ["a", { status: "syncing", progress: { phase: "messages", current: 5, total: 10 } }],
        ["b", { status: "syncing", progress: { phase: "messages", current: 15, total: 20 } }],
      ),
    )!;
    expect(display.accountCount).toBe(2);
    expect(display.current).toBe(20);
    expect(display.total).toBe(30);
  });
});
