import { describe, it, expect, vi } from "vitest";
import { classifyWithAi } from "./aiClassifier";
import type {
  ChatModel,
  ClassifyInput,
  DecisionModel,
  ThreadCategory,
} from "./types";

function input(threadId: string, overrides: Partial<ClassifyInput> = {}): ClassifyInput {
  return {
    threadId,
    labelIds: [],
    fromAddress: null,
    listUnsubscribe: null,
    subject: "",
    snippet: "",
    ...overrides,
  };
}

function decision(
  answers: Record<string, { category: ThreadCategory; confidence: number } | null>,
): DecisionModel {
  return {
    decideCategory: vi.fn(async (i: ClassifyInput) => answers[i.threadId] ?? null),
  };
}

function chat(map: Record<string, ThreadCategory>): ChatModel {
  return {
    categorize: vi.fn(async (_inputs: ClassifyInput[]) => new Map(Object.entries(map))),
  };
}

describe("classifyWithAi", () => {
  it("returns an empty map when no models are configured", async () => {
    const result = await classifyWithAi([input("t1")], {});
    expect(result.size).toBe(0);
  });

  it("keeps confident decision-model answers and skips the chat model", async () => {
    const chatModel = chat({});
    const result = await classifyWithAi([input("t1")], {
      decision: decision({ t1: { category: "Updates", confidence: 0.9 } }),
      chat: chatModel,
      decisionThreshold: 0.5,
    });

    expect(result.get("t1")).toEqual({
      threadId: "t1",
      category: "Updates",
      source: "jet",
      confidence: 0.9,
    });
    expect(chatModel.categorize).not.toHaveBeenCalled();
  });

  it("falls back to the chat model below the confidence threshold", async () => {
    const chatModel = chat({ t1: "Promotions" });
    const result = await classifyWithAi([input("t1")], {
      decision: decision({ t1: { category: "Updates", confidence: 0.2 } }),
      chat: chatModel,
      decisionThreshold: 0.5,
    });

    expect(result.get("t1")?.category).toBe("Promotions");
    expect(result.get("t1")?.source).toBe("llm");
    expect(chatModel.categorize).toHaveBeenCalledTimes(1);
  });

  it("falls back to the chat model when a decision request throws", async () => {
    const decisionModel: DecisionModel = {
      decideCategory: vi.fn(async () => {
        throw new Error("server down");
      }),
    };
    const chatModel = chat({ t1: "Updates" });

    const result = await classifyWithAi([input("t1")], {
      decision: decisionModel,
      chat: chatModel,
    });

    expect(result.get("t1")?.category).toBe("Updates");
    expect(result.get("t1")?.source).toBe("llm");
  });

  it("keeps the best-effort decision guess when no chat model is configured", async () => {
    const result = await classifyWithAi([input("t1")], {
      decision: decision({ t1: { category: "Promotions", confidence: 0.2 } }),
      decisionThreshold: 0.5,
    });

    expect(result.get("t1")?.category).toBe("Promotions");
    expect(result.get("t1")?.source).toBe("jet");
  });

  it("uses the chat model for every input when no decision model exists", async () => {
    const chatModel = chat({ t1: "Social", t2: "Newsletters" });
    const result = await classifyWithAi([input("t1"), input("t2")], { chat: chatModel });

    expect(result.get("t1")?.category).toBe("Social");
    expect(result.get("t2")?.category).toBe("Newsletters");
    expect(result.get("t1")?.source).toBe("llm");
  });
});
