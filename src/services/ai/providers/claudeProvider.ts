import Anthropic from "@anthropic-ai/sdk";
import type { AiProviderClient, AiCompletionRequest } from "../types";
import { createProviderFactory } from "../providerFactory";
import { proxyFetch } from "@/services/network/proxyManager";

const factory = createProviderFactory(
  (apiKey) =>
    new Anthropic({ apiKey, dangerouslyAllowBrowser: true, fetch: proxyFetch }),
);

export function createClaudeProvider(apiKey: string, model: string): AiProviderClient {
  const client = factory.getClient(apiKey);

  return {
    async complete(req: AiCompletionRequest): Promise<string> {
      const response = await client.messages.create(
        {
          model,
          max_tokens: req.maxTokens ?? 1024,
          system: req.systemPrompt,
          messages: [{ role: "user", content: req.userContent }],
        },
        { signal: req.signal },
      );

      const textBlock = response.content.find((b) => b.type === "text");
      return textBlock?.text ?? "";
    },

    async testConnection(): Promise<boolean> {
      try {
        await client.messages.create({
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

export function clearClaudeProvider(): void {
  factory.clear();
}
