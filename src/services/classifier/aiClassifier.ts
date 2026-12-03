import {
  isThreadCategory,
  type ClassifyInput,
  type ClassifyModels,
  type ClassifyResult,
  type ThreadCategory,
} from "./types";

const DEFAULT_DECISION_THRESHOLD = 0.5;

/**
 * Classify a batch of threads with the AI models.
 *
 * Strategy (mirrors the previous inline implementation):
 * 1. Ask the local decision model first, one email per call.
 * 2. Accept its answer when confidence ≥ the configured threshold.
 * 3. Send low-confidence / failed / unchanged ones to the chat model.
 * 4. When no chat model is configured, keep the decision model's best guess.
 *
 * Provider- and Velo-specific details live in the injected models, so this
 * function is fully testable with fakes and reusable outside Velo.
 */
export async function classifyWithAi(
  inputs: ClassifyInput[],
  models: ClassifyModels,
): Promise<Map<string, ClassifyResult>> {
  const results = new Map<string, ClassifyResult>();
  if (inputs.length === 0) return results;

  const { decision, chat } = models;
  if (!decision && !chat) return results;

  const threshold = models.decisionThreshold ?? DEFAULT_DECISION_THRESHOLD;
  const bestEffort = new Map<string, { category: ThreadCategory; confidence: number }>();
  const needsChat: ClassifyInput[] = [];

  if (decision) {
    // The model classifies one email at a time reliably; a shared state across
    // several emails collapses to the same answer.
    for (const input of inputs) {
      try {
        const answer = await decision.decideCategory(input);
        if (answer && isThreadCategory(answer.category)) {
          if (answer.confidence >= threshold) {
            results.set(input.threadId, {
              threadId: input.threadId,
              category: answer.category,
              source: "jet",
              confidence: answer.confidence,
            });
          } else {
            bestEffort.set(input.threadId, answer);
            needsChat.push(input);
          }
        } else {
          needsChat.push(input);
        }
      } catch {
        needsChat.push(input);
      }
    }
  } else {
    needsChat.push(...inputs);
  }

  if (needsChat.length > 0) {
    if (chat) {
      const fallback = await chat.categorize(needsChat);
      for (const input of needsChat) {
        const category = fallback.get(input.threadId);
        if (category && isThreadCategory(category)) {
          results.set(input.threadId, {
            threadId: input.threadId,
            category,
            source: "llm",
          });
        }
      }
    } else {
      // Decision model is the only configured backend: keep its best guess.
      for (const input of needsChat) {
        const guess = bestEffort.get(input.threadId);
        if (guess) {
          results.set(input.threadId, {
            threadId: input.threadId,
            category: guess.category,
            source: "jet",
            confidence: guess.confidence,
          });
        }
      }
    }
  }

  return results;
}
