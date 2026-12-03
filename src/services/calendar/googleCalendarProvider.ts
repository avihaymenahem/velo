import type {
  CalendarProvider,
  CalendarProviderType,
  CalendarInfo,
  CalendarEventData,
  CalendarSyncResult,
  CreateEventInput,
  UpdateEventInput,
} from "./types";
import { getGmailClient } from "@/services/gmail/tokenManager";
import type { GmailClient } from "@/services/gmail/client";

const CALENDAR_API_BASE = "https://www.googleapis.com/calendar/v3";

interface GoogleCalendarListItem {
  id: string;
  summary: string;
  backgroundColor?: string;
  primary?: boolean;
  accessRole?: string;
}

interface GoogleCalendarListResponse {
  items?: GoogleCalendarListItem[];
}

interface GoogleCalendarEvent {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  start: { dateTime?: string; date?: string; timeZone?: string };
  end: { dateTime?: string; date?: string; timeZone?: string };
  status?: string;
  organizer?: { email: string; displayName?: string };
  attendees?: { email: string; displayName?: string; responseStatus?: string }[];
  htmlLink?: string;
  iCalUID?: string;
  etag?: string;
  recurrence?: string[];
  reminders?: {
    useDefault?: boolean;
    overrides?: { method: string; minutes: number }[];
  };
}

interface GoogleEventListResponse {
  items?: GoogleCalendarEvent[];
  nextPageToken?: string;
  nextSyncToken?: string;
}

export class GoogleCalendarProvider implements CalendarProvider {
  readonly type: CalendarProviderType = "google_api";

  constructor(readonly accountId: string) {}

  private async getClient(): Promise<GmailClient> {
    return getGmailClient(this.accountId);
  }

  async listCalendars(): Promise<CalendarInfo[]> {
    const client = await this.getClient();
    const response = await client.request<GoogleCalendarListResponse>(
      `${CALENDAR_API_BASE}/users/me/calendarList`,
    );
    return (response.items ?? []).map((cal) => ({
      remoteId: cal.id,
      displayName: cal.summary,
      color: cal.backgroundColor ?? null,
      isPrimary: !!cal.primary,
    }));
  }

  async fetchEvents(calendarRemoteId: string, timeMin: string, timeMax: string): Promise<CalendarEventData[]> {
    const client = await this.getClient();

    const encodedId = encodeURIComponent(calendarRemoteId);
    const items: GoogleCalendarEvent[] = [];
    let pageToken: string | undefined;

    do {
      const params = new URLSearchParams({
        timeMin,
        timeMax,
        singleEvents: "true",
        orderBy: "startTime",
        maxResults: "250",
      });
      if (pageToken) params.set("pageToken", pageToken);

      const url = `${CALENDAR_API_BASE}/calendars/${encodedId}/events?${params}`;
      const response = await client.request<GoogleEventListResponse>(url);
      items.push(...(response.items ?? []));
      pageToken = response.nextPageToken;
    } while (pageToken);

    return items.map(mapGoogleEvent);
  }

  async createEvent(calendarRemoteId: string, event: CreateEventInput): Promise<CalendarEventData> {
    const client = await this.getClient();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const encodedId = encodeURIComponent(calendarRemoteId);
    const url = `${CALENDAR_API_BASE}/calendars/${encodedId}/events`;

    const body: Record<string, unknown> = {
      summary: event.summary,
      description: event.description,
      location: event.location,
    };

    if (event.isAllDay) {
      body.start = { date: event.startTime.split("T")[0] };
      body.end = { date: event.endTime.split("T")[0] };
    } else {
      body.start = { dateTime: new Date(event.startTime).toISOString(), timeZone: tz };
      body.end = { dateTime: new Date(event.endTime).toISOString(), timeZone: tz };
    }

    if (event.attendees) {
      body.attendees = event.attendees;
    }

    if (event.recurrence) {
      body.recurrence = [`RRULE:${event.recurrence}`];
    }

    if (event.reminderMinutes !== undefined && event.reminderMinutes > 0) {
      body.reminders = {
        useDefault: false,
        overrides: [{ method: "popup", minutes: event.reminderMinutes }],
      };
    }

    const created = await client.request<GoogleCalendarEvent>(url, {
      method: "POST",
      body: JSON.stringify(body),
    });
    return mapGoogleEvent(created);
  }

  async updateEvent(calendarRemoteId: string, remoteEventId: string, event: UpdateEventInput): Promise<CalendarEventData> {
    const client = await this.getClient();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const encodedCalId = encodeURIComponent(calendarRemoteId);
    const encodedEventId = encodeURIComponent(remoteEventId);
    const url = `${CALENDAR_API_BASE}/calendars/${encodedCalId}/events/${encodedEventId}`;

    const body: Record<string, unknown> = {};
    if (event.summary !== undefined) body.summary = event.summary;
    if (event.description !== undefined) body.description = event.description;
    if (event.location !== undefined) body.location = event.location;

    if (event.startTime && event.endTime) {
      if (event.isAllDay) {
        body.start = { date: event.startTime.split("T")[0] };
        body.end = { date: event.endTime.split("T")[0] };
      } else {
        body.start = { dateTime: new Date(event.startTime).toISOString(), timeZone: tz };
        body.end = { dateTime: new Date(event.endTime).toISOString(), timeZone: tz };
      }
    }

    if (event.recurrence !== undefined) {
      // Empty string clears recurrence; otherwise send the RRULE body
      body.recurrence = event.recurrence ? [`RRULE:${event.recurrence}`] : [];
    }

    if (event.reminderMinutes !== undefined) {
      // 0 restores the calendar's default reminders; otherwise set a popup override
      body.reminders =
        event.reminderMinutes > 0
          ? { useDefault: false, overrides: [{ method: "popup", minutes: event.reminderMinutes }] }
          : { useDefault: true };
    }

    const updated = await client.request<GoogleCalendarEvent>(url, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
    return mapGoogleEvent(updated);
  }

  async deleteEvent(calendarRemoteId: string, remoteEventId: string): Promise<void> {
    const client = await this.getClient();
    const encodedCalId = encodeURIComponent(calendarRemoteId);
    const encodedEventId = encodeURIComponent(remoteEventId);
    const url = `${CALENDAR_API_BASE}/calendars/${encodedCalId}/events/${encodedEventId}`;
    await client.request(url, { method: "DELETE" });
  }

  /**
   * Delete the calendar itself. Google refuses to delete a calendar the user
   * does not own; for those, unsubscribing from the calendar list entry is the
   * equivalent of removing it, so fall back to that.
   */
  async deleteCalendar(calendarRemoteId: string): Promise<void> {
    const client = await this.getClient();
    const encodedId = encodeURIComponent(calendarRemoteId);
    try {
      await client.request(`${CALENDAR_API_BASE}/calendars/${encodedId}`, { method: "DELETE" });
    } catch (err) {
      console.warn("[googleCalendarProvider] calendar delete failed, trying to unsubscribe:", err);
      await client.request(`${CALENDAR_API_BASE}/users/me/calendarList/${encodedId}`, { method: "DELETE" });
    }
  }

  async syncEvents(calendarRemoteId: string, syncToken?: string): Promise<CalendarSyncResult> {
    const client = await this.getClient();
    const encodedId = encodeURIComponent(calendarRemoteId);
    const created: CalendarEventData[] = [];
    const updated: CalendarEventData[] = [];
    const deletedRemoteIds: string[] = [];

    let pageToken: string | undefined;
    let nextSyncToken: string | null = null;

    do {
      const params = new URLSearchParams({ maxResults: "250" });
      if (syncToken) {
        params.set("syncToken", syncToken);
      } else {
        // Initial sync: fetch last 90 days to 365 days forward
        const timeMin = new Date();
        timeMin.setDate(timeMin.getDate() - 90);
        params.set("timeMin", timeMin.toISOString());
        const timeMax = new Date();
        timeMax.setFullYear(timeMax.getFullYear() + 1);
        params.set("timeMax", timeMax.toISOString());
        params.set("singleEvents", "true");
      }
      if (pageToken) params.set("pageToken", pageToken);

      const url = `${CALENDAR_API_BASE}/calendars/${encodedId}/events?${params}`;

      let response: GoogleEventListResponse;
      try {
        response = await client.request<GoogleEventListResponse>(url);
      } catch (err) {
        const message = err instanceof Error ? err.message : "";
        if (message.includes("410") || message.includes("sync token")) {
          // Sync token expired — caller should do full sync
          return { created: [], updated: [], deletedRemoteIds: [], newSyncToken: null, newCtag: null };
        }
        throw err;
      }

      for (const item of response.items ?? []) {
        if (item.status === "cancelled") {
          deletedRemoteIds.push(item.id);
        } else {
          const eventData = mapGoogleEvent(item);
          // For sync, we put everything in "created" (upsert logic handles deduplication)
          created.push(eventData);
        }
      }

      pageToken = response.nextPageToken;
      if (response.nextSyncToken) {
        nextSyncToken = response.nextSyncToken;
      }
    } while (pageToken);

    return { created, updated, deletedRemoteIds, newSyncToken: nextSyncToken, newCtag: null };
  }

  async testConnection(): Promise<{ success: boolean; message: string }> {
    try {
      await this.listCalendars();
      return { success: true, message: "Connected to Google Calendar" };
    } catch (err) {
      return { success: false, message: err instanceof Error ? err.message : "Connection failed" };
    }
  }
}

function mapGoogleEvent(event: GoogleCalendarEvent): CalendarEventData {
  const isAllDay = !!event.start.date;
  const startTime = event.start.dateTime
    ? Math.floor(new Date(event.start.dateTime).getTime() / 1000)
    : Math.floor(new Date(event.start.date + "T00:00:00").getTime() / 1000);
  // Google's all-day `end.date` is exclusive — the same convention as this
  // app's `end_time` (local midnight after the last day). A zero-length range
  // is read as one day so it cannot vanish from the grid.
  const rawEndTime = event.end.dateTime
    ? Math.floor(new Date(event.end.dateTime).getTime() / 1000)
    : Math.floor(new Date(event.end.date + "T00:00:00").getTime() / 1000);
  const endTime = isAllDay && rawEndTime <= startTime ? startTime + 86400 : rawEndTime;

  return {
    remoteEventId: event.id,
    uid: event.iCalUID ?? null,
    etag: event.etag ?? null,
    summary: event.summary ?? null,
    description: event.description ?? null,
    location: event.location ?? null,
    startTime,
    endTime,
    isAllDay,
    status: event.status ?? "confirmed",
    organizerEmail: event.organizer?.email ?? null,
    attendeesJson: event.attendees ? JSON.stringify(event.attendees) : null,
    htmlLink: event.htmlLink ?? null,
    icalData: null,
    rrule: event.recurrence?.[0]?.replace(/^RRULE:/i, "") ?? null,
    reminderMinutes: event.reminders?.overrides?.[0]?.minutes ?? null,
  };
}
