import OpenAI from "openai";
import type { AiProviderClient, AiCompletionRequest } from "../types";
import { proxyFetch } from "@/services/network/proxyManager";

let instance: OpenAI | null = null;
let cachedKey: string | null = null;

/**
 * Normalize an OpenAI-compatible base URL. Keeps an explicit version path
 * (e.g. ".../v1", ".../v2") when the user already included one, and appends
 * "/v1" otherwise (e.g. "https://api.deepseek.com" -> ".../v1").
 */
export function normalizeBaseUrl(url: string): string {
  const trimmed = url.replace(/\/+$/, "");
  return /\/v\d+$/.test(trimmed) ? trimmed : `${trimmed}/v1`;
}

function getClient(baseUrl: string, apiKey: string, model: string): OpenAI {
  const cacheKey = `${baseUrl}|${apiKey}|${model}`;
  if (!instance || cachedKey !== cacheKey) {
    instance = new OpenAI({
      baseURL: normalizeBaseUrl(baseUrl),
      // Some self-hosted compatible endpoints need no key; OpenAI SDK requires one.
      apiKey: apiKey || "custom",
      dangerouslyAllowBrowser: true,
      fetch: proxyFetch,
    });
    cachedKey = cacheKey;
  }
  return instance;
}

export function createCustomProvider(baseUrl: string, apiKey: string, model: string): AiProviderClient {
  const client = getClient(baseUrl, apiKey, model);

  return {
    async complete(req: AiCompletionRequest): Promise<string> {
      const response = await client.chat.completions.create(
        {
          model,
          max_tokens: req.maxTokens ?? 1024,
          messages: [
            { role: "system", content: req.systemPrompt },
            { role: "user", content: req.userContent },
          ],
        },
        { signal: req.signal },
      );

      return response.choices[0]?.message?.content ?? "";
    },

    async testConnection(): Promise<boolean> {
      try {
        await client.chat.completions.create(
          {
            model,
            max_tokens: 10,
            messages: [{ role: "user", content: "Say hi" }],
          },
          // A wedged gateway would otherwise leave the Test button spinning for
          // the SDK's 10-minute default timeout.
          { timeout: 15_000 },
        );
        return true;
      } catch {
        return false;
      }
    },
  };
}

export async function listCustomModels(baseUrl: string, apiKey: string): Promise<string[]> {
  const client = new OpenAI({
    baseURL: normalizeBaseUrl(baseUrl),
    apiKey: apiKey || "custom",
    dangerouslyAllowBrowser: true,
    fetch: proxyFetch,
  });
  const page = await client.models.list();
  const ids: string[] = [];
  for await (const model of page) {
    if (model.id) ids.push(model.id);
  }
  return ids;
}

export function clearCustomProvider(): void {
  instance = null;
  cachedKey = null;
}
