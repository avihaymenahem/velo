import {
  DAVNamespaceShort,
  getBasicAuthHeaders,
  propfind,
  type DAVClient,
  type DAVCredentials,
} from "tsdav";
import { davFetch } from "./davFetch";

/**
 * Tolerant CalDAV login that replaces DAVClient.login().
 *
 * Why: tsdav's login() discovers the calendar home with a rigid chain
 * (root PROPFIND current-user-principal → PROPFIND principal →
 * calendar-home-set) and requires each response's href to string-contain the
 * previous URL. Some servers — notably NetEase 企业邮 (qiye.163.com) — do not
 * implement current-user-principal (404 propstat) and instead serve
 * calendar-home-set on the root URL's response, so tsdav throws
 * "cannot find homeUrl" even though the data is right there. iOS tolerates
 * this; tsdav does not.
 *
 * Instead this login:
 *  1. PROPFINDs the root once for BOTH current-user-principal and
 *     calendar-home-set (verified against NetEase: the combined request
 *     returns the principal prop as empty/404 and the home-set with 200).
 *  2. Takes calendar-home-set from ANY response that carries it; falls back
 *     to the standard principal flow when only current-user-principal is
 *     present (iCloud/Fastmail/Nextcloud etc.).
 *  3. Injects authHeaders + account directly into the client, skipping
 *     login() entirely — every DAVClient method (fetchCalendars,
 *     fetchCalendarObjects, create/update/deleteCalendarObject) reads
 *     this.account + this.authHeaders + this.fetchOverride.
 */

interface HomeSetProp {
  href?: string;
}

function propHref(
  props: Record<string, unknown> | undefined,
  key: string,
): string | null {
  const value = props?.[key] as HomeSetProp | undefined;
  return value?.href ?? null;
}

export async function loginCalDavClient(
  client: DAVClient,
  credentials: DAVCredentials,
  serverUrl: string,
): Promise<void> {
  const headers = getBasicAuthHeaders(credentials);

  const rootResponses = await propfind({
    url: serverUrl,
    props: {
      [`${DAVNamespaceShort.DAV}:current-user-principal`]: {},
      [`${DAVNamespaceShort.CALDAV}:calendar-home-set`]: {},
    },
    depth: "0",
    headers,
    fetch: davFetch,
  });

  // tsdav's davRequest answers non-multistatus replies with a single
  // pseudo-response ({ ok: false, status, statusText }).
  const first = rootResponses[0];
  if (first && first.ok === false && typeof first.status === "number") {
    if (first.status === 401) {
      throw new Error("Invalid credentials");
    }
    throw new Error(`CalDAV server error: ${first.status} ${first.statusText}`);
  }

  let homeUrl: string | null = null;
  let principalUrl: string | null = null;
  for (const response of rootResponses) {
    const homeSetHref = propHref(response.props, "calendarHomeSet");
    if (homeSetHref) {
      homeUrl = new URL(homeSetHref, serverUrl).href;
    }
    const principalHref = propHref(response.props, "currentUserPrincipal");
    if (principalHref) {
      principalUrl = new URL(principalHref, serverUrl).href;
    }
  }

  // Standard servers only expose calendar-home-set on the principal.
  if (!homeUrl && principalUrl) {
    const principalResponses = await propfind({
      url: principalUrl,
      props: { [`${DAVNamespaceShort.CALDAV}:calendar-home-set`]: {} },
      depth: "0",
      headers,
      fetch: davFetch,
    });
    for (const response of principalResponses) {
      const homeSetHref = propHref(response.props, "calendarHomeSet");
      if (homeSetHref) {
        homeUrl = new URL(homeSetHref, serverUrl).href;
      }
    }
  }

  if (!homeUrl) {
    throw new Error("cannot find calendar home");
  }

  client.authHeaders = headers;
  client.account = {
    accountType: "caldav",
    serverUrl,
    rootUrl: serverUrl,
    principalUrl: principalUrl ?? serverUrl,
    homeUrl,
    credentials,
  };
}
