export type AiProvider = "claude" | "openai" | "gemini" | "ollama" | "copilot" | "custom";

export interface AiCompletionRequest {
  systemPrompt: string;
  userContent: string;
  maxTokens?: number;
  /** Aborts the underlying request — used to enforce a global timeout. */
  signal?: AbortSignal;
}

export interface AiProviderClient {
  complete(req: AiCompletionRequest): Promise<string>;
  testConnection(): Promise<boolean>;
}

/**
 * Local typed-decision model (jet-0.6b). Unlike chat providers it returns
 * structured answers (choice / score / noul) from a single forward pass, so
 * it is kept out of the `AiProvider` union and used only for classification.
 */
export type DecisionProvider = "jet" | "none";

export type DecisionQuestion =
  | { type: "choice"; instructions: string; criteria: Record<string, string> }
  | { type: "score"; instructions: string; criteria: string[] }
  | { type: "noul"; instructions: string };

export interface DecisionChoiceAnswer {
  type: "choice";
  choice: string;
  confidence: number;
  probabilities: Record<string, number>;
}

export interface DecisionScoreAnswer {
  type: "score";
  score: number;
  confidence: number;
  probabilities: Record<string, number>;
  legend?: string[];
}

export interface DecisionNoulAnswer {
  type: "noul";
  noul: number;
}

export type DecisionAnswer = DecisionChoiceAnswer | DecisionScoreAnswer | DecisionNoulAnswer;

export interface DecisionResult {
  /** Answers keyed by the question id sent in the request. */
  answers: Record<string, DecisionAnswer | undefined>;
  /** Server-reported latency, when available. */
  latencyMs: number | null;
}

export interface DecisionClient {
  decide(
    state: string,
    questions: Record<string, DecisionQuestion>,
    opts?: { signal?: AbortSignal },
  ): Promise<DecisionResult>;
  testConnection(): Promise<boolean>;
}

export const DEFAULT_MODELS: Record<AiProvider, string> = {
  claude: "claude-haiku-4-5-20251001",
  openai: "gpt-4o-mini",
  gemini: "gemini-2.5-flash-preview-05-20",
  ollama: "llama3.2",
  copilot: "openai/gpt-4o-mini",
  custom: "",
};

export interface ModelOption {
  id: string;
  label: string;
}

// "ollama" and "custom" pick their model from free-text settings handled in
// their own provider-manager branches, so they have no fixed model lists.
export const PROVIDER_MODELS: Record<Exclude<AiProvider, "ollama" | "custom">, ModelOption[]> = {
  claude: [
    { id: "claude-haiku-4-5-20251001", label: "Claude Haiku 4.5" },
    { id: "claude-sonnet-4-20250514", label: "Claude Sonnet 4" },
    { id: "claude-opus-4-20250514", label: "Claude Opus 4" },
  ],
  openai: [
    { id: "gpt-4o-mini", label: "GPT-4o Mini" },
    { id: "gpt-4o", label: "GPT-4o" },
    { id: "gpt-4.1-nano", label: "GPT-4.1 Nano" },
    { id: "gpt-4.1-mini", label: "GPT-4.1 Mini" },
    { id: "gpt-4.1", label: "GPT-4.1" },
  ],
  gemini: [
    { id: "gemini-2.5-flash-preview-05-20", label: "Gemini 2.5 Flash" },
    { id: "gemini-2.5-pro-preview-05-06", label: "Gemini 2.5 Pro" },
  ],
  copilot: [
    { id: "openai/gpt-4o-mini", label: "GPT-4o Mini (Low)" },
    { id: "openai/gpt-4.1-nano", label: "GPT-4.1 Nano (Low)" },
    { id: "openai/gpt-4.1-mini", label: "GPT-4.1 Mini (High)" },
    { id: "openai/gpt-4o", label: "GPT-4o (High)" },
    { id: "openai/gpt-4.1", label: "GPT-4.1 (High)" },
  ],
};

export const MODEL_SETTINGS: Record<Exclude<AiProvider, "ollama" | "custom">, string> = {
  claude: "claude_model",
  openai: "openai_model",
  gemini: "gemini_model",
  copilot: "copilot_model",
};
