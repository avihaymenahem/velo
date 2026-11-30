import { fetch as tauriFetch } from "@tauri-apps/plugin-http";

export type DavFetch = typeof tauriFetch;

/**
 * Fetch implementation for ALL CalDAV HTTP traffic — tsdav requests and RFC
 * 6764 `.well-known` discovery.
 *
 * tsdav runs in the WebView, whose global `fetch` is subject to the Tauri
 * CSP `connect-src` allowlist (tauri.conf.json) and to CORS. CalDAV servers
 * are user-configured and send no CORS headers, so every request fails with a
 * bare WebKit "Load failed". Routing through tauri-plugin-http executes the
 * request in Rust, where neither CSP nor CORS applies (the `http:default`
 * capability already allows https://*). Same pattern as proxyManager and
 * unsubscribeManager.
 */
export const davFetch: DavFetch = (input, init) => {
  if (init?.redirect === "manual") {
    // The plugin ignores `redirect` and follows redirects by default, which
    // breaks tsdav's RFC 6764 service discovery (it reads the 3xx Location
    // header itself). `maxRedirections: 0` is the plugin's equivalent of
    // `redirect: "manual"`: return the 3xx response untouched.
    const { redirect: _ignored, ...rest } = init;
    return tauriFetch(input, { ...rest, maxRedirections: 0 });
  }
  return tauriFetch(input, init);
};
