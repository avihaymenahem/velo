import { t } from "@/i18n";
import { davFetch } from "./davFetch";
import { loginCalDavClient } from "./davLogin";

/**
 * Shared error message for CalDAV URLs that cannot be parsed even after
 * normalization. Exported so components (save/create paths) render the exact
 * same message as `testCalDavConnection`.
 */
export const INVALID_CALDAV_URL_MESSAGE =
  "Invalid server address. Please enter the full URL, e.g. https://caldav.example.com";

interface CalDavPreset {
  name: string;
  domains: string[];
  caldavUrl: string;
  authMethod: "basic" | "oauth2";
}

const PRESETS: CalDavPreset[] = [
  {
    name: "Google",
    domains: ["gmail.com", "googlemail.com", "google.com"],
    caldavUrl: "https://apidata.googleusercontent.com/caldav/v2/",
    authMethod: "oauth2",
  },
  {
    name: "iCloud",
    domains: ["icloud.com", "me.com", "mac.com"],
    caldavUrl: "https://caldav.icloud.com",
    authMethod: "basic",
  },
  {
    name: "Fastmail",
    domains: ["fastmail.com", "fastmail.fm", "messagingengine.com"],
    caldavUrl: "https://caldav.fastmail.com/",
    authMethod: "basic",
  },
  {
    name: "Zoho",
    domains: ["zoho.com", "zohomail.com"],
    caldavUrl: "https://calendar.zoho.com/caldav/",
    authMethod: "basic",
  },
  {
    name: "GMX",
    domains: ["gmx.com", "gmx.net", "gmx.de"],
    caldavUrl: "https://caldav.gmx.net/",
    authMethod: "basic",
  },
];

/**
 * NetEase Enterprise Mail (网易企业邮箱) serves CalDAV from region-specific
 * hosts, and its mail domains are usually custom domains, so email-based
 * preset matching cannot find them. Infer the CalDAV server from the
 * account's IMAP host instead (mapping per official office.163.com help
 * docs): 华北 imap.qiye.163.com → caldav.qiye.163.com,
 * 华东 imaphz.qiye.163.com → caldavhz.qiye.163.com.
 */
const NETEASE_CALDAV_BY_IMAP_HOST: Record<string, string> = {
  "imap.qiye.163.com": "https://caldav.qiye.163.com",
  "imaphz.qiye.163.com": "https://caldavhz.qiye.163.com",
};

/**
 * Suggest a CalDAV server URL based on the account's IMAP host. Returns null
 * for unknown hosts.
 */
export function suggestCalDavUrlForImapHost(
  imapHost: string | null | undefined,
): string | null {
  if (!imapHost) {
    return null;
  }
  return NETEASE_CALDAV_BY_IMAP_HOST[imapHost.trim().toLowerCase()] ?? null;
}

export interface CalDavDiscoveryResult {
  providerName: string | null;
  caldavUrl: string | null;
  authMethod: "basic" | "oauth2";
  needsAppPassword: boolean;
}

/**
 * Discover CalDAV settings from an email address.
 * Matches known providers by domain, or attempts .well-known/caldav discovery.
 */
export async function discoverCalDavSettings(email: string): Promise<CalDavDiscoveryResult> {
  const domain = email.split("@")[1]?.toLowerCase();
  if (!domain) {
    return { providerName: null, caldavUrl: null, authMethod: "basic", needsAppPassword: false };
  }

  // Check known presets
  for (const preset of PRESETS) {
    if (preset.domains.includes(domain)) {
      return {
        providerName: preset.name,
        caldavUrl: preset.caldavUrl,
        authMethod: preset.authMethod,
        needsAppPassword: preset.name === "iCloud",
      };
    }
  }

  // Attempt .well-known/caldav discovery (RFC 6764)
  const wellKnownUrl = await tryWellKnownDiscovery(domain);
  if (wellKnownUrl) {
    return {
      providerName: null,
      caldavUrl: wellKnownUrl,
      authMethod: "basic",
      needsAppPassword: false,
    };
  }

  // Try common Nextcloud path
  const nextcloudUrl = await tryNextcloudDiscovery(domain);
  if (nextcloudUrl) {
    return {
      providerName: "Nextcloud",
      caldavUrl: nextcloudUrl,
      authMethod: "basic",
      needsAppPassword: false,
    };
  }

  return { providerName: null, caldavUrl: null, authMethod: "basic", needsAppPassword: false };
}

async function tryWellKnownDiscovery(domain: string): Promise<string | null> {
  try {
    const response = await davFetch(`https://${domain}/.well-known/caldav`, {
      method: "GET",
      maxRedirections: 0,
    });

    // RFC 6764: server should respond with 301/302 redirect to the CalDAV endpoint
    if (response.status === 301 || response.status === 302) {
      const location = response.headers.get("Location");
      if (location) {
        // Handle relative URLs
        if (location.startsWith("/")) {
          return `https://${domain}${location}`;
        }
        return location;
      }
    }

    // Some servers respond with 200 directly at the well-known URL
    if (response.ok) {
      return `https://${domain}/.well-known/caldav`;
    }
  } catch {
    // Discovery failed — not all servers support this
  }
  return null;
}

async function tryNextcloudDiscovery(domain: string): Promise<string | null> {
  try {
    const response = await davFetch(`https://${domain}/remote.php/dav/`, {
      method: "OPTIONS",
    });
    if (response.ok || response.status === 401) {
      // 401 means the endpoint exists but requires auth
      return `https://${domain}/remote.php/dav/`;
    }
  } catch {
    // Not a Nextcloud instance
  }
  return null;
}

/**
 * Normalize a user-entered CalDAV server URL: trims whitespace and prepends
 * `https://` when no http(s) scheme is present. Returns null when the result
 * still cannot be parsed as a URL.
 */
export function normalizeCalDavUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    new URL(withScheme);
    return withScheme;
  } catch {
    return null;
  }
}

/**
 * Test CalDAV connection with given credentials.
 */
export async function testCalDavConnection(
  url: string,
  username: string,
  password: string,
): Promise<{ success: boolean; message: string; calendarCount?: number }> {
  const serverUrl = normalizeCalDavUrl(url);
  if (!serverUrl) {
    return {
      success: false,
      message: t(INVALID_CALDAV_URL_MESSAGE),
    };
  }

  try {
    const { DAVClient } = await import("tsdav");
    const client = new DAVClient({
      serverUrl,
      credentials: { username, password },
      authMethod: "Basic",
      defaultAccountType: "caldav",
      fetch: davFetch,
    });

    await loginCalDavClient(client, { username, password }, serverUrl);
    const calendars = await client.fetchCalendars();

    return {
      success: true,
      message:
        calendars.length === 1
          ? t("Connected — found 1 calendar")
          : t("Connected — found {count} calendars", { count: calendars.length }),
      calendarCount: calendars.length,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : t("Connection failed");
    return { success: false, message };
  }
}
