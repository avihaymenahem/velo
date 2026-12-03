import { describe, it, expect, beforeEach, vi } from "vitest";

const mockFetch = vi.fn();

vi.mock("@/services/network/proxyManager", () => ({
  proxyFetch: (...args: unknown[]) => mockFetch(...args),
}));

import {
  createJetProvider,
  JetUnavailableError,
  normalizeJetBaseUrl,
} from "./jetProvider";

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

describe("normalizeJetBaseUrl", () => {
  it("strips trailing slashes", () => {
    expect(normalizeJetBaseUrl("http://127.0.0.1:10000///")).toBe("http://127.0.0.1:10000");
  });

  it("falls back to the local default", () => {
    expect(normalizeJetBaseUrl("")).toBe("http://127.0.0.1:10000");
  });
});

describe("createJetProvider", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("posts state and questions to /v1/systemone and parses answers", async () => {
    mockFetch.mockResolvedValueOnce(
      response({
        answers: {
          category: { type: "choice", choice: "Updates", confidence: 0.88, probabilities: { Updates: 0.9 } },
        },
        latency_ms: 123,
      }),
    );

    const client = createJetProvider("http://127.0.0.1:10000///", "secret", "jet-0.6b");
    const result = await client.decide("From: billing@stripe.com", {
      category: { type: "choice", instructions: "Pick one.", criteria: { Updates: "Receipts" } },
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:10000/v1/systemone");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      "content-type": "application/json",
      authorization: "Bearer secret",
    });

    const body = JSON.parse(init.body as string) as {
      model: string;
      state: string;
      questions: Record<string, unknown>;
    };
    expect(body.model).toBe("jet-0.6b");
    expect(body.state).toBe("From: billing@stripe.com");
    expect(body.questions.category).toEqual({
      type: "choice",
      instructions: "Pick one.",
      criteria: { Updates: "Receipts" },
    });
    expect(result.answers.category).toEqual({
      type: "choice",
      choice: "Updates",
      confidence: 0.88,
      probabilities: { Updates: 0.9 },
    });
    expect(result.latencyMs).toBe(123);
  });

  it("omits the authorization header when no API key is set", async () => {
    mockFetch.mockResolvedValueOnce(response({ answers: {} }));

    const client = createJetProvider("http://127.0.0.1:10000", "", "jet-0.6b");
    await client.decide("state", { q: { type: "noul", instructions: "Statement." } });

    const [, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(init.headers).not.toHaveProperty("authorization");
  });

  it("throws JetUnavailableError on a non-2xx response", async () => {
    mockFetch.mockResolvedValueOnce(response({ error: "loading" }, 503));

    const client = createJetProvider("http://127.0.0.1:10000", "", "jet-0.6b");
    await expect(
      client.decide("state", { q: { type: "noul", instructions: "Statement." } }),
    ).rejects.toBeInstanceOf(JetUnavailableError);
  });

  it("throws JetUnavailableError when the request fails", async () => {
    mockFetch.mockRejectedValueOnce(new Error("connection refused"));

    const client = createJetProvider("http://127.0.0.1:10000", "", "jet-0.6b");
    await expect(
      client.decide("state", { q: { type: "noul", instructions: "Statement." } }),
    ).rejects.toBeInstanceOf(JetUnavailableError);
  });

  it("reports health from /health", async () => {
    mockFetch.mockResolvedValueOnce(response({ status: "ok", model: "jet-0.6b", backend: "metal" }));

    const client = createJetProvider("http://127.0.0.1:10000", "", "jet-0.6b");
    await expect(client.testConnection()).resolves.toBe(true);

    const [url] = mockFetch.mock.calls[0] as [string];
    expect(url).toBe("http://127.0.0.1:10000/health");
  });

  it("returns false when health is not ok", async () => {
    mockFetch.mockResolvedValueOnce(response({ status: "loading" }, 503));

    const client = createJetProvider("http://127.0.0.1:10000", "", "jet-0.6b");
    await expect(client.testConnection()).resolves.toBe(false);
  });
});