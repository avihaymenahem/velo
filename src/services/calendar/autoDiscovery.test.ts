import {
  discoverCalDavSettings,
  testCalDavConnection,
  normalizeCalDavUrl,
  suggestCalDavUrlForImapHost,
  INVALID_CALDAV_URL_MESSAGE,
} from "./autoDiscovery";
import { davFetch } from "./davFetch";
import { loginCalDavClient } from "./davLogin";

vi.mock("tsdav", () => ({
  DAVClient: vi.fn(),
}));

vi.mock("./davFetch", () => ({
  davFetch: vi.fn(),
}));

vi.mock("./davLogin", () => ({
  loginCalDavClient: vi.fn().mockResolvedValue(undefined),
}));

describe("discoverCalDavSettings", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns Google preset for gmail.com", async () => {
    const result = await discoverCalDavSettings("user@gmail.com");
    expect(result).toEqual({
      providerName: "Google",
      caldavUrl: "https://apidata.googleusercontent.com/caldav/v2/",
      authMethod: "oauth2",
      needsAppPassword: false,
    });
  });

  it("returns iCloud preset for icloud.com with needsAppPassword", async () => {
    const result = await discoverCalDavSettings("user@icloud.com");
    expect(result).toEqual({
      providerName: "iCloud",
      caldavUrl: "https://caldav.icloud.com",
      authMethod: "basic",
      needsAppPassword: true,
    });
  });

  it("returns Fastmail preset for fastmail.com", async () => {
    const result = await discoverCalDavSettings("user@fastmail.com");
    expect(result).toEqual({
      providerName: "Fastmail",
      caldavUrl: "https://caldav.fastmail.com/",
      authMethod: "basic",
      needsAppPassword: false,
    });
  });

  it("returns Google preset with oauth2 authMethod", async () => {
    const result = await discoverCalDavSettings("user@googlemail.com");
    expect(result.authMethod).toBe("oauth2");
  });

  it("returns null caldavUrl for unknown domain with no .well-known", async () => {
    vi.mocked(davFetch).mockRejectedValue(new Error("Network error"));

    const result = await discoverCalDavSettings("user@unknown-domain.example");
    expect(result).toEqual({
      providerName: null,
      caldavUrl: null,
      authMethod: "basic",
      needsAppPassword: false,
    });
  });

  it("returns redirect Location for unknown domain with .well-known 301", async () => {
    vi.mocked(davFetch).mockResolvedValue({
      status: 301,
      ok: false,
      headers: new Headers({
        Location: "https://caldav.unknown-domain.example/dav/",
      }),
    } as Response);

    const result = await discoverCalDavSettings("user@unknown-domain.example");
    expect(result).toEqual({
      providerName: null,
      caldavUrl: "https://caldav.unknown-domain.example/dav/",
      authMethod: "basic",
      needsAppPassword: false,
    });
  });
});

describe("testCalDavConnection", () => {
  it("returns success with calendar count on successful connection", async () => {
    const { DAVClient } = await import("tsdav");
    const mockFetchCalendars = vi
      .fn()
      .mockResolvedValue([{ displayName: "Personal" }, { displayName: "Work" }]);

    vi.mocked(DAVClient).mockImplementation(function () {
      return {
        fetchCalendars: mockFetchCalendars,
      } as unknown as InstanceType<typeof DAVClient>;
    });

    const result = await testCalDavConnection(
      "https://caldav.example.com",
      "user",
      "pass",
    );
    expect(result).toEqual({
      success: true,
      message: "Connected — found 2 calendars",
      calendarCount: 2,
    });
    expect(loginCalDavClient).toHaveBeenCalledWith(
      expect.anything(),
      { username: "user", password: "pass" },
      "https://caldav.example.com",
    );
  });

  it("returns failure with error message on failed connection", async () => {
    vi.mocked(loginCalDavClient).mockRejectedValueOnce(
      new Error("Invalid credentials"),
    );

    const result = await testCalDavConnection(
      "https://caldav.example.com",
      "user",
      "wrong-pass",
    );
    expect(result).toEqual({
      success: false,
      message: "Invalid credentials",
    });
  });
});

describe("normalizeCalDavUrl", () => {
  it("prepends https:// to a bare hostname", () => {
    expect(normalizeCalDavUrl("caldav.qiye.163.com")).toBe("https://caldav.qiye.163.com");
  });

  it("trims surrounding whitespace", () => {
    expect(normalizeCalDavUrl("  https://caldav.example.com/dav  ")).toBe(
      "https://caldav.example.com/dav",
    );
  });

  it("keeps an existing scheme and port", () => {
    expect(normalizeCalDavUrl("http://caldav.local:8443/dav/")).toBe("http://caldav.local:8443/dav/");
  });

  it("returns null for empty input", () => {
    expect(normalizeCalDavUrl("")).toBeNull();
    expect(normalizeCalDavUrl("   ")).toBeNull();
  });

  it("returns null for input that is still unparseable after normalization", () => {
    expect(normalizeCalDavUrl("not a url")).toBeNull();
    expect(normalizeCalDavUrl("https://")).toBeNull();
  });
});

describe("testCalDavConnection URL normalization", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("normalizes a bare hostname before constructing the client", async () => {
    const { DAVClient } = await import("tsdav");
    const mockLogin = vi.fn().mockResolvedValue(undefined);
    const mockFetchCalendars = vi.fn().mockResolvedValue([]);

    vi.mocked(DAVClient).mockImplementation(function () {
      return {
        login: mockLogin,
        fetchCalendars: mockFetchCalendars,
      } as unknown as InstanceType<typeof DAVClient>;
    });

    const result = await testCalDavConnection(
      "caldav.qiye.163.com",
      "user",
      "pass",
    );

    expect(result.success).toBe(true);
    expect(DAVClient).toHaveBeenCalledWith(
      expect.objectContaining({
        serverUrl: "https://caldav.qiye.163.com",
        fetch: davFetch,
      }),
    );
  });

  it("returns a friendly error without constructing a client for an unparseable URL", async () => {
    const { DAVClient } = await import("tsdav");
    vi.mocked(DAVClient).mockClear();

    const result = await testCalDavConnection("not a url", "user", "pass");

    expect(result).toEqual({
      success: false,
      message: INVALID_CALDAV_URL_MESSAGE,
    });
    expect(DAVClient).not.toHaveBeenCalled();
  });
});

describe("suggestCalDavUrlForImapHost", () => {
  it("maps the NetEase 华北 IMAP host to its CalDAV server", () => {
    expect(suggestCalDavUrlForImapHost("imap.qiye.163.com")).toBe(
      "https://caldav.qiye.163.com",
    );
  });

  it("maps the NetEase 华东 IMAP host to its CalDAV server", () => {
    expect(suggestCalDavUrlForImapHost("imaphz.qiye.163.com")).toBe(
      "https://caldavhz.qiye.163.com",
    );
  });

  it("is case- and whitespace-insensitive", () => {
    expect(suggestCalDavUrlForImapHost("  IMAPHZ.QIYE.163.COM ")).toBe(
      "https://caldavhz.qiye.163.com",
    );
  });

  it("returns null for unknown hosts", () => {
    expect(suggestCalDavUrlForImapHost("imap.example.com")).toBeNull();
  });

  it("returns null for empty or missing input", () => {
    expect(suggestCalDavUrlForImapHost(null)).toBeNull();
    expect(suggestCalDavUrlForImapHost(undefined)).toBeNull();
    expect(suggestCalDavUrlForImapHost("  ")).toBeNull();
  });
});
