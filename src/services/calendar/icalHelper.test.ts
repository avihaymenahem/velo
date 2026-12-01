import { generateVEvent, parseVEvent, patchVEvent } from "./icalHelper";
import type { CreateEventInput } from "./types";

beforeEach(() => {
  crypto.randomUUID = vi.fn(() => "test-uuid-1234") as () => `${string}-${string}-${string}-${string}-${string}`;
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2025-06-15T10:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("generateVEvent", () => {
  it("generates a basic event with summary and times", () => {
    const event: CreateEventInput = {
      summary: "Team Meeting",
      startTime: "2025-06-20T14:00:00Z",
      endTime: "2025-06-20T15:00:00Z",
    };

    const result = generateVEvent(event);

    expect(result).toContain("BEGIN:VCALENDAR");
    expect(result).toContain("VERSION:2.0");
    expect(result).toContain("PRODID:-//Velo Mail//CalDAV Client//EN");
    expect(result).toContain("BEGIN:VEVENT");
    expect(result).toContain("UID:test-uuid-1234");
    expect(result).toContain("SUMMARY:Team Meeting");
    expect(result).toContain("DTSTART:20250620T140000Z");
    expect(result).toContain("DTEND:20250620T150000Z");
    expect(result).toContain("END:VEVENT");
    expect(result).toContain("END:VCALENDAR");
  });

  it("uses provided UID when given", () => {
    const event: CreateEventInput = {
      summary: "Test",
      startTime: "2025-06-20T14:00:00Z",
      endTime: "2025-06-20T15:00:00Z",
    };

    const result = generateVEvent(event, "custom-uid-5678");

    expect(result).toContain("UID:custom-uid-5678");
    expect(result).not.toContain("test-uuid-1234");
  });

  it("generates an all-day event with VALUE=DATE format", () => {
    const event: CreateEventInput = {
      summary: "Holiday",
      startTime: "2025-12-25T00:00:00Z",
      endTime: "2025-12-26T00:00:00Z",
      isAllDay: true,
    };

    const result = generateVEvent(event);

    expect(result).toContain("DTSTART;VALUE=DATE:20251225");
    expect(result).toContain("DTEND;VALUE=DATE:20251226");
    expect(result).not.toContain("DTSTART:2025");
  });

  it("treats date-only strings as local dates so the days do not shift", () => {
    const event: CreateEventInput = {
      summary: "Trip",
      startTime: "2026-12-01",
      endTime: "2026-12-03",
      isAllDay: true,
    };

    const result = generateVEvent(event);

    expect(result).toContain("DTSTART;VALUE=DATE:20261201");
    expect(result).toContain("DTEND;VALUE=DATE:20261203");
  });

  it("includes description when provided", () => {
    const event: CreateEventInput = {
      summary: "Review",
      description: "Quarterly review meeting",
      startTime: "2025-06-20T14:00:00Z",
      endTime: "2025-06-20T15:00:00Z",
    };

    const result = generateVEvent(event);

    expect(result).toContain("DESCRIPTION:Quarterly review meeting");
  });

  it("includes location when provided", () => {
    const event: CreateEventInput = {
      summary: "Lunch",
      location: "Conference Room B",
      startTime: "2025-06-20T12:00:00Z",
      endTime: "2025-06-20T13:00:00Z",
    };

    const result = generateVEvent(event);

    expect(result).toContain("LOCATION:Conference Room B");
  });

  it("includes attendees with RSVP", () => {
    const event: CreateEventInput = {
      summary: "Standup",
      startTime: "2025-06-20T09:00:00Z",
      endTime: "2025-06-20T09:15:00Z",
      attendees: [
        { email: "alice@example.com" },
        { email: "bob@example.com" },
      ],
    };

    const result = generateVEvent(event);

    expect(result).toContain("ATTENDEE;RSVP=TRUE:mailto:alice@example.com");
    expect(result).toContain("ATTENDEE;RSVP=TRUE:mailto:bob@example.com");
  });

  it("escapes special characters in text fields", () => {
    const event: CreateEventInput = {
      summary: "Meeting; with, special\\chars",
      description: "Line1\nLine2",
      location: "Room A; Floor 2, Building 1",
      startTime: "2025-06-20T14:00:00Z",
      endTime: "2025-06-20T15:00:00Z",
    };

    const result = generateVEvent(event);

    expect(result).toContain("SUMMARY:Meeting\\; with\\, special\\\\chars");
    expect(result).toContain("DESCRIPTION:Line1\\nLine2");
    expect(result).toContain("LOCATION:Room A\\; Floor 2\\, Building 1");
  });

  it("uses CRLF line endings", () => {
    const event: CreateEventInput = {
      summary: "Test",
      startTime: "2025-06-20T14:00:00Z",
      endTime: "2025-06-20T15:00:00Z",
    };

    const result = generateVEvent(event);

    expect(result).toContain("\r\n");
    const lines = result.split("\r\n");
    expect(lines[0]).toBe("BEGIN:VCALENDAR");
  });

  it("omits description and location when not provided", () => {
    const event: CreateEventInput = {
      summary: "Simple",
      startTime: "2025-06-20T14:00:00Z",
      endTime: "2025-06-20T15:00:00Z",
    };

    const result = generateVEvent(event);

    expect(result).not.toContain("DESCRIPTION:");
    expect(result).not.toContain("LOCATION:");
    expect(result).not.toContain("ATTENDEE");
  });

  it("includes DTSTAMP with current UTC time", () => {
    const event: CreateEventInput = {
      summary: "Test",
      startTime: "2025-06-20T14:00:00Z",
      endTime: "2025-06-20T15:00:00Z",
    };

    const result = generateVEvent(event);

    expect(result).toContain("DTSTAMP:20250615T100000Z");
  });
});

describe("parseVEvent", () => {
  it("parses a basic VEVENT", () => {
    const ical = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:abc-123",
      "SUMMARY:Team Sync",
      "DTSTART:20250620T140000Z",
      "DTEND:20250620T150000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const result = parseVEvent(ical);

    expect(result.uid).toBe("abc-123");
    expect(result.summary).toBe("Team Sync");
    expect(result.isAllDay).toBe(false);
    expect(result.startTime).toBe(Math.floor(new Date("2025-06-20T14:00:00Z").getTime() / 1000));
    expect(result.endTime).toBe(Math.floor(new Date("2025-06-20T15:00:00Z").getTime() / 1000));
    expect(result.remoteEventId).toBe("abc-123");
    expect(result.status).toBe("confirmed");
    expect(result.etag).toBeNull();
    expect(result.htmlLink).toBeNull();
  });

  it("parses an all-day event with VALUE=DATE", () => {
    const ical = [
      "BEGIN:VEVENT",
      "UID:allday-1",
      "SUMMARY:Conference",
      "DTSTART;VALUE=DATE:20250701",
      "DTEND;VALUE=DATE:20250703",
      "END:VEVENT",
    ].join("\r\n");

    const result = parseVEvent(ical);

    expect(result.isAllDay).toBe(true);
    expect(result.summary).toBe("Conference");
    const expectedStart = Math.floor(new Date(2025, 6, 1).getTime() / 1000);
    const expectedEnd = Math.floor(new Date(2025, 6, 3).getTime() / 1000);
    expect(result.startTime).toBe(expectedStart);
    expect(result.endTime).toBe(expectedEnd);
  });

  it("repairs an illegal all-day DTEND that is not after DTSTART", () => {
    const ical = [
      "BEGIN:VEVENT",
      "UID:allday-same-day",
      "SUMMARY:One day job",
      "DTSTART;VALUE=DATE:20261130",
      "DTEND;VALUE=DATE:20261130",
      "END:VEVENT",
    ].join("\r\n");

    const result = parseVEvent(ical);

    expect(result.isAllDay).toBe(true);
    expect(result.startTime).toBe(Math.floor(new Date(2026, 10, 30).getTime() / 1000));
    expect(result.endTime).toBe(result.startTime + 86400);
  });

  it("parses description and location", () => {
    const ical = [
      "BEGIN:VEVENT",
      "UID:detail-1",
      "SUMMARY:Workshop",
      "DESCRIPTION:Learn new things",
      "LOCATION:Main Hall",
      "DTSTART:20250620T090000Z",
      "DTEND:20250620T170000Z",
      "END:VEVENT",
    ].join("\r\n");

    const result = parseVEvent(ical);

    expect(result.description).toBe("Learn new things");
    expect(result.location).toBe("Main Hall");
  });

  it("parses attendees with CN and PARTSTAT", () => {
    const ical = [
      "BEGIN:VEVENT",
      "UID:attend-1",
      "SUMMARY:Planning",
      'ATTENDEE;CN="Alice Smith";PARTSTAT=ACCEPTED:mailto:alice@example.com',
      "ATTENDEE;CN=Bob;PARTSTAT=TENTATIVE:mailto:bob@example.com",
      "DTSTART:20250620T100000Z",
      "DTEND:20250620T110000Z",
      "END:VEVENT",
    ].join("\r\n");

    const result = parseVEvent(ical);

    expect(result.attendeesJson).not.toBeNull();
    const attendees = JSON.parse(result.attendeesJson!);
    expect(attendees).toHaveLength(2);
    expect(attendees[0]).toEqual({
      email: "alice@example.com",
      displayName: "Alice Smith",
      responseStatus: "accepted",
    });
    expect(attendees[1]).toEqual({
      email: "bob@example.com",
      displayName: "Bob",
      responseStatus: "tentative",
    });
  });

  it("parses organizer email", () => {
    const ical = [
      "BEGIN:VEVENT",
      "UID:org-1",
      "SUMMARY:Review",
      "ORGANIZER;CN=Manager:mailto:manager@example.com",
      "DTSTART:20250620T100000Z",
      "DTEND:20250620T110000Z",
      "END:VEVENT",
    ].join("\r\n");

    const result = parseVEvent(ical);

    expect(result.organizerEmail).toBe("manager@example.com");
  });

  it("parses STATUS field", () => {
    const ical = [
      "BEGIN:VEVENT",
      "UID:status-1",
      "SUMMARY:Cancelled Event",
      "STATUS:CANCELLED",
      "DTSTART:20250620T100000Z",
      "DTEND:20250620T110000Z",
      "END:VEVENT",
    ].join("\r\n");

    const result = parseVEvent(ical);

    expect(result.status).toBe("cancelled");
  });

  it("handles missing fields gracefully", () => {
    const ical = [
      "BEGIN:VEVENT",
      "UID:minimal-1",
      "END:VEVENT",
    ].join("\r\n");

    const result = parseVEvent(ical);

    expect(result.uid).toBe("minimal-1");
    expect(result.summary).toBeNull();
    expect(result.description).toBeNull();
    expect(result.location).toBeNull();
    expect(result.organizerEmail).toBeNull();
    expect(result.attendeesJson).toBeNull();
    expect(result.startTime).toBe(0);
    // endTime defaults to startTime + 3600 when missing
    expect(result.endTime).toBe(3600);
  });

  it("uses href as remoteEventId when provided", () => {
    const ical = [
      "BEGIN:VEVENT",
      "UID:uid-1",
      "DTSTART:20250620T100000Z",
      "DTEND:20250620T110000Z",
      "END:VEVENT",
    ].join("\r\n");

    const result = parseVEvent(ical, "/calendars/cal1/events/event-abc.ics");

    expect(result.remoteEventId).toBe("/calendars/cal1/events/event-abc.ics");
  });

  it("falls back to randomUUID when no UID and no href", () => {
    const ical = [
      "BEGIN:VEVENT",
      "SUMMARY:No UID",
      "DTSTART:20250620T100000Z",
      "DTEND:20250620T110000Z",
      "END:VEVENT",
    ].join("\r\n");

    const result = parseVEvent(ical);

    expect(result.remoteEventId).toBe("test-uuid-1234");
    expect(result.uid).toBeNull();
  });

  it("unescapes special characters in text fields", () => {
    const ical = [
      "BEGIN:VEVENT",
      "UID:esc-1",
      "SUMMARY:Meeting\\; with\\, special\\\\chars",
      "DESCRIPTION:Line1\\nLine2",
      "LOCATION:Room A\\; Floor 2",
      "DTSTART:20250620T100000Z",
      "DTEND:20250620T110000Z",
      "END:VEVENT",
    ].join("\r\n");

    const result = parseVEvent(ical);

    expect(result.summary).toBe("Meeting; with, special\\chars");
    expect(result.description).toBe("Line1\nLine2");
    expect(result.location).toBe("Room A; Floor 2");
  });

  it("unfolds continuation lines (RFC 5545)", () => {
    const ical = [
      "BEGIN:VEVENT",
      "UID:fold-1",
      "SUMMARY:This is a very long summ",
      " ary that was folded",
      "DTSTART:20250620T100000Z",
      "DTEND:20250620T110000Z",
      "END:VEVENT",
    ].join("\r\n");

    const result = parseVEvent(ical);

    expect(result.summary).toBe("This is a very long summary that was folded");
  });

  it("unfolds continuation lines with tab", () => {
    const ical = [
      "BEGIN:VEVENT",
      "UID:fold-tab-1",
      "SUMMARY:Folded with",
      "\ttab character",
      "DTSTART:20250620T100000Z",
      "DTEND:20250620T110000Z",
      "END:VEVENT",
    ].join("\r\n");

    const result = parseVEvent(ical);

    expect(result.summary).toBe("Folded withtab character");
  });

  it("handles values containing colons", () => {
    const ical = [
      "BEGIN:VEVENT",
      "UID:colon-1",
      "SUMMARY:Meeting at 10:30:00",
      "DTSTART:20250620T100000Z",
      "DTEND:20250620T110000Z",
      "END:VEVENT",
    ].join("\r\n");

    const result = parseVEvent(ical);

    expect(result.summary).toBe("Meeting at 10:30:00");
  });

  it("parses non-UTC datetime (no Z suffix)", () => {
    const ical = [
      "BEGIN:VEVENT",
      "UID:local-1",
      "DTSTART:20250620T140000",
      "DTEND:20250620T150000",
      "END:VEVENT",
    ].join("\r\n");

    const result = parseVEvent(ical);

    // Local time -- new Date(2025, 5, 20, 14, 0, 0)
    const expectedStart = Math.floor(new Date(2025, 5, 20, 14, 0, 0).getTime() / 1000);
    const expectedEnd = Math.floor(new Date(2025, 5, 20, 15, 0, 0).getTime() / 1000);
    expect(result.startTime).toBe(expectedStart);
    expect(result.endTime).toBe(expectedEnd);
  });

  it("stores original icalData on the result", () => {
    const ical = [
      "BEGIN:VEVENT",
      "UID:raw-1",
      "SUMMARY:Test",
      "DTSTART:20250620T100000Z",
      "DTEND:20250620T110000Z",
      "END:VEVENT",
    ].join("\r\n");

    const result = parseVEvent(ical);

    expect(result.icalData).toBe(ical);
  });

  it("handles attendees without CN or PARTSTAT", () => {
    const ical = [
      "BEGIN:VEVENT",
      "UID:att-simple",
      "ATTENDEE;RSVP=TRUE:mailto:plain@example.com",
      "DTSTART:20250620T100000Z",
      "DTEND:20250620T110000Z",
      "END:VEVENT",
    ].join("\r\n");

    const result = parseVEvent(ical);
    const attendees = JSON.parse(result.attendeesJson!);

    expect(attendees).toHaveLength(1);
    expect(attendees[0].email).toBe("plain@example.com");
    expect(attendees[0].displayName).toBeUndefined();
    expect(attendees[0].responseStatus).toBeUndefined();
  });
});

describe("round-trip: generateVEvent -> parseVEvent", () => {
  it("preserves basic event data through generate and parse", () => {
    const input: CreateEventInput = {
      summary: "Round Trip Test",
      description: "Testing full cycle",
      location: "Office",
      startTime: "2025-07-01T09:00:00Z",
      endTime: "2025-07-01T10:30:00Z",
    };

    const ical = generateVEvent(input, "roundtrip-uid");
    const parsed = parseVEvent(ical);

    expect(parsed.uid).toBe("roundtrip-uid");
    expect(parsed.summary).toBe("Round Trip Test");
    expect(parsed.description).toBe("Testing full cycle");
    expect(parsed.location).toBe("Office");
    expect(parsed.isAllDay).toBe(false);
    expect(parsed.startTime).toBe(Math.floor(new Date("2025-07-01T09:00:00Z").getTime() / 1000));
    expect(parsed.endTime).toBe(Math.floor(new Date("2025-07-01T10:30:00Z").getTime() / 1000));
  });

  it("preserves all-day event data through round-trip", () => {
    const input: CreateEventInput = {
      summary: "Vacation",
      startTime: "2025-08-01T00:00:00Z",
      endTime: "2025-08-08T00:00:00Z",
      isAllDay: true,
    };

    const ical = generateVEvent(input, "allday-rt");
    const parsed = parseVEvent(ical);

    expect(parsed.uid).toBe("allday-rt");
    expect(parsed.summary).toBe("Vacation");
    expect(parsed.isAllDay).toBe(true);
  });

  it("preserves attendee emails through round-trip", () => {
    const input: CreateEventInput = {
      summary: "Group Call",
      startTime: "2025-07-01T15:00:00Z",
      endTime: "2025-07-01T16:00:00Z",
      attendees: [
        { email: "dev@example.com" },
        { email: "pm@example.com" },
      ],
    };

    const ical = generateVEvent(input, "att-rt");
    const parsed = parseVEvent(ical);

    const attendees = JSON.parse(parsed.attendeesJson!);
    expect(attendees).toHaveLength(2);
    expect(attendees[0].email).toBe("dev@example.com");
    expect(attendees[1].email).toBe("pm@example.com");
  });

  it("preserves special characters through round-trip", () => {
    const input: CreateEventInput = {
      summary: "Review; Q2, Results\\Final",
      description: "Line one\nLine two\nLine three",
      location: "Building A; Room 3, Floor 2",
      startTime: "2025-07-01T09:00:00Z",
      endTime: "2025-07-01T10:00:00Z",
    };

    const ical = generateVEvent(input, "escape-rt");
    const parsed = parseVEvent(ical);

    expect(parsed.summary).toBe("Review; Q2, Results\\Final");
    expect(parsed.description).toBe("Line one\nLine two\nLine three");
    expect(parsed.location).toBe("Building A; Room 3, Floor 2");
  });
});

describe("generateVEvent recurrence and reminders", () => {
  it("emits an RRULE line when recurrence is set", () => {
    const event: CreateEventInput = {
      summary: "Weekly sync",
      startTime: "2025-06-20T14:00:00Z",
      endTime: "2025-06-20T15:00:00Z",
      recurrence: "FREQ=WEEKLY",
    };

    const result = generateVEvent(event);

    expect(result).toContain("RRULE:FREQ=WEEKLY");
  });

  it("omits RRULE when recurrence is empty", () => {
    const event: CreateEventInput = {
      summary: "One-off",
      startTime: "2025-06-20T14:00:00Z",
      endTime: "2025-06-20T15:00:00Z",
      recurrence: "",
    };

    expect(generateVEvent(event)).not.toContain("RRULE");
  });

  it("emits a VALARM block when reminderMinutes is positive", () => {
    const event: CreateEventInput = {
      summary: "With reminder",
      startTime: "2025-06-20T14:00:00Z",
      endTime: "2025-06-20T15:00:00Z",
      reminderMinutes: 15,
    };

    const result = generateVEvent(event);

    expect(result).toContain("BEGIN:VALARM");
    expect(result).toContain("ACTION:DISPLAY");
    expect(result).toContain("TRIGGER:-PT15M");
    expect(result).toContain("END:VALARM");
  });

  it("omits VALARM when reminderMinutes is 0 or missing", () => {
    const base: CreateEventInput = {
      summary: "No reminder",
      startTime: "2025-06-20T14:00:00Z",
      endTime: "2025-06-20T15:00:00Z",
    };

    expect(generateVEvent(base)).not.toContain("VALARM");
    expect(generateVEvent({ ...base, reminderMinutes: 0 })).not.toContain("VALARM");
  });
});

describe("parseVEvent RRULE and VALARM", () => {
  it("parses RRULE outside a VALARM", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:rrule-1",
      "DTSTART:20250620T140000Z",
      "DTEND:20250620T150000Z",
      "RRULE:FREQ=DAILY;INTERVAL=2",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const parsed = parseVEvent(ics);

    expect(parsed.rrule).toBe("FREQ=DAILY;INTERVAL=2");
  });

  it("extracts reminderMinutes from a VALARM TRIGGER", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:alarm-1",
      "DTSTART:20250620T140000Z",
      "DTEND:20250620T150000Z",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "DESCRIPTION:Reminder",
      "TRIGGER:-PT30M",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const parsed = parseVEvent(ics);

    expect(parsed.reminderMinutes).toBe(30);
  });

  it("handles composite TRIGGER durations like -P1DT2H30M", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:alarm-2",
      "DTSTART:20250620T140000Z",
      "DTEND:20250620T150000Z",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:-P1DT2H30M",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    // 1 day + 2 hours + 30 minutes = 1590 minutes
    expect(parseVEvent(ics).reminderMinutes).toBe(1590);
  });

  it("round-trips generateVEvent output including recurrence and reminder", () => {
    const event: CreateEventInput = {
      summary: "Round trip",
      startTime: "2025-06-20T14:00:00Z",
      endTime: "2025-06-20T15:00:00Z",
      recurrence: "FREQ=MONTHLY",
      reminderMinutes: 45,
    };

    const parsed = parseVEvent(generateVEvent(event));

    expect(parsed.rrule).toBe("FREQ=MONTHLY");
    expect(parsed.reminderMinutes).toBe(45);
    expect(parsed.summary).toBe("Round trip");
  });
});

describe("patchVEvent", () => {
  // A realistic server-side event carrying properties the app does not model.
  const ORIGINAL = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//NetEase//Calendar//CN",
    "BEGIN:VTIMEZONE",
    "TZID:Asia/Shanghai",
    "BEGIN:STANDARD",
    "TZOFFSETFROM:+0800",
    "TZOFFSETTO:+0800",
    "TZNAME:CST",
    "DTSTART:19700101T000000",
    "END:STANDARD",
    "END:VTIMEZONE",
    "BEGIN:VEVENT",
    "UID:patch-uid-1",
    "SUMMARY:Old Summary",
    "ORGANIZER;CN=Boss:mailto:boss@example.com",
    "TRANSP:OPAQUE",
    "SEQUENCE:0",
    "CREATED:20261130T135644Z",
    "LAST-MODIFIED:20261130T135644Z",
    "DTSTAMP:20261130T135644Z",
    "DTSTART;VALUE=DATE:20261130",
    "DTEND;VALUE=DATE:20261130",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "TRIGGER:-PT10M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  it("rewrites only the changed properties and preserves everything else", () => {
    const patched = patchVEvent(ORIGINAL, {
      summary: "New Summary",
      startTime: new Date(2026, 11, 1).toISOString(),
      endTime: new Date(2026, 11, 3).toISOString(),
      isAllDay: true,
    });

    // Changed fields:
    expect(patched).toContain("SUMMARY:New Summary");
    expect(patched).toContain("DTSTART;VALUE=DATE:20261201");
    expect(patched).toContain("DTEND;VALUE=DATE:20261203");
    expect(patched).not.toContain("SUMMARY:Old Summary");

    // Preserved server data:
    expect(patched).toContain("ORGANIZER;CN=Boss:mailto:boss@example.com");
    expect(patched).toContain("TZID:Asia/Shanghai");
    expect(patched).toContain("BEGIN:VTIMEZONE");
    expect(patched).toContain("TRANSP:OPAQUE");
    expect(patched).toContain("CREATED:20261130T135644Z");

    // Update bookkeeping: SEQUENCE bumped, stamps refreshed to now (fake clock).
    expect(patched).toContain("SEQUENCE:1");
    expect(patched).toContain("DTSTAMP:20250615T100000Z");
    expect(patched).toContain("LAST-MODIFIED:20250615T100000Z");
  });

  it("drops stale alarms and re-adds a single one only when a reminder is set", () => {
    // No reminder in merged -> old VALARM removed.
    const noAlarm = patchVEvent(ORIGINAL, {
      summary: "No alarm",
      startTime: new Date(2026, 10, 30).toISOString(),
      endTime: new Date(2026, 11, 1).toISOString(),
      isAllDay: true,
    });
    expect(noAlarm).not.toContain("BEGIN:VALARM");

    // Reminder in merged -> exactly one fresh VALARM.
    const withAlarm = patchVEvent(ORIGINAL, {
      summary: "With alarm",
      startTime: new Date(2026, 10, 30).toISOString(),
      endTime: new Date(2026, 11, 1).toISOString(),
      isAllDay: true,
      reminderMinutes: 30,
    });
    expect(withAlarm.match(/BEGIN:VALARM/g)).toHaveLength(1);
    expect(withAlarm).toContain("TRIGGER:-PT30M");
  });

  it("appends a modelled property that the original lacked", () => {
    const patched = patchVEvent(ORIGINAL, {
      summary: "Add description",
      description: "Now with details",
      startTime: new Date(2026, 10, 30).toISOString(),
      endTime: new Date(2026, 11, 1).toISOString(),
      isAllDay: true,
    });

    expect(patched).toContain("DESCRIPTION:Now with details");
    // Still a single well-formed event envelope.
    expect(patched.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(patched.match(/END:VEVENT/g)).toHaveLength(1);
  });

  it("removes a property when the merged value is cleared", () => {
    const withLoc = patchVEvent(ORIGINAL, {
      summary: "Has location",
      location: "Room 1",
      startTime: new Date(2026, 10, 30).toISOString(),
      endTime: new Date(2026, 11, 1).toISOString(),
      isAllDay: true,
    });
    expect(withLoc).toContain("LOCATION:Room 1");

    const cleared = patchVEvent(withLoc, {
      summary: "Has location",
      location: undefined,
      startTime: new Date(2026, 10, 30).toISOString(),
      endTime: new Date(2026, 11, 1).toISOString(),
      isAllDay: true,
    });
    expect(cleared).not.toContain("LOCATION:");
  });
});

