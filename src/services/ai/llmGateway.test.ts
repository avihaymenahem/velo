import { describe, it, expect, beforeEach, vi } from "vitest";

const mockComplete = vi.fn();

vi.mock("./providerManager", () => ({
  getActiveProvider: vi.fn(() => ({
    complete: mockComplete,
    testConnection: vi.fn(() => Promise.resolve(true)),
  })),
  getActiveProviderName: vi.fn(() => Promise.resolve("claude")),
  isAiAvailable: vi.fn(() => Promise.resolve(true)),
}));

vi.mock("@/services/db/aiAudit", () => ({
  addAuditEntry: vi.fn(() => Promise.resolve()),
}));

vi.mock("@/i18n", () => ({
  t: (key: string) => key,
}));

const mockGetSetting = vi.fn((_key: string) => Promise.resolve<string | null>(null));

vi.mock("@/services/db/settings", () => ({
  getSetting: (key: string) => mockGetSetting(key),
}));

import { callLlm, resolveDataLevel, FEATURE_DEFAULT_LEVELS } from "./llmGateway";
import { getActiveProviderName } from "./providerManager";
import { addAuditEntry } from "@/services/db/aiAudit";
import { AiError } from "./errors";

describe("resolveDataLevel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSetting.mockImplementation(() => Promise.resolve(null));
  });

  it("returns the per-feature default when no settings exist", async () => {
    expect(await resolveDataLevel("auto_categorize")).toBe("L0");
    expect(await resolveDataLevel("auto_prioritize")).toBe("L0");
    expect(await resolveDataLevel("daily_digest")).toBe("L0");
    expect(await resolveDataLevel("compose")).toBe("L2");
    expect(await resolveDataLevel("transform")).toBe("L2");
    expect(await resolveDataLevel("summary")).toBe("L1");
    expect(await resolveDataLevel("reply")).toBe("L1");
    expect(await resolveDataLevel("smart_label")).toBe("L1");
  });

  it("every feature has a default level", () => {
    const keys = Object.keys(FEATURE_DEFAULT_LEVELS);
    expect(keys.length).toBeGreaterThanOrEqual(13);
    for (const level of Object.values(FEATURE_DEFAULT_LEVELS)) {
      expect(["L0", "L1", "L2"]).toContain(level);
    }
  });

  it("applies the global ai_data_level override", async () => {
    mockGetSetting.mockImplementation((key: string) =>
      Promise.resolve(key === "ai_data_level" ? "L2" : null),
    );
    expect(await resolveDataLevel("summary")).toBe("L2");
    expect(await resolveDataLevel("auto_categorize")).toBe("L2");
  });

  it("per-feature override wins over the global override", async () => {
    mockGetSetting.mockImplementation((key: string) => {
      if (key === "ai_feature_level_summary") return Promise.resolve("L0");
      if (key === "ai_data_level") return Promise.resolve("L2");
      return Promise.resolve(null);
    });
    expect(await resolveDataLevel("summary")).toBe("L0");
    // Other features still follow the global override.
    expect(await resolveDataLevel("reply")).toBe("L2");
  });

  it("ignores invalid setting values", async () => {
    mockGetSetting.mockImplementation((key: string) =>
      Promise.resolve(key.startsWith("ai_feature_level_") ? "L9" : null),
    );
    expect(await resolveDataLevel("summary")).toBe("L1");
  });
});

describe("callLlm — data levels", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSetting.mockImplementation(() => Promise.resolve(null));
  });

  it("L0 sends the meta block only and never the body", async () => {
    mockComplete.mockResolvedValueOnce("ok");

    const result = await callLlm("auto_categorize", "SYS", {
      meta: "META",
      body: "sk_live_ABCDEFGHIJKLMNOP secret",
    });

    expect(mockComplete).toHaveBeenCalledWith(
      expect.objectContaining({ systemPrompt: "SYS", userContent: "META" }),
    );
    const sent = mockComplete.mock.calls[0]?.[0]?.userContent;
    expect(sent).not.toContain("sk_live_ABCDEFGHIJKLMNOP");
    expect(result.level).toBe("L0");
    expect(result.redactionCount).toBe(0);
  });

  it("L1 redacts the body before sending", async () => {
    mockComplete.mockResolvedValueOnce("ok");

    const result = await callLlm("summary", "SYS", {
      meta: "META",
      body: "您的验证码是 883901，请勿泄露",
    });

    const sent = mockComplete.mock.calls[0]?.[0]?.userContent;
    expect(sent).toBe("META\n\n您的验证码是 ⟨OTP_1⟩，请勿泄露");
    expect(sent).not.toContain("883901");
    expect(result.level).toBe("L1");
    expect(result.redactionCount).toBe(1);
  });

  it("L1 without meta sends only the redacted body", async () => {
    mockComplete.mockResolvedValueOnce("ok");

    await callLlm("summary", "SYS", { body: "验证码 883901" });

    expect(mockComplete.mock.calls[0]?.[0]?.userContent).toBe("验证码 ⟨OTP_1⟩");
  });

  it("L2 sends the raw body", async () => {
    mockComplete.mockResolvedValueOnce("ok");

    const result = await callLlm("compose", "SYS", {
      body: "sk_live_ABCDEFGHIJKLMNOP and 验证码 883901",
    });

    const sent = mockComplete.mock.calls[0]?.[0]?.userContent;
    expect(sent).toBe("sk_live_ABCDEFGHIJKLMNOP and 验证码 883901");
    expect(result.level).toBe("L2");
    expect(result.redactionCount).toBe(0);
  });

  it("respects detector toggles from settings for L1", async () => {
    mockGetSetting.mockImplementation((key: string) =>
      Promise.resolve(key === "ai_redact_otp" ? "false" : null),
    );
    mockComplete.mockResolvedValueOnce("ok");

    const result = await callLlm("summary", "SYS", { body: "验证码 883901" });

    expect(mockComplete.mock.calls[0]?.[0]?.userContent).toBe("验证码 883901");
    expect(result.redactionCount).toBe(0);
  });
});

describe("callLlm — trusted sender", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSetting.mockImplementation(() => Promise.resolve(null));
  });

  it("upgrades L1 to L2 for trusted senders", async () => {
    mockComplete.mockResolvedValueOnce("ok");

    const result = await callLlm(
      "reply",
      "SYS",
      { meta: "META", body: "验证码 883901" },
      { trustedSender: true },
    );

    const sent = mockComplete.mock.calls[0]?.[0]?.userContent;
    expect(sent).toBe("META\n\n验证码 883901");
    expect(result.level).toBe("L2");
  });

  it("never relaxes L0 for trusted senders", async () => {
    mockComplete.mockResolvedValueOnce("ok");

    const result = await callLlm(
      "auto_categorize",
      "SYS",
      { meta: "META", body: "验证码 883901" },
      { trustedSender: true },
    );

    expect(mockComplete.mock.calls[0]?.[0]?.userContent).toBe("META");
    expect(result.level).toBe("L0");
  });
});

describe("callLlm — audit trail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSetting.mockImplementation(() => Promise.resolve(null));
  });

  it("records a successful call", async () => {
    mockComplete.mockResolvedValueOnce("SUMMARY");

    await callLlm("summary", "SYS", { meta: "META", body: "验证码 883901" });

    expect(addAuditEntry).toHaveBeenCalledTimes(1);
    const entry = vi.mocked(addAuditEntry).mock.calls[0]?.[0];
    expect(entry).toMatchObject({
      feature: "summary",
      dataLevel: "L1",
      redactionCount: 1,
      destination: "claude",
      isLocal: false,
      success: true,
      error: null,
    });
    expect(entry?.charsSent).toBe("META\n\n验证码 ⟨OTP_1⟩".length);
  });

  it("marks local providers in the audit entry", async () => {
    vi.mocked(getActiveProviderName).mockResolvedValueOnce("ollama");
    mockComplete.mockResolvedValueOnce("ok");

    await callLlm("summary", "SYS", { body: "text" });

    expect(vi.mocked(addAuditEntry).mock.calls[0]?.[0]?.isLocal).toBe(true);
  });

  it("records failures with success=false and maps error codes", async () => {
    mockComplete.mockRejectedValueOnce(new Error("401 invalid api key"));

    await expect(
      callLlm("summary", "SYS", { body: "text" }),
    ).rejects.toMatchObject({ code: "AUTH_ERROR" });

    const entry = vi.mocked(addAuditEntry).mock.calls[0]?.[0];
    expect(entry?.success).toBe(false);
    expect(entry?.error).toContain("401");
  });

  it("never lets an audit failure break the AI call", async () => {
    vi.mocked(addAuditEntry).mockRejectedValueOnce(new Error("db down"));
    mockComplete.mockResolvedValueOnce("SUMMARY");

    const result = await callLlm("summary", "SYS", { body: "text" });

    expect(result.text).toBe("SUMMARY");
  });

  it("returns the provider text with level and redaction count", async () => {
    mockComplete.mockResolvedValueOnce("the summary");

    const result = await callLlm("summary", "SYS", { body: "plain" });

    expect(result).toEqual({ text: "the summary", level: "L1", redactionCount: 0 });
  });
});
