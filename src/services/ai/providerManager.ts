import { getSetting, getSecureSetting } from "@/services/db/settings";
import { AiError } from "./errors";
import type { AiProvider, AiProviderClient, DecisionClient, DecisionProvider } from "./types";
import { DEFAULT_MODELS, MODEL_SETTINGS } from "./types";
import { t } from "@/i18n";
import { createClaudeProvider, clearClaudeProvider } from "./providers/claudeProvider";
import { createOpenAIProvider, clearOpenAIProvider } from "./providers/openaiProvider";
import { createGeminiProvider, clearGeminiProvider } from "./providers/geminiProvider";
import { createOllamaProvider, clearOllamaProvider } from "./providers/ollamaProvider";
import { createCopilotProvider, clearCopilotProvider } from "./providers/copilotProvider";
import { createCustomProvider, clearCustomProvider } from "./providers/customProvider";
import { createJetProvider } from "./providers/jetProvider";

const API_KEY_SETTINGS: Record<Exclude<AiProvider, "ollama">, string> = {
  claude: "claude_api_key",
  openai: "openai_api_key",
  gemini: "gemini_api_key",
  copilot: "copilot_api_key",
  custom: "custom_api_key",
};

let cachedProvider: { name: AiProvider; key: string; client: AiProviderClient } | null = null;
let cachedJet: { key: string; client: DecisionClient } | null = null;
let decisionHealth: { checkedAt: number; ok: boolean } | null = null;

/** Re-checking /health on every classification batch would add latency; 15s is enough. */
const DECISION_HEALTH_TTL_MS = 15_000;

export async function getActiveProviderName(): Promise<AiProvider> {
  const setting = await getSetting("ai_provider");
  if (setting === "openai" || setting === "gemini" || setting === "ollama" || setting === "copilot" || setting === "custom") return setting;
  return "claude";
}

export async function getActiveProvider(): Promise<AiProviderClient> {
  const providerName = await getActiveProviderName();

  if (providerName === "ollama") {
    const serverUrl = (await getSetting("ollama_server_url")) ?? "http://localhost:11434";
    const model = (await getSetting("ollama_model")) ?? "llama3.2";
    const cacheKey = `${serverUrl}|${model}`;

    if (cachedProvider && cachedProvider.name === "ollama" && cachedProvider.key === cacheKey) {
      return cachedProvider.client;
    }

    const client = createOllamaProvider(serverUrl, model);
    cachedProvider = { name: "ollama", key: cacheKey, client };
    return client;
  }

  if (providerName === "custom") {
    const baseUrl = (await getSetting("custom_base_url")) ?? "";
    const model = (await getSetting("custom_model")) ?? "";
    if (!baseUrl || !model) {
      throw new AiError("NOT_CONFIGURED", t("Custom provider is not configured"));
    }
    // API key is optional: some OpenAI-compatible endpoints (local servers) don't need one.
    const apiKey = (await getSecureSetting("custom_api_key")) ?? "";
    const cacheKey = `${baseUrl}|${apiKey}|${model}`;

    if (cachedProvider && cachedProvider.name === "custom" && cachedProvider.key === cacheKey) {
      return cachedProvider.client;
    }

    const client = createCustomProvider(baseUrl, apiKey, model);
    cachedProvider = { name: "custom", key: cacheKey, client };
    return client;
  }

  const keySetting = API_KEY_SETTINGS[providerName];
  const apiKey = await getSecureSetting(keySetting);

  if (!apiKey) {
    throw new AiError("NOT_CONFIGURED", t("{provider} API key not configured", { provider: providerName }));
  }

  const model = (await getSetting(MODEL_SETTINGS[providerName])) ?? DEFAULT_MODELS[providerName];
  const cacheKey = `${apiKey}|${model}`;

  if (cachedProvider && cachedProvider.name === providerName && cachedProvider.key === cacheKey) {
    return cachedProvider.client;
  }

  let client: AiProviderClient;
  switch (providerName) {
    case "claude":
      client = createClaudeProvider(apiKey, model);
      break;
    case "openai":
      client = createOpenAIProvider(apiKey, model);
      break;
    case "gemini":
      client = createGeminiProvider(apiKey, model);
      break;
    case "copilot":
      client = createCopilotProvider(apiKey, model);
      break;
  }

  cachedProvider = { name: providerName, key: cacheKey, client };
  return client;
}

export async function isAiAvailable(): Promise<boolean> {
  try {
    const enabled = await getSetting("ai_enabled");
    if (enabled === "false") return false;
    const providerName = await getActiveProviderName();

    if (providerName === "ollama") {
      const serverUrl = await getSetting("ollama_server_url");
      return !!serverUrl;
    }

    if (providerName === "custom") {
      const baseUrl = await getSetting("custom_base_url");
      const model = await getSetting("custom_model");
      return !!baseUrl && !!model;
    }

    const keySetting = API_KEY_SETTINGS[providerName];
    const key = await getSecureSetting(keySetting);
    return !!key;
  } catch {
    return false;
  }
}

export async function getActiveDecisionProviderName(): Promise<DecisionProvider> {
  const setting = await getSetting("ai_decision_provider");
  return setting === "jet" ? "jet" : "none";
}

/**
 * Build (or reuse) the local decision client. Returns null when the user has
 * not opted into the local decision model, so callers can skip it cheaply.
 */
export async function getJetDecisionClient(): Promise<DecisionClient | null> {
  if ((await getActiveDecisionProviderName()) !== "jet") return null;

  const baseUrl = (await getSetting("jet_base_url")) ?? "http://127.0.0.1:10000";
  const model = (await getSetting("jet_model")) ?? "jet-0.6b";
  // The local server needs no key by default; allow one for non-loopback hosts.
  const apiKey = (await getSecureSetting("jet_api_key")) ?? "";
  const cacheKey = `${baseUrl}|${apiKey}|${model}`;

  if (cachedJet && cachedJet.key === cacheKey) {
    return cachedJet.client;
  }

  const client = createJetProvider(baseUrl, apiKey, model);
  cachedJet = { key: cacheKey, client };
  return client;
}

/** True when the local decision model is selected and its /health probe passes. */
export async function isDecisionAvailable(): Promise<boolean> {
  try {
    // Respect the global AI master switch, like isAiAvailable() does.
    const enabled = await getSetting("ai_enabled");
    if (enabled === "false") return false;
    if ((await getActiveDecisionProviderName()) !== "jet") return false;

    const now = Date.now();
    if (decisionHealth && now - decisionHealth.checkedAt < DECISION_HEALTH_TTL_MS) {
      return decisionHealth.ok;
    }

    const client = await getJetDecisionClient();
    const ok = client ? await client.testConnection() : false;
    decisionHealth = { checkedAt: Date.now(), ok };
    return ok;
  } catch {
    return false;
  }
}

export function clearProviderClients(): void {
  cachedProvider = null;
  cachedJet = null;
  decisionHealth = null;
  clearClaudeProvider();
  clearOpenAIProvider();
  clearGeminiProvider();
  clearOllamaProvider();
  clearCopilotProvider();
  clearCustomProvider();
}
