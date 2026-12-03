import { describe, it, expect, beforeEach, vi } from "vitest";

const mockProxyFetch = vi.fn();

vi.mock("@/services/network/proxyManager", () => ({
  proxyFetch: (...args: unknown[]) => mockProxyFetch(...args),
}));

import { createGeminiProvider, clearGeminiProvider } from "./geminiProvider";

function okResponse(data: unknown) {
  return {
    ok: true,
    status: 200,
    json: async () => data,
    text: async () => JSON.stringify(data),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("geminiProvider", () => {
  describe("complete", () => {
    it("calls the REST endpoint with the API key header and JSON body", async () => {
      mockProxyFetch.mockResolvedValue(
        okResponse({
          candidates: [{ content: { parts: [{ text: "Hello!" }] } }],
        }),
      );

      const provider = createGeminiProvider("AI test-key", "gemini-2.5-flash");
      const result = await provider.complete({
        systemPrompt: "You are helpful",
        userContent: "Hi",
      });

      expect(result).toBe("Hello!");
      expect(mockProxyFetch).toHaveBeenCalledTimes(1);
      const [url, init] = mockProxyFetch.mock.calls[0] as [
        string,
        RequestInit & Record<string, unknown>,
      ];
      expect(url).toBe(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
      );
      expect(init.method).toBe("POST");
      expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("AI test-key");
      expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
      expect(JSON.parse(init.body as string)).toEqual({
        systemInstruction: { parts: [{ text: "You are helpful" }] },
        contents: [{ role: "user", parts: [{ text: "Hi" }] }],
      });
    });

    it("omits systemInstruction when no system prompt is given", async () => {
      mockProxyFetch.mockResolvedValue(
        okResponse({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }),
      );

      const provider = createGeminiProvider("AI test-key", "gemini-2.5-flash");
      await provider.complete({ userContent: "Hi" });

      const init = mockProxyFetch.mock.calls[0]?.[1] as RequestInit;
      expect(JSON.parse(init.body as string)).toEqual({
        contents: [{ role: "user", parts: [{ text: "Hi" }] }],
      });
    });

    it("joins multiple text parts in the response", async () => {
      mockProxyFetch.mockResolvedValue(
        okResponse({
          candidates: [
            { content: { parts: [{ text: "Hello" }, { text: " " }, { text: "world" }] } },
          ],
        }),
      );

      const provider = createGeminiProvider("AI test-key", "gemini-2.5-flash");
      const result = await provider.complete({ userContent: "Hi" });

      expect(result).toBe("Hello world");
    });

    it("returns empty string when no candidates come back", async () => {
      mockProxyFetch.mockResolvedValue(okResponse({}));

      const provider = createGeminiProvider("AI test-key", "gemini-2.5-flash");
      const result = await provider.complete({ userContent: "Hi" });

      expect(result).toBe("");
    });

    it("throws with the status and body on HTTP errors", async () => {
      mockProxyFetch.mockResolvedValue({
        ok: false,
        status: 429,
        text: async () => "rate limited",
      });

      const provider = createGeminiProvider("AI test-key", "gemini-2.5-flash");
      await expect(provider.complete({ userContent: "Hi" })).rejects.toThrow(
        "Gemini API error 429: rate limited",
      );
    });
  });

  describe("testConnection", () => {
    it("returns true on success", async () => {
      mockProxyFetch.mockResolvedValue(
        okResponse({ candidates: [{ content: { parts: [{ text: "hi" }] } }] }),
      );

      const provider = createGeminiProvider("AI test-key", "gemini-2.5-flash");
      expect(await provider.testConnection()).toBe(true);
    });

    it("returns false when the request fails", async () => {
      mockProxyFetch.mockRejectedValue(new Error("network error"));

      const provider = createGeminiProvider("AI test-key", "gemini-2.5-flash");
      expect(await provider.testConnection()).toBe(false);
    });
  });

  it("clearGeminiProvider is a harmless no-op", () => {
    expect(() => clearGeminiProvider()).not.toThrow();
  });
});
