/**
 * Google AI (Gemini) provider.
 *
 * Calls the Generative Language REST API directly via proxyFetch instead of
 * the @google/generative-ai SDK, so requests respect the global proxy setting
 * (the SDK does not support a custom fetch implementation).
 */
import type { AiProviderClient, AiCompletionRequest } from "../types";
import { proxyFetch } from "@/services/network/proxyManager";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta";

interface GeminiResponse {
  candidates?: {
    content?: {
      parts?: { text?: string }[];
    };
  }[];
}

async function generateContent(
  apiKey: string,
  model: string,
  userContent: string,
  systemPrompt?: string,
  signal?: AbortSignal,
): Promise<string> {
  const body: Record<string, unknown> = {
    contents: [{ role: "user", parts: [{ text: userContent }] }],
  };
  if (systemPrompt) {
    body.systemInstruction = { parts: [{ text: systemPrompt }] };
  }

  const response = await proxyFetch(
    `${API_BASE}/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(body),
      signal,
    },
  );

  if (!response.ok) {
    throw new Error(`Gemini API error ${response.status}: ${await response.text()}`);
  }

  const data = (await response.json()) as GeminiResponse;
  return (
    data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? ""
  );
}

export function createGeminiProvider(apiKey: string, modelId: string): AiProviderClient {
  return {
    async complete(req: AiCompletionRequest): Promise<string> {
      return generateContent(apiKey, modelId, req.userContent, req.systemPrompt, req.signal);
    },

    async testConnection(): Promise<boolean> {
      try {
        await generateContent(apiKey, modelId, "Say hi");
        return true;
      } catch {
        return false;
      }
    },
  };
}

/** Kept for API compatibility with providerManager; the REST client is stateless. */
export function clearGeminiProvider(): void {
  // no-op
}
