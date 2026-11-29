import OpenAI from "openai";
import type { AiProviderClient, AiCompletionRequest } from "../types";
import { createProviderFactory } from "../providerFactory";
import { proxyFetch } from "@/services/network/proxyManager";

const factory = createProviderFactory(
  (apiKey) =>
    new OpenAI({
      apiKey,
      baseURL: "https://models.github.ai/inference",
      defaultHeaders: { "X-GitHub-Api-Version": "2022-11-28" },
      dangerouslyAllowBrowser: true,
      fetch: proxyFetch,
    }),
);

export function createCopilotProvider(apiKey: string, model: string): AiProviderClient {
  const client = factory.getClient(apiKey);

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
        await client.chat.completions.create({
          model,
          max_tokens: 10,
          messages: [{ role: "user", content: "Say hi" }],
        });
        return true;
      } catch {
        return false;
      }
    },
  };
}

export function clearCopilotProvider(): void {
  factory.clear();
}
