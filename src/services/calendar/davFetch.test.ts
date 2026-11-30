vi.mock("@tauri-apps/plugin-http", () => ({
  fetch: vi.fn(),
}));

import { fetch as pluginFetch } from "@tauri-apps/plugin-http";
import { davFetch } from "./davFetch";

const fakeResponse = { ok: true, status: 200 } as unknown as Response;

describe("davFetch", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("translates redirect: 'manual' into maxRedirections: 0 for the plugin", async () => {
    vi.mocked(pluginFetch).mockResolvedValue(fakeResponse);

    await davFetch("https://caldav.example.com/.well-known/caldav", {
      method: "PROPFIND",
      redirect: "manual",
      headers: { Depth: "0" },
    });

    expect(pluginFetch).toHaveBeenCalledWith(
      "https://caldav.example.com/.well-known/caldav",
      expect.objectContaining({
        method: "PROPFIND",
        maxRedirections: 0,
        headers: { Depth: "0" },
      }),
    );
    const init = vi.mocked(pluginFetch).mock.calls[0][1];
    expect(init).not.toHaveProperty("redirect");
  });

  it("keeps redirect: 'manual' semantics by never overriding a plugin maxRedirections", async () => {
    vi.mocked(pluginFetch).mockResolvedValue(fakeResponse);

    await davFetch("https://caldav.example.com/", {
      method: "PROPFIND",
      redirect: "manual",
      maxRedirections: 5,
    });

    expect(pluginFetch).toHaveBeenCalledWith(
      "https://caldav.example.com/",
      expect.objectContaining({ maxRedirections: 0 }),
    );
  });

  it("passes init through unchanged when redirect is not 'manual'", async () => {
    vi.mocked(pluginFetch).mockResolvedValue(fakeResponse);

    await davFetch("https://caldav.example.com/", {
      method: "PROPFIND",
      headers: { Depth: "1" },
    });

    expect(pluginFetch).toHaveBeenCalledWith("https://caldav.example.com/", {
      method: "PROPFIND",
      headers: { Depth: "1" },
    });
  });

  it("passes undefined init through when omitted", async () => {
    vi.mocked(pluginFetch).mockResolvedValue(fakeResponse);

    await davFetch("https://caldav.example.com/");

    expect(pluginFetch).toHaveBeenCalledWith(
      "https://caldav.example.com/",
      undefined,
    );
  });
});
