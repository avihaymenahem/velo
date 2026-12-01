import { vi, describe, it, expect, beforeEach } from "vitest";
import {
  createEventOptimistic,
  updateEventOptimistic,
  deleteEventOptimistic,
  deleteCalendarAction,
  pruneMissingCalendars,
  toStoredAllDayInput,
  notifyEventsChanged,
} from "./calendarActions";
import { getCalendarProvider } from "./providerFactory";
import {
  getCalendarById,
  deleteCalendar as deleteCalendarRow,
  getCalendarsForAccount,
} from "@/services/db/calendars";
import {
  upsertCalendarEvent,
  deleteCalendarEvent,
  deleteCalendarEventByAccountAndGoogleId,
  deleteEventsForCalendar,
  type DbCalendarEvent,
} from "@/services/db/calendarEvents";
import { showToast } from "@/stores/toastStore";
import type { CalendarEventData } from "./types";

vi.mock("./providerFactory", () => ({
  getCalendarProvider: vi.fn(),
}));

vi.mock("@/services/db/calendars", () => ({
  getCalendarById: vi.fn(),
  deleteCalendar: vi.fn(),
  getCalendarsForAccount: vi.fn(),
}));

vi.mock("@/services/db/calendarEvents", () => ({
  upsertCalendarEvent: vi.fn(),
  deleteCalendarEvent: vi.fn(),
  deleteCalendarEventByAccountAndGoogleId: vi.fn(),
  deleteEventsForCalendar: vi.fn(),
}));

vi.mock("@/stores/toastStore", () => ({
  showToast: vi.fn(),
}));

const mockedGetProvider = vi.mocked(getCalendarProvider);
const mockedGetCalendarById = vi.mocked(getCalendarById);
const mockedUpsert = vi.mocked(upsertCalendarEvent);
const mockedDelete = vi.mocked(deleteCalendarEvent);
const mockedDeleteByGoogleId = vi.mocked(deleteCalendarEventByAccountAndGoogleId);
const mockedDeleteEvents = vi.mocked(deleteEventsForCalendar);
const mockedDeleteCalendarRow = vi.mocked(deleteCalendarRow);
const mockedGetCalendarsForAccount = vi.mocked(getCalendarsForAccount);
const mockedShowToast = vi.mocked(showToast);

const providerData: CalendarEventData = {
  remoteEventId: "remote-1",
  uid: "uid-1",
  etag: '"etag-1"',
  summary: "Team sync",
  description: null,
  location: null,
  startTime: 1799000000,
  endTime: 1799003600,
  isAllDay: false,
  status: "confirmed",
  organizerEmail: null,
  attendeesJson: null,
  htmlLink: "https://example.com/event",
  icalData: null,
  rrule: null,
  reminderMinutes: null,
};

function makeEvent(overrides: Partial<DbCalendarEvent> = {}): DbCalendarEvent {
  return {
    id: "evt-1",
    account_id: "acct-1",
    google_event_id: "remote-1",
    summary: "Team sync",
    description: null,
    location: null,
    start_time: 1799000000,
    end_time: 1799003600,
    is_all_day: 0,
    status: "confirmed",
    organizer_email: null,
    attendees_json: null,
    html_link: null,
    updated_at: 0,
    calendar_id: "cal-1",
    remote_event_id: "remote-1",
    etag: '"old-etag"',
    ical_data: null,
    uid: "uid-1",
    rrule: null,
    reminder_minutes: null,
    ...overrides,
  } as DbCalendarEvent;
}

beforeEach(() => {
  vi.spyOn(window, "dispatchEvent");
  vi.spyOn(crypto, "randomUUID").mockReturnValue("test-uuid" as ReturnType<typeof crypto.randomUUID>);
  mockedGetProvider.mockReset();
  mockedGetCalendarById.mockReset();
  mockedUpsert.mockReset();
  mockedDelete.mockReset();
  mockedDeleteByGoogleId.mockReset();
  mockedDeleteEvents.mockReset();
  mockedDeleteCalendarRow.mockReset();
  mockedGetCalendarsForAccount.mockReset();
  mockedShowToast.mockReset();
});

describe("toStoredAllDayInput", () => {
  it("turns the inclusive last day into an exclusive end", () => {
    const stored = toStoredAllDayInput({
      summary: "Trip",
      startTime: "2026-12-01",
      endTime: "2026-12-02",
      isAllDay: true,
    });

    expect(stored.startTime).toBe("2026-12-01T00:00");
    expect(stored.endTime).toBe("2026-12-03T00:00");
  });

  it("treats a single all-day day as a one-day event", () => {
    const stored = toStoredAllDayInput({
      summary: "Job",
      startTime: "2026-12-01",
      endTime: "2026-12-01",
      isAllDay: true,
    });

    expect(stored.endTime).toBe("2026-12-02T00:00");
  });

  it("leaves timed events untouched", () => {
    const input = { summary: "Sync", startTime: "2026-12-03T10:00:00", endTime: "2026-12-03T11:00:00" };
    expect(toStoredAllDayInput(input)).toBe(input);
  });
});

describe("deleteCalendarAction", () => {
  const calendar = {
    id: "cal-1",
    account_id: "acct-1",
    remote_id: "remote-cal",
    display_name: "Work",
  } as never;

  it("deletes the remote calendar, then its local row and events", async () => {
    const deleteCalendar = vi.fn().mockResolvedValue(undefined);
    mockedGetProvider.mockResolvedValue({ deleteCalendar } as never);

    const ok = await deleteCalendarAction(calendar);

    expect(ok).toBe(true);
    expect(deleteCalendar).toHaveBeenCalledWith("remote-cal");
    expect(mockedDeleteEvents).toHaveBeenCalledWith("cal-1");
    expect(mockedDeleteCalendarRow).toHaveBeenCalledWith("cal-1");
    expect(mockedShowToast).toHaveBeenCalledWith("Calendar deleted", { tone: "success" });
  });

  it("keeps the local calendar when the remote delete fails", async () => {
    mockedGetProvider.mockResolvedValue({
      deleteCalendar: vi.fn().mockRejectedValue(new Error("denied")),
    } as never);

    const ok = await deleteCalendarAction(calendar);

    expect(ok).toBe(false);
    expect(mockedDeleteCalendarRow).not.toHaveBeenCalled();
    expect(mockedShowToast).toHaveBeenCalledWith("Failed to delete calendar", { tone: "error" });
  });
});

describe("pruneMissingCalendars", () => {
  it("removes local calendars that no longer exist on the server", async () => {
    mockedGetCalendarsForAccount.mockResolvedValue([
      { id: "cal-1", remote_id: "remote-a" },
      { id: "cal-2", remote_id: "remote-gone" },
    ] as never);

    const removed = await pruneMissingCalendars("acct-1", ["remote-a"]);

    expect(removed).toEqual(["cal-2"]);
    expect(mockedDeleteEvents).toHaveBeenCalledWith("cal-2");
    expect(mockedDeleteCalendarRow).toHaveBeenCalledWith("cal-2");
    expect(mockedDeleteCalendarRow).not.toHaveBeenCalledWith("cal-1");
  });

  it("does nothing when every local calendar still exists", async () => {
    mockedGetCalendarsForAccount.mockResolvedValue([{ id: "cal-1", remote_id: "remote-a" }] as never);

    const removed = await pruneMissingCalendars("acct-1", ["remote-a"]);

    expect(removed).toEqual([]);
    expect(mockedDeleteCalendarRow).not.toHaveBeenCalled();
  });
});

describe("notifyEventsChanged", () => {
  it("dispatches velo-calendar-events-changed", () => {
    notifyEventsChanged();
    expect(window.dispatchEvent).toHaveBeenCalledWith(new CustomEvent("velo-calendar-events-changed"));
  });
});

describe("createEventOptimistic", () => {
  const input = {
    summary: "Team sync",
    startTime: "2026-12-03T10:00:00",
    endTime: "2026-12-03T11:00:00",
    recurrence: "FREQ=WEEKLY",
  };

  it("writes a temp row, then reconciles with the provider result", async () => {
    mockedGetCalendarById.mockResolvedValue({ id: "cal-1", remote_id: "remote-cal" } as never);
    mockedGetProvider.mockResolvedValue({
      createEvent: vi.fn().mockResolvedValue(providerData),
    } as never);

    const ok = await createEventOptimistic({ accountId: "acct-1", calendarId: "cal-1", input });

    expect(ok).toBe(true);
    // Temp row first
    expect(mockedUpsert).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ accountId: "acct-1", googleEventId: "local-test-uuid", calendarId: "cal-1", rrule: "FREQ=WEEKLY" }),
    );
    // Provider called with the calendar's remote id
    const provider = await mockedGetProvider.mock.results[0]!.value;
    expect(provider.createEvent).toHaveBeenCalledWith("remote-cal", input);
    // Temp row replaced by the canonical one
    expect(mockedDeleteByGoogleId).toHaveBeenCalledWith("acct-1", "local-test-uuid");
    expect(mockedUpsert).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ googleEventId: "remote-1", etag: '"etag-1"', calendarId: "cal-1" }),
    );
    expect(mockedShowToast).toHaveBeenCalledWith("Event created", { tone: "success" });
  });

  it("rolls the temp row back when the provider fails", async () => {
    mockedGetCalendarById.mockResolvedValue({ id: "cal-1", remote_id: "remote-cal" } as never);
    mockedGetProvider.mockResolvedValue({
      createEvent: vi.fn().mockRejectedValue(new Error("network")),
    } as never);

    const ok = await createEventOptimistic({ accountId: "acct-1", calendarId: "cal-1", input });

    expect(ok).toBe(false);
    expect(mockedDeleteByGoogleId).toHaveBeenCalledWith("acct-1", "local-test-uuid");
    expect(mockedShowToast).toHaveBeenCalledWith("Failed to create event", { tone: "error" });
  });
});

describe("updateEventOptimistic", () => {
  it("applies the edit locally, pushes it, then stores the canonical result", async () => {
    const event = makeEvent();
    mockedGetCalendarById.mockResolvedValue({ id: "cal-1", remote_id: "remote-cal" } as never);
    const updateEvent = vi.fn().mockResolvedValue({ ...providerData, summary: "Renamed" });
    mockedGetProvider.mockResolvedValue({ updateEvent } as never);

    const ok = await updateEventOptimistic(event, { summary: "Renamed" });

    expect(ok).toBe(true);
    // Local optimistic write carries the new summary
    expect(mockedUpsert).toHaveBeenNthCalledWith(1, expect.objectContaining({ summary: "Renamed" }));
    // Provider called with the remote id and etag
    expect(updateEvent).toHaveBeenCalledWith("remote-cal", "remote-1", { summary: "Renamed" }, '"old-etag"');
    // Canonical result stored
    expect(mockedUpsert).toHaveBeenNthCalledWith(2, expect.objectContaining({ summary: "Renamed", etag: '"etag-1"' }));
    expect(mockedShowToast).toHaveBeenCalledWith("Event updated", { tone: "success" });
  });

  it("rolls back to the pre-edit snapshot when the provider fails", async () => {
    const event = makeEvent({ summary: "Original", rrule: "FREQ=DAILY" });
    mockedGetCalendarById.mockResolvedValue({ id: "cal-1", remote_id: "remote-cal" } as never);
    mockedGetProvider.mockResolvedValue({
      updateEvent: vi.fn().mockRejectedValue(new Error("offline")),
    } as never);

    const ok = await updateEventOptimistic(event, { summary: "Changed" });

    expect(ok).toBe(false);
    expect(mockedUpsert).toHaveBeenLastCalledWith(
      expect.objectContaining({ summary: "Original", rrule: "FREQ=DAILY", googleEventId: "remote-1" }),
    );
    expect(mockedShowToast).toHaveBeenCalledWith("Failed to update event", { tone: "error" });
  });

  it("clears rrule when recurrence is set to empty string", async () => {
    const event = makeEvent({ rrule: "FREQ=DAILY" });
    mockedGetCalendarById.mockResolvedValue({ id: "cal-1", remote_id: "remote-cal" } as never);
    mockedGetProvider.mockResolvedValue({
      updateEvent: vi.fn().mockResolvedValue(providerData),
    } as never);

    await updateEventOptimistic(event, { recurrence: "" });

    expect(mockedUpsert).toHaveBeenNthCalledWith(1, expect.objectContaining({ rrule: null }));
  });
});

describe("deleteEventOptimistic", () => {
  it("deletes locally first, then remotely, offering undo", async () => {
    const event = makeEvent();
    mockedGetCalendarById.mockResolvedValue({ id: "cal-1", remote_id: "remote-cal" } as never);
    const deleteEvent = vi.fn().mockResolvedValue(undefined);
    mockedGetProvider.mockResolvedValue({ deleteEvent } as never);

    const ok = await deleteEventOptimistic(event);

    expect(ok).toBe(true);
    expect(mockedDelete).toHaveBeenCalledWith("evt-1");
    expect(deleteEvent).toHaveBeenCalledWith("remote-cal", "remote-1", '"old-etag"');
    expect(mockedShowToast).toHaveBeenCalledWith("Event deleted", expect.objectContaining({ actionLabel: "Undo" }));
  });

  it("restores the row when the remote delete fails", async () => {
    const event = makeEvent({ summary: "Keep me" });
    mockedGetCalendarById.mockResolvedValue({ id: "cal-1", remote_id: "remote-cal" } as never);
    mockedGetProvider.mockResolvedValue({
      deleteEvent: vi.fn().mockRejectedValue(new Error("offline")),
    } as never);

    const ok = await deleteEventOptimistic(event);

    expect(ok).toBe(false);
    expect(mockedUpsert).toHaveBeenCalledWith(expect.objectContaining({ summary: "Keep me", googleEventId: "remote-1" }));
    expect(mockedShowToast).toHaveBeenCalledWith("Failed to delete event", { tone: "error" });
  });
});

describe("createEventOptimistic with all-day input", () => {
  it("pushes the exclusive end (last day + 1) to the provider", async () => {
    mockedGetCalendarById.mockResolvedValue({ id: "cal-1", remote_id: "remote-cal" } as never);
    const createEvent = vi.fn().mockResolvedValue({ ...providerData, isAllDay: true });
    mockedGetProvider.mockResolvedValue({ createEvent } as never);

    await createEventOptimistic({
      accountId: "acct-1",
      calendarId: "cal-1",
      input: { summary: "验证job", startTime: "2026-12-01", endTime: "2026-12-02", isAllDay: true },
    });

    expect(createEvent).toHaveBeenCalledWith("remote-cal", {
      summary: "验证job",
      startTime: "2026-12-01T00:00",
      endTime: "2026-12-03T00:00",
      isAllDay: true,
    });
  });
});
