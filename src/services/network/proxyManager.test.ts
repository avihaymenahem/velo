import { describe, it, expect, beforeEach, vi } from "vitest";

const mockFetch = vi.fn();
const mockGetSetting = vi.fn();

vi.mock("@tauri-apps/plugin-http", () => ({
  fetch: (...args: unknown[]) => mockFetch(...args),
}));

vi.mock("@/services/db/settings", () => ({
  getSetting: (key: string) => mockGetSetting(key),
}));

import {
  getProxyConfig,
  clearProxyConfigCache,
  proxyFetch,
  testProxy,
} from "./proxyManager";

// Fresh settings map each test can mutate
let settings: Record<string, string | null> = {};

beforeEach(() => {
  vi.clearAllMocks();
  clearProxyConfigCache();
  settings = {};
  mockGetSetting.mockImplementation(async (key: string) => settings[key] ?? null);
});

describe("getProxyConfig", () => {
  it("defaults to auto mode with empty url when no settings exist", async () => {
    const config = await getProxyConfig();
    expect(config).toEqual({ mode: "auto", url: "" });
  });

  it("reads off and custom modes from settings", async () => {
    settings.proxy_mode = "off";
    expect((await getProxyConfig()).mode).toBe("off");

    clearProxyConfigCache();
    settings.proxy_mode = "custom";
    settings.proxy_url = "http://127.0.0.1:7890";
    expect(await getProxyConfig()).toEqual({
      mode: "custom",
      url: "http://127.0.0.1:7890",
    });
  });

  it("falls back to auto for unknown mode values", async () => {
    settings.proxy_mode = "bogus";
    expect((await getProxyConfig()).mode).toBe("auto");
  });

  it("caches the config so repeated calls skip the DB", async () => {
    await getProxyConfig();
    await getProxyConfig();
    await getProxyConfig();
    expect(mockGetSetting).toHaveBeenCalledTimes(2); // one call per key, once total
  });

  it("re-reads settings after the cache is cleared", async () => {
    await getProxyConfig();
    expect(mockGetSetting).toHaveBeenCalledTimes(2);

    clearProxyConfigCache();
    settings.proxy_mode = "custom";
    settings.proxy_url = "http://127.0.0.1:7890";
    const config = await getProxyConfig();

    expect(config).toEqual({ mode: "custom", url: "http://127.0.0.1:7890" });
    expect(mockGetSetting).toHaveBeenCalledTimes(4);
  });
});

describe("proxyFetch", () => {
  it("injects proxy.all in custom mode", async () => {
    settings.proxy_mode = "custom";
    settings.proxy_url = "http://127.0.0.1:7890";
    mockFetch.mockResolvedValue({ ok: true });

    await proxyFetch("https://api.example.com/v1/chat", { method: "POST" });

    expect(mockFetch).toHaveBeenCalledWith(
      "https://api.example.com/v1/chat",
      { method: "POST", proxy: { all: "http://127.0.0.1:7890" } },
    );
  });

  it("does not inject a proxy in auto mode", async () => {
    mockFetch.mockResolvedValue({ ok: true });

    await proxyFetch("https://api.example.com/v1/chat", { method: "GET" });

    expect(mockFetch).toHaveBeenCalledWith("https://api.example.com/v1/chat", {
      method: "GET",
    });
    const init = mockFetch.mock.calls[0]?.[1] as Record<string, unknown>;
    expect("proxy" in init).toBe(false);
  });

  it("does not inject a proxy in off mode", async () => {
    settings.proxy_mode = "off";
    mockFetch.mockResolvedValue({ ok: true });

    await proxyFetch("https://api.example.com/v1/chat");

    const init = mockFetch.mock.calls[0]?.[1] as Record<string, unknown>;
    expect("proxy" in init).toBe(false);
  });

  it("does not inject a proxy in custom mode when url is empty", async () => {
    settings.proxy_mode = "custom";
    settings.proxy_url = "";
    mockFetch.mockResolvedValue({ ok: true });

    await proxyFetch("https://api.example.com/v1/chat");

    const init = mockFetch.mock.calls[0]?.[1] as Record<string, unknown>;
    expect("proxy" in init).toBe(false);
  });

  it("works without init", async () => {
    mockFetch.mockResolvedValue({ ok: true });
    await proxyFetch("https://api.example.com");
    expect(mockFetch).toHaveBeenCalledWith("https://api.example.com", {});
  });
});

describe("testProxy", () => {
  it("reports ok with latency when the probe succeeds", async () => {
    mockFetch.mockResolvedValue({ ok: true, status: 204 });

    const result = await testProxy();

    expect(result.ok).toBe(true);
    expect(typeof result.latencyMs).toBe("number");
    expect(mockFetch).toHaveBeenCalledWith(
      "http://www.gstatic.com/generate_204",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("reports failure with the HTTP status for non-2xx probes", async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 502 });

    const result = await testProxy();

    expect(result).toEqual({ ok: false, latencyMs: expect.any(Number), error: "HTTP 502" });
  });

  it("reports failure when the probe throws", async () => {
    mockFetch.mockRejectedValue(new Error("network unreachable"));

    const result = await testProxy();

    expect(result.ok).toBe(false);
    expect(result.error).toContain("network unreachable");
  });

  it("fails fast in custom mode without a configured url", async () => {
    settings.proxy_mode = "custom";
    settings.proxy_url = "";

    const result = await testProxy();

    expect(result).toEqual({ ok: false, error: "NO_PROXY_URL" });
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
