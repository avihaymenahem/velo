/**
 * Global proxy manager for Velo.
 *
 * Applies to AI provider API requests and app update checks for providers
 * that don't define their own proxy (per-provider override is a future
 * extension). Gmail / IMAP mail traffic is NOT proxied.
 *
 * Modes:
 * - "auto":   follow the OS network configuration (default, no extra setup)
 * - "off":    no app-level proxy; requests go direct (best effort — an
 *             OS-level proxy may still apply)
 * - "custom": route all proxied traffic through `proxy_url` (http/https)
 */
import { fetch } from "@tauri-apps/plugin-http";
import { getSetting } from "@/services/db/settings";

export type ProxyMode = "auto" | "off" | "custom";

export interface ProxyConfig {
  mode: ProxyMode;
  /** Proxy server URL, only meaningful in "custom" mode. */
  url: string;
}

export interface ProxyTestResult {
  ok: boolean;
  latencyMs?: number;
  error?: string;
}

const PROBE_URL = "http://www.gstatic.com/generate_204";
const PROBE_TIMEOUT_MS = 8_000;

// Cached config so hot paths (every AI request) don't hit SQLite. Only
// getProxyConfig() populates it; clearProxyConfigCache() invalidates it —
// the Settings UI must call that whenever proxy_mode / proxy_url change.
let cachedConfig: ProxyConfig | null = null;

export async function getProxyConfig(): Promise<ProxyConfig> {
  if (cachedConfig) return cachedConfig;

  const modeSetting = await getSetting("proxy_mode");
  const mode: ProxyMode =
    modeSetting === "off" || modeSetting === "custom" ? modeSetting : "auto";
  const url = (await getSetting("proxy_url")) ?? "";

  const config: ProxyConfig = { mode, url };
  cachedConfig = config;
  return config;
}

/** Invalidate the cached config — call after `proxy_mode`/`proxy_url` change. */
export function clearProxyConfigCache(): void {
  cachedConfig = null;
}

/**
 * Drop-in replacement for the platform fetch that respects the global proxy
 * setting. Reads the config on every call (cached in memory), so clients
 * holding a reference pick up proxy changes without being rebuilt.
 */
export async function proxyFetch(
  input: URL | Request | string,
  init?: RequestInit,
): Promise<Response> {
  const config = await getProxyConfig();
  const options = { ...init } as RequestInit & {
    proxy?: { all: string };
  };
  if (config.mode === "custom" && config.url) {
    options.proxy = { all: config.url };
  }
  return fetch(input, options);
}

/**
 * Probe connectivity along the current network path (through the custom
 * proxy when one is configured). Measures round-trip latency to a
 * lightweight 204 endpoint.
 */
export async function testProxy(): Promise<ProxyTestResult> {
  const config = await getProxyConfig();
  if (config.mode === "custom" && !config.url) {
    return { ok: false, error: "NO_PROXY_URL" };
  }

  const started = performance.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    try {
      const response = await proxyFetch(PROBE_URL, { signal: controller.signal });
      if (!response.ok && response.status !== 204) {
        return {
          ok: false,
          latencyMs: Math.round(performance.now() - started),
          error: `HTTP ${response.status}`,
        };
      }
      return {
        ok: true,
        latencyMs: Math.round(performance.now() - started),
      };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    const aborted =
      err instanceof Error && (err.name === "AbortError" || err.message.includes("abort"));
    return {
      ok: false,
      error: aborted ? "TIMEOUT" : err instanceof Error ? err.message : String(err),
    };
  }
}
