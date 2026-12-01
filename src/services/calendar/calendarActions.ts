import type { CalendarEventData, CreateEventInput, UpdateEventInput } from "./types";
import { getCalendarProvider } from "./providerFactory";
import { getCalendarById } from "@/services/db/calendars";
import {
  deleteCalendarEvent,
  deleteCalendarEventByAccountAndGoogleId,
  upsertCalendarEvent,
  type DbCalendarEvent,
} from "@/services/db/calendarEvents";
import { showToast } from "@/stores/toastStore";

/**
 * Local-only change notification — CalendarPage reloads events from the DB
 * without any network round-trip (unlike velo-calendar-sync-done).
 */
export function notifyEventsChanged(): void {
  window.dispatchEvent(new CustomEvent("velo-calendar-events-changed"));
}

export interface CreateEventOptions {
  accountId: string;
  /** Local DB id of the target calendar. */
  calendarId: string;
  input: CreateEventInput;
}

interface CalendarRef {
  accountId: string;
  calendarId: string | null;
  remoteId: string;
}

async function resolveCalendarRef(event: DbCalendarEvent): Promise<CalendarRef> {
  if (event.calendar_id) {
    const cal = await getCalendarById(event.calendar_id);
    if (cal) {
      return { accountId: event.account_id, calendarId: cal.id, remoteId: cal.remote_id };
    }
  }
  // Legacy fallback matching the old EventDetailModal behaviour.
  return { accountId: event.account_id, calendarId: event.calendar_id, remoteId: "primary" };
}

function eventDataToUpsert(
  accountId: string,
  calendarId: string | null,
  data: CalendarEventData,
  fallbackEtag?: string | null,
): Parameters<typeof upsertCalendarEvent>[0] {
  return {
    accountId,
    googleEventId: data.remoteEventId,
    summary: data.summary,
    description: data.description,
    location: data.location,
    startTime: data.startTime,
    endTime: data.endTime,
    isAllDay: data.isAllDay,
    status: data.status,
    organizerEmail: data.organizerEmail,
    attendeesJson: data.attendeesJson,
    htmlLink: data.htmlLink,
    calendarId,
    remoteEventId: data.remoteEventId,
    etag: data.etag ?? fallbackEtag ?? null,
    icalData: data.icalData,
    uid: data.uid,
    rrule: data.rrule,
    reminderMinutes: data.reminderMinutes,
  };
}

/**
 * Optimistic create: the event appears immediately (offline-friendly), then the
 * provider call reconciles the local row. On failure the row is rolled back.
 */
export async function createEventOptimistic(opts: CreateEventOptions): Promise<boolean> {
  const { accountId, calendarId, input } = opts;
  const tempId = `local-${crypto.randomUUID()}`;

  await upsertCalendarEvent({
    accountId,
    googleEventId: tempId,
    summary: input.summary,
    description: input.description ?? null,
    location: input.location ?? null,
    startTime: Math.floor(new Date(input.startTime).getTime() / 1000),
    endTime: Math.floor(new Date(input.endTime).getTime() / 1000),
    isAllDay: input.isAllDay ?? false,
    status: "confirmed",
    organizerEmail: null,
    attendeesJson: input.attendees?.length ? JSON.stringify(input.attendees) : null,
    htmlLink: null,
    calendarId,
    remoteEventId: tempId,
    etag: null,
    icalData: null,
    uid: null,
    rrule: input.recurrence ?? null,
    reminderMinutes: input.reminderMinutes ?? null,
  });
  notifyEventsChanged();

  try {
    const cal = await getCalendarById(calendarId);
    const provider = await getCalendarProvider(accountId);
    const data = await provider.createEvent(cal?.remote_id ?? "primary", input);

    // Replace the temp row with the provider's canonical event.
    await deleteCalendarEventByAccountAndGoogleId(accountId, tempId);
    await upsertCalendarEvent(eventDataToUpsert(accountId, calendarId, data));
    notifyEventsChanged();
    showToast("Event created", { tone: "success" });
    return true;
  } catch (err) {
    console.error("calendarActions.createEventOptimistic failed:", err);
    await deleteCalendarEventByAccountAndGoogleId(accountId, tempId);
    notifyEventsChanged();
    showToast("Failed to create event", { tone: "error" });
    return false;
  }
}

function mergedUpsert(event: DbCalendarEvent, input: UpdateEventInput): Parameters<typeof upsertCalendarEvent>[0] {
  const rrule = input.recurrence !== undefined ? (input.recurrence || null) : event.rrule;
  const reminderMinutes =
    input.reminderMinutes !== undefined
      ? input.reminderMinutes > 0
        ? input.reminderMinutes
        : null
      : event.reminder_minutes;

  return {
    accountId: event.account_id,
    googleEventId: event.google_event_id,
    summary: input.summary ?? event.summary,
    description: input.description !== undefined ? input.description : event.description,
    location: input.location !== undefined ? input.location : event.location,
    startTime: input.startTime !== undefined ? Math.floor(new Date(input.startTime).getTime() / 1000) : event.start_time,
    endTime: input.endTime !== undefined ? Math.floor(new Date(input.endTime).getTime() / 1000) : event.end_time,
    isAllDay: input.isAllDay ?? !!event.is_all_day,
    status: event.status,
    organizerEmail: event.organizer_email,
    attendeesJson: event.attendees_json,
    htmlLink: event.html_link,
    calendarId: event.calendar_id,
    remoteEventId: event.remote_event_id,
    etag: event.etag,
    icalData: event.ical_data,
    uid: event.uid,
    rrule,
    reminderMinutes,
  };
}

/**
 * Optimistic update: apply locally, push to the provider, then reconcile with
 * the provider's canonical response. On failure the previous values are restored.
 */
export async function updateEventOptimistic(event: DbCalendarEvent, input: UpdateEventInput): Promise<boolean> {
  const next = mergedUpsert(event, input);
  await upsertCalendarEvent(next);
  notifyEventsChanged();

  try {
    const ref = await resolveCalendarRef(event);
    const provider = await getCalendarProvider(ref.accountId);
    const remoteId = event.remote_event_id ?? event.google_event_id;
    const data = await provider.updateEvent(ref.remoteId, remoteId, input, event.etag ?? undefined);

    await upsertCalendarEvent(eventDataToUpsert(ref.accountId, ref.calendarId, data, event.etag ?? null));
    notifyEventsChanged();
    showToast("Event updated", { tone: "success" });
    return true;
  } catch (err) {
    console.error("calendarActions.updateEventOptimistic failed:", err);
    // Roll back to the pre-edit snapshot.
    await upsertCalendarEvent({
      accountId: event.account_id,
      googleEventId: event.google_event_id,
      summary: event.summary,
      description: event.description,
      location: event.location,
      startTime: event.start_time,
      endTime: event.end_time,
      isAllDay: !!event.is_all_day,
      status: event.status,
      organizerEmail: event.organizer_email,
      attendeesJson: event.attendees_json,
      htmlLink: event.html_link,
      calendarId: event.calendar_id,
      remoteEventId: event.remote_event_id,
      etag: event.etag,
      icalData: event.ical_data,
      uid: event.uid,
      rrule: event.rrule,
      reminderMinutes: event.reminder_minutes,
    });
    notifyEventsChanged();
    showToast("Failed to update event", { tone: "error" });
    return false;
  }
}

/**
 * Optimistic delete: remove locally, then delete remotely. If the remote call
 * fails the row is restored. A successful delete offers an Undo that re-creates
 * the event (with a new remote id).
 */
export async function deleteEventOptimistic(event: DbCalendarEvent): Promise<boolean> {
  await deleteCalendarEvent(event.id);
  notifyEventsChanged();

  try {
    const ref = await resolveCalendarRef(event);
    const provider = await getCalendarProvider(ref.accountId);
    const remoteId = event.remote_event_id ?? event.google_event_id;
    await provider.deleteEvent(ref.remoteId, remoteId, event.etag ?? undefined);
    showToast("Event deleted", {
      actionLabel: "Undo",
      onAction: () => {
        void restoreDeletedEvent(event);
      },
    });
    return true;
  } catch (err) {
    console.error("calendarActions.deleteEventOptimistic failed:", err);
    await upsertCalendarEvent({
      accountId: event.account_id,
      googleEventId: event.google_event_id,
      summary: event.summary,
      description: event.description,
      location: event.location,
      startTime: event.start_time,
      endTime: event.end_time,
      isAllDay: !!event.is_all_day,
      status: event.status,
      organizerEmail: event.organizer_email,
      attendeesJson: event.attendees_json,
      htmlLink: event.html_link,
      calendarId: event.calendar_id,
      remoteEventId: event.remote_event_id,
      etag: event.etag,
      icalData: event.ical_data,
      uid: event.uid,
      rrule: event.rrule,
      reminderMinutes: event.reminder_minutes,
    });
    notifyEventsChanged();
    showToast("Failed to delete event", { tone: "error" });
    return false;
  }
}

/** Undo for a successful delete: re-create the event on the server and locally. */
async function restoreDeletedEvent(event: DbCalendarEvent): Promise<void> {
  try {
    const ref = await resolveCalendarRef(event);
    const provider = await getCalendarProvider(ref.accountId);
    const data = await provider.createEvent(ref.remoteId, {
      summary: event.summary ?? "",
      description: event.description ?? undefined,
      location: event.location ?? undefined,
      startTime: new Date(event.start_time * 1000).toISOString(),
      endTime: new Date(event.end_time * 1000).toISOString(),
      isAllDay: !!event.is_all_day,
      attendees: event.attendees_json ? JSON.parse(event.attendees_json) : undefined,
      recurrence: event.rrule ?? undefined,
      reminderMinutes: event.reminder_minutes ?? undefined,
    });
    await upsertCalendarEvent(eventDataToUpsert(ref.accountId, ref.calendarId, data));
    notifyEventsChanged();
    showToast("Event restored", { tone: "success" });
  } catch (err) {
    console.error("calendarActions.restoreDeletedEvent failed:", err);
    showToast("Failed to restore event", { tone: "error" });
  }
}
