import { loginCalDavClient } from "./davLogin";
import { davFetch } from "./davFetch";
import { propfind, getBasicAuthHeaders } from "tsdav";

vi.mock("tsdav", () => ({
  DAVNamespaceShort: {
    DAV: "d",
    CALDAV: "c",
    CARDDAV: "card",
    CALENDAR_SERVER: "cs",
    CALDAV_APPLE: "ca",
  },
  getBasicAuthHeaders: vi.fn(() => ({ authorization: "Basic dXNlcjpwYXNz" })),
  propfind: vi.fn(),
}));

vi.mock("./davFetch", () => ({
  davFetch: vi.fn(),
}));

function makeClient() {
  return { authHeaders: undefined, account: undefined } as unknown as Parameters<
    typeof loginCalDavClient
  >[0];
}

function davResponse(props: Record<string, unknown>) {
  return { href: "/", status: 207, statusText: "", ok: true, props };
}

describe("loginCalDavClient", () => {
  beforeEach(() => {
    vi.mocked(propfind).mockReset();
  });

  it("resolves homeUrl from the root PROPFIND when calendar-home-set is served there (NetEase shape)", async () => {
    vi.mocked(propfind).mockResolvedValue([
      davResponse({
        // NetEase returns the principal prop as empty (404 propstat)
        currentUserPrincipal: {},
        calendarHomeSet: { href: "/caldav/dav/user@example.com/calendar/" },
      }),
    ]);
    const client = makeClient();

    await loginCalDavClient(
      client,
      { username: "user", password: "pass" },
      "https://caldav.example.com/",
    );

    expect(propfind).toHaveBeenCalledTimes(1);
    expect(propfind).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "https://caldav.example.com/",
        depth: "0",
        fetch: davFetch,
        props: {
          "d:current-user-principal": {},
          "c:calendar-home-set": {},
        },
      }),
    );
    expect(client.authHeaders).toEqual({ authorization: "Basic dXNlcjpwYXNz" });
    expect(client.account).toEqual({
      accountType: "caldav",
      serverUrl: "https://caldav.example.com/",
      rootUrl: "https://caldav.example.com/",
      principalUrl: "https://caldav.example.com/",
      homeUrl: "https://caldav.example.com/caldav/dav/user@example.com/calendar/",
      credentials: { username: "user", password: "pass" },
    });
  });

  it("falls back to the principal flow when only current-user-principal is returned", async () => {
    vi.mocked(propfind)
      .mockResolvedValueOnce([
        davResponse({ currentUserPrincipal: { href: "/principals/user/" } }),
      ])
      .mockResolvedValueOnce([
        davResponse({ calendarHomeSet: { href: "/calendars/user/" } }),
      ]);
    const client = makeClient();

    await loginCalDavClient(
      client,
      { username: "user", password: "pass" },
      "https://caldav.example.com/",
    );

    expect(propfind).toHaveBeenCalledTimes(2);
    expect(propfind).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        url: "https://caldav.example.com/principals/user/",
        props: { "c:calendar-home-set": {} },
      }),
    );
    expect(client.account?.homeUrl).toBe(
      "https://caldav.example.com/calendars/user/",
    );
    expect(client.account?.principalUrl).toBe(
      "https://caldav.example.com/principals/user/",
    );
  });

  it("throws Invalid credentials on a 401 root response", async () => {
    vi.mocked(propfind).mockResolvedValue([
      { href: "/", status: 401, statusText: "Unauthorized", ok: false },
    ]);
    const client = makeClient();

    await expect(
      loginCalDavClient(
        client,
        { username: "user", password: "wrong" },
        "https://caldav.example.com/",
      ),
    ).rejects.toThrow("Invalid credentials");
    expect(client.account).toBeUndefined();
  });

  it("surfaces HTTP errors from the root PROPFIND", async () => {
    vi.mocked(propfind).mockResolvedValue([
      { href: "/", status: 400, statusText: "Bad Request", ok: false },
    ]);

    await expect(
      loginCalDavClient(
        makeClient(),
        { username: "user", password: "pass" },
        "https://caldav.example.com/",
      ),
    ).rejects.toThrow("CalDAV server error: 400 Bad Request");
  });

  it("throws when no server response carries calendar-home-set", async () => {
    vi.mocked(propfind)
      .mockResolvedValueOnce([
        davResponse({ currentUserPrincipal: { href: "/principals/user/" } }),
      ])
      .mockResolvedValueOnce([davResponse({})]);

    await expect(
      loginCalDavClient(
        makeClient(),
        { username: "user", password: "pass" },
        "https://caldav.example.com/",
      ),
    ).rejects.toThrow("cannot find calendar home");
  });

  it("authenticates with the Basic header derived from tsdav", async () => {
    vi.mocked(propfind).mockResolvedValue([
      davResponse({ calendarHomeSet: { href: "/cal/" } }),
    ]);

    await loginCalDavClient(
      makeClient(),
      { username: "user", password: "pass" },
      "https://caldav.example.com/",
    );

    expect(getBasicAuthHeaders).toHaveBeenCalledWith({
      username: "user",
      password: "pass",
    });
  });
});
