import { proxyFetch } from "@/services/network/proxyManager";
import type {
  DecisionAnswer,
  DecisionClient,
  DecisionQuestion,
  DecisionResult,
} from "../types";

/** The local server is a typed-decision model, not an OpenAI-compatible chat API. */
const DEFAULT_BASE_URL = "http://127.0.0.1:10000";
const DECIDE_TIMEOUT_MS = 15_000;
const HEALTH_TIMEOUT_MS = 5_000;

/**
 * Thrown when the local decision server cannot answer (down, loading, timeout,
 * bad response). Callers treat this as "Jet unavailable" and fall back to the
 * LLM path rather than surfacing an error to the user.
 */
export class JetUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JetUnavailableError";
  }
}

export function normalizeJetBaseUrl(url: string): string {
  const trimmed = (url || "").trim().replace(/\/+$/, "");
  return trimmed || DEFAULT_BASE_URL;
}

function withTimeout(signal: AbortSignal | undefined, timeoutMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const forwardAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", forwardAbort, { once: true });
  }
  const cleanup = () => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forwardAbort);
  };
  return { signal: controller.signal, cleanup };
}

interface SystemOneResponse {
  answers?: Record<string, DecisionAnswer>;
  latency_ms?: number;
}

export function createJetProvider(baseUrl: string, apiKey: string, model: string): DecisionClient {
  const base = normalizeJetBaseUrl(baseUrl);

  return {
    async decide(
      state: string,
      questions: Record<string, DecisionQuestion>,
      opts?: { signal?: AbortSignal },
    ): Promise<DecisionResult> {
      const { signal, cleanup } = withTimeout(opts?.signal, DECIDE_TIMEOUT_MS);
      try {
        const headers: Record<string, string> = { "content-type": "application/json" };
        if (apiKey) headers.authorization = `Bearer ${apiKey}`;

        const response = await proxyFetch(`${base}/v1/systemone`, {
          method: "POST",
          headers,
          body: JSON.stringify({ model, state, questions }),
          signal,
        });

        if (!response.ok) {
          throw new JetUnavailableError(`Jet returned HTTP ${response.status}`);
        }

        const payload = (await response.json()) as SystemOneResponse;
        return {
          answers: payload.answers ?? {},
          latencyMs: typeof payload.latency_ms === "number" ? payload.latency_ms : null,
        };
      } catch (err) {
        if (err instanceof JetUnavailableError) throw err;
        throw new JetUnavailableError(err instanceof Error ? err.message : String(err));
      } finally {
        cleanup();
      }
    },

    async testConnection(): Promise<boolean> {
      const { signal, cleanup } = withTimeout(undefined, HEALTH_TIMEOUT_MS);
      try {
        const headers: Record<string, string> = {};
        if (apiKey) headers.authorization = `Bearer ${apiKey}`;
        const response = await proxyFetch(`${base}/health`, { headers, signal });
        if (!response.ok) return false;
        const payload = (await response.json()) as { status?: string };
        return payload.status === "ok";
      } catch {
        return false;
      } finally {
        cleanup();
      }
    },
  };
}