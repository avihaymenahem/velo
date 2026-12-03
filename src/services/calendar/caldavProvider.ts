import { DAVClient, type DAVCalendar, type DAVObject } from "tsdav";
import type {
  CalendarProvider,
  CalendarProviderType,
  CalendarInfo,
  CalendarEventData,
  CalendarSyncResult,
  CreateEventInput,
  UpdateEventInput,
} from "./types";
import { generateVEvent, parseVEvent, patchVEvent } from "./icalHelper";
import { normalizeCalDavUrl } from "./autoDiscovery";
import { davFetch } from "./davFetch";
import { loginCalDavClient } from "./davLogin";
import { getAccount } from "@/services/db/accounts";
import { getCalendarsForAccount } from "@/services/db/calendars";
import { getCalendarEventsInRange } from "@/services/db/calendarEvents";

export class CalDAVProvider implements CalendarProvider {
  readonly type: CalendarProviderType = "caldav";
  private client: DAVClient | null = null;

  constructor(readonly accountId: string) {}

  private async getClient(): Promise<DAVClient> {
    if (this.client) return this.client;

    const account = await getAccount(this.accountId);
    if (!account) throw new Error("Account not found");

    const serverUrl = normalizeCalDavUrl(account.caldav_url ?? "");
    const username = account.caldav_username ?? account.email;
    const password = account.caldav_password;

    if (!serverUrl || !password) {
      throw new Error("CalDAV credentials not configured");
    }

    this.client = new DAVClient({
      serverUrl,
      credentials: { username, password },
      authMethod: "Basic",
      defaultAccountType: "caldav",
      fetch: davFetch,
    });

    await loginCalDavClient(this.client, { username, password }, serverUrl);
    return this.client;
  }

  async listCalendars(): Promise<CalendarInfo[]> {
    const client = await this.getClient();
    const calendars = await client.fetchCalendars();

    return calendars.map((cal, index) => ({
      remoteId: cal.url,
      displayName: typeof cal.displayName === "string" ? cal.displayName : `Calendar ${index + 1}`,
      color: extractCalendarColor(cal) ?? null,
      isPrimary: index === 0,
    }));
  }

  async fetchEvents(calendarRemoteId: string, timeMin: string, timeMax: string): Promise<CalendarEventData[]> {
    const client = await this.getClient();

    const objects = await client.fetchCalendarObjects({
      calendar: { url: calendarRemoteId } as DAVCalendar,
      timeRange: {
        start: timeMin,
        end: timeMax,
      },
    });

    return objects
      .filter((obj) => obj.data)
      .map((obj) => {
        const event = parseVEvent(obj.data!, obj.url);
        if (!event) return null;
        event.etag = obj.etag ?? null;
        return event;
      })
      .filter((e): e is CalendarEventData => e !== null);
  }

  async createEvent(calendarRemoteId: string, event: CreateEventInput): Promise<CalendarEventData> {
    const client = await this.getClient();
    const uid = crypto.randomUUID();
    const icalData = generateVEvent(event, uid);
    const filename = `${uid}.ics`;

    const response = await client.createCalendarObject({
      calendar: { url: calendarRemoteId } as DAVCalendar,
      filename,
      iCalString: icalData,
    });
    await assertWriteOk(response, "create event");

    // Normalise the collection URL to end with "/" so the object URL matches
    // what a later sync fetches back (avoids storing two ids for one event).
    const base = calendarRemoteId.endsWith("/") ? calendarRemoteId : `${calendarRemoteId}/`;
    const remoteEventId = `${base}${filename}`;

    const parsed = parseVEvent(icalData, remoteEventId);
    if (!parsed) throw new Error("Generated VEVENT failed to parse");
    const headerEtag = response?.headers?.get?.("ETag") ?? null;
    if (headerEtag) parsed.etag = headerEtag;
    return parsed;
  }

  async updateEvent(
    calendarRemoteId: string,
    remoteEventId: string,
    event: UpdateEventInput,
    _etag?: string,
  ): Promise<CalendarEventData> {
    const client = await this.getClient();

    // Always read the CURRENT object first. This gives us the freshest etag
    // (a stale one from an earlier write triggers a 412) and the original
    // iCalendar body we patch instead of regenerating.
    const existing = await this.fetchObject(calendarRemoteId, remoteEventId);
    if (!existing?.data) throw new Error("Event not found on server");

    const parsed = parseVEvent(existing.data, remoteEventId);
    if (!parsed) throw new Error("Event not found on server");
    const merged: CreateEventInput = {
      summary: event.summary ?? parsed.summary ?? "",
      description: event.description ?? parsed.description ?? undefined,
      location: event.location ?? parsed.location ?? undefined,
      startTime: event.startTime ?? new Date(parsed.startTime * 1000).toISOString(),
      endTime: event.endTime ?? new Date(parsed.endTime * 1000).toISOString(),
      isAllDay: event.isAllDay ?? parsed.isAllDay,
      recurrence: event.recurrence !== undefined ? event.recurrence : (parsed.rrule ?? undefined),
      reminderMinutes:
        event.reminderMinutes !== undefined ? event.reminderMinutes : (parsed.reminderMinutes ?? undefined),
    };

    const icalData = patchVEvent(existing.data, merged, parsed.uid ?? undefined);

    // Use the etag from this GET, never the caller's possibly-stale one.
    const etag = existing.etag ?? undefined;
    const headers: Record<string, string> = {};
    if (etag) headers["If-Match"] = etag;

    const response = await client.updateCalendarObject({
      calendarObject: {
        url: remoteEventId,
        data: icalData,
        etag,
      } as DAVObject,
      headers,
    });
    await assertWriteOk(response, "update event");

    // Re-read so the local copy stores the server's canonical event (its new
    // etag, normalised all-day DTEND, any server-side fixups) — otherwise the
    // next sync would fight the optimistic write.
    const after = await this.fetchObject(calendarRemoteId, remoteEventId);
    const result = after?.data ? parseVEvent(after.data, remoteEventId) : parseVEvent(icalData, remoteEventId);
    if (!result) throw new Error("Updated VEVENT failed to parse");
    if (after?.etag) result.etag = after.etag;
    return result;
  }

  async deleteEvent(_calendarRemoteId: string, remoteEventId: string, _etag?: string): Promise<void> {
    const client = await this.getClient();

    // Unconditional DELETE by URL. Conditional deletes (If-Match) are rejected
    // by some CalDAV servers (e.g. NetEase) with 412, which would make the event
    // impossible to delete from here; the object URL already identifies the one
    // event, so the condition buys little.
    const response = await client.deleteCalendarObject({
      calendarObject: {
        url: remoteEventId,
      } as DAVObject,
    });
    // 404/410 mean the object is already gone — a successful delete for us.
    if (response && (response.status === 404 || response.status === 410)) return;
    await assertWriteOk(response, "delete event");
  }

  /** GET a single calendar object by its absolute URL. Returns null if absent. */
  private async fetchObject(
    calendarRemoteId: string,
    remoteEventId: string,
  ): Promise<{ data: string; etag: string | null } | null> {
    const client = await this.getClient();
    const objects = await client.fetchCalendarObjects({
      calendar: { url: calendarRemoteId } as DAVCalendar,
      objectUrls: [remoteEventId],
    });
    const obj = objects[0];
    if (!obj?.data) return null;
    return { data: obj.data, etag: obj.etag ?? null };
  }

  /**
   * Delete the calendar collection itself (DELETE on its URL). tsdav has no
   * helper for this, but its raw `deleteObject` sends the request through the
   * same authenticated client.
   */
  async deleteCalendar(calendarRemoteId: string): Promise<void> {
    const client = await this.getClient();
    const response = await client.deleteObject({ url: calendarRemoteId });
    if (!response.ok) {
      throw new Error(`Failed to delete calendar ${calendarRemoteId}: ${response.status}`);
    }
  }

  async syncEvents(calendarRemoteId: string, _syncToken?: string): Promise<CalendarSyncResult> {
    const client = await this.getClient();
    const created: CalendarEventData[] = [];

    // Full fetch — tsdav's syncCalendars doesn't reliably expose per-object deltas,
    // so we do a time-range fetch and let the DB upsert logic handle deduplication.
    const now = new Date();
    const timeMin = new Date(now);
    timeMin.setDate(timeMin.getDate() - 90);
    const timeMax = new Date(now);
    timeMax.setFullYear(timeMax.getFullYear() + 1);

    const objects = await client.fetchCalendarObjects({
      calendar: { url: calendarRemoteId } as DAVCalendar,
      timeRange: {
        start: timeMin.toISOString(),
        end: timeMax.toISOString(),
      },
    });

    for (const obj of objects) {
      if (obj.data) {
        const event = parseVEvent(obj.data, obj.url);
        if (!event) continue;
        event.etag = obj.etag ?? null;
        created.push(event);
      }
    }

    // A full fetch has no deletion feed: an event deleted on the server (this
    // client, the phone, the web UI) would otherwise linger locally forever,
    // and a fetch that raced a delete could permanently resurrect it. Diff the
    // fetch against what we hold inside the SAME window we just queried, and
    // report the missing ones. Non-fatal: never let reconciliation block sync.
    const deletedRemoteIds: string[] = [];
    try {
      const calendars = await getCalendarsForAccount(this.accountId);
      const calendar = calendars.find((c) => c.remote_id === calendarRemoteId);
      if (calendar) {
        const fetchedIds = new Set(created.map((e) => e.remoteEventId));
        const localEvents = await getCalendarEventsInRange(
          this.accountId,
          Math.floor(timeMin.getTime() / 1000),
          Math.floor(timeMax.getTime() / 1000),
        );
        for (const local of localEvents) {
          if (local.calendar_id !== calendar.id) continue;
          const remoteId = local.remote_event_id;
          // Skip rows still carrying an optimistic temp id, and rows the fetch
          // returned (present = alive).
          if (!remoteId || remoteId.startsWith("local-") || fetchedIds.has(remoteId)) continue;
          deletedRemoteIds.push(remoteId);
        }
      }
    } catch (err) {
      console.warn("[caldav] event deletion reconciliation skipped:", err);
    }

    return { created, updated: [], deletedRemoteIds, newSyncToken: null, newCtag: null };
  }

  async testConnection(): Promise<{ success: boolean; message: string }> {
    try {
      const client = await this.getClient();
      const calendars = await client.fetchCalendars();
      return {
        success: true,
        message: `Connected — found ${calendars.length} calendar${calendars.length !== 1 ? "s" : ""}`,
      };
    } catch (err) {
      // Reset client on failure so next attempt can retry
      this.client = null;
      return { success: false, message: err instanceof Error ? err.message : "Connection failed" };
    }
  }
}

/**
 * tsdav's write helpers return the raw `fetch` Response and never throw on an
 * HTTP error — a 4xx/5xx (412 stale etag, 403 read-only, 400 bad body) would
 * otherwise be silently treated as success, leaving the optimistic local change
 * to be reverted by the next sync with no hint of why. Surface it instead.
 */
async function assertWriteOk(response: Response | undefined, action: string): Promise<void> {
  if (response && response.ok !== false) return;
  let detail = "";
  try {
    if (response && typeof response.text === "function") {
      detail = await response.text();
    }
  } catch {
    // body already consumed / not readable — ignore
  }
  const status = response ? `${response.status ?? ""} ${response.statusText ?? ""}`.trim() : "no response";
  throw new Error(`CalDAV ${action} failed (${status})${detail ? `: ${detail.slice(0, 300)}` : ""}`);
}

function extractCalendarColor(cal: DAVCalendar): string | null {
  // tsdav may expose calendar-color in props
  const props = cal as unknown as Record<string, unknown>;
  if (typeof props.calendarColor === "string") return props.calendarColor;
  return null;
}
