import type { CalendarEventData, CreateEventInput, UpdateEventInput } from "./types";

/**
 * Generate a VEVENT iCalendar string from event input.
 */
export function generateVEvent(event: CreateEventInput | UpdateEventInput, uid?: string): string {
  const eventUid = uid ?? crypto.randomUUID();
  const now = formatDateTimeUTC(new Date());

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Velo Mail//CalDAV Client//EN",
    "BEGIN:VEVENT",
    `UID:${eventUid}`,
    `DTSTAMP:${now}`,
  ];

  if (event.summary) {
    lines.push(`SUMMARY:${escapeICalText(event.summary)}`);
  }

  if (event.startTime && event.endTime) {
    if (event.isAllDay) {
      // All-day DTEND is EXCLUSIVE (RFC 5545 §3.8.2.2): midnight after the
      // last day. Callers hand in that exclusive end — see toStoredAllDayInput
      // in calendarActions.ts for the UI-side conversion.
      lines.push(`DTSTART;VALUE=DATE:${formatDateOnly(parseLocalDate(event.startTime))}`);
      lines.push(`DTEND;VALUE=DATE:${formatDateOnly(parseLocalDate(event.endTime))}`);
    } else {
      lines.push(`DTSTART:${formatDateTimeUTC(new Date(event.startTime))}`);
      lines.push(`DTEND:${formatDateTimeUTC(new Date(event.endTime))}`);
    }
  }

  if (event.description) {
    lines.push(`DESCRIPTION:${escapeICalText(event.description)}`);
  }

  if (event.location) {
    lines.push(`LOCATION:${escapeICalText(event.location)}`);
  }

  if ("attendees" in event && event.attendees) {
    for (const attendee of event.attendees) {
      lines.push(`ATTENDEE;RSVP=TRUE:mailto:${attendee.email}`);
    }
  }

  if ("recurrence" in event && event.recurrence) {
    lines.push(`RRULE:${event.recurrence}`);
  }

  if ("reminderMinutes" in event && event.reminderMinutes && event.reminderMinutes > 0) {
    lines.push("BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Reminder", `TRIGGER:-PT${event.reminderMinutes}M`, "END:VALARM");
  }

  lines.push("END:VEVENT");
  lines.push("END:VCALENDAR");

  return lines.join("\r\n");
}

/**
 * Patch an EXISTING VEVENT in place instead of regenerating it from scratch.
 *
 * Rebuilding the whole event (what `generateVEvent` does) silently drops every
 * property the app does not model — ORGANIZER, ATTENDEE, VTIMEZONE, TRANSP,
 * SEQUENCE, CREATED, LAST-MODIFIED, X-* extensions, other alarms — and some
 * CalDAV servers (NetEase 163 among them) reject such a "lossy" PUT or strip
 * the missing data. Here we keep the original text verbatim and only rewrite
 * the properties the user actually changed, refreshing DTSTAMP / LAST-MODIFIED
 * and bumping SEQUENCE the way RFC 5545 expects for an update.
 *
 * `merged` is the already-resolved event (patch fields falling back to the
 * current values), so writing every modelled property from it is safe.
 */
export function patchVEvent(original: string, merged: CreateEventInput, _uid?: string): string {
  const eol = original.includes("\r\n") ? "\r\n" : "\n";
  const now = formatDateTimeUTC(new Date());
  const logical = unfoldLines(original);

  // Desired value for each modelled property. `null` = the event should no
  // longer carry that property (line removed).
  const desired: Record<string, string | null> = {
    SUMMARY: merged.summary ? `SUMMARY:${escapeICalText(merged.summary)}` : null,
    DESCRIPTION: merged.description ? `DESCRIPTION:${escapeICalText(merged.description)}` : null,
    LOCATION: merged.location ? `LOCATION:${escapeICalText(merged.location)}` : null,
    RRULE: merged.recurrence ? `RRULE:${merged.recurrence}` : null,
  };
  if (merged.startTime && merged.endTime) {
    if (merged.isAllDay) {
      desired.DTSTART = `DTSTART;VALUE=DATE:${formatDateOnly(parseLocalDate(merged.startTime))}`;
      desired.DTEND = `DTEND;VALUE=DATE:${formatDateOnly(parseLocalDate(merged.endTime))}`;
    } else {
      desired.DTSTART = `DTSTART:${formatDateTimeUTC(new Date(merged.startTime))}`;
      desired.DTEND = `DTEND:${formatDateTimeUTC(new Date(merged.endTime))}`;
    }
  }

  const reminderMinutes = merged.reminderMinutes && merged.reminderMinutes > 0 ? merged.reminderMinutes : 0;

  const out: string[] = [];
  let inEvent = false;
  let skipAlarm = false;
  const emitted = new Set<string>();
  let sawDtstamp = false;
  let sawLastModified = false;

  for (const line of logical) {
    const name = propNameOfLine(line);
    const value = propValueOfLine(line);

    if (name === "BEGIN" && value.toUpperCase() === "VALARM") {
      skipAlarm = true;
      continue;
    }
    if (name === "END" && value.toUpperCase() === "VALARM") {
      skipAlarm = false;
      continue;
    }
    if (skipAlarm) continue;

    if (name === "BEGIN" && value.toUpperCase() === "VEVENT") {
      inEvent = true;
      out.push(line);
      continue;
    }

    if (inEvent && name === "END" && value.toUpperCase() === "VEVENT") {
      // Append modelled properties the original did not carry (e.g. a newly
      // added RRULE or DESCRIPTION), then the refreshed stamps and the single
      // rebuilt reminder alarm, before closing the event.
      for (const key of Object.keys(desired)) {
        if (!emitted.has(key) && desired[key]) out.push(desired[key]!);
      }
      if (!sawDtstamp) out.push(`DTSTAMP:${now}`);
      if (!sawLastModified) out.push(`LAST-MODIFIED:${now}`);
      if (reminderMinutes > 0) {
        out.push(
          "BEGIN:VALARM",
          "ACTION:DISPLAY",
          "DESCRIPTION:Reminder",
          `TRIGGER:-PT${reminderMinutes}M`,
          "END:VALARM",
        );
      }
      out.push(line);
      inEvent = false;
      continue;
    }

    if (inEvent) {
      if (name in desired) {
        if (desired[name]) out.push(desired[name]!);
        emitted.add(name);
        continue;
      }
      if (name === "SEQUENCE") {
        const n = parseInt(value, 10);
        out.push(`SEQUENCE:${Number.isFinite(n) ? n + 1 : 1}`);
        continue;
      }
      if (name === "DTSTAMP") {
        out.push(`DTSTAMP:${now}`);
        sawDtstamp = true;
        continue;
      }
      if (name === "LAST-MODIFIED") {
        out.push(`LAST-MODIFIED:${now}`);
        sawLastModified = true;
        continue;
      }
    }

    out.push(line);
  }

  return out.join(eol);
}

/** Property name of a logical iCalendar line, e.g. "DTSTART" from "DTSTART;VALUE=DATE:20261201". */
function propNameOfLine(line: string): string {
  const idx = line.search(/[;:]/);
  return (idx === -1 ? line : line.slice(0, idx)).toUpperCase();
}

/** Value of a logical iCalendar line (everything after the first colon). */
function propValueOfLine(line: string): string {
  const idx = line.indexOf(":");
  return idx === -1 ? "" : line.slice(idx + 1);
}

/**
 * Parse a VEVENT from iCalendar data into CalendarEventData.
 * Returns null when the data contains no VEVENT at all.
 */
export function parseVEvent(icalData: string, href?: string): CalendarEventData | null {
  const lines = unfoldLines(icalData);

  let uid: string | null = null;
  let summary: string | null = null;
  let description: string | null = null;
  let location: string | null = null;
  let dtstart: string | null = null;
  let dtend: string | null = null;
  let status = "confirmed";
  let organizerEmail: string | null = null;
  let isAllDay = false;
  let rrule: string | null = null;
  let reminderMinutes: number | null = null;
  let inValarm = false;
  const attendees: { email: string; displayName?: string; responseStatus?: string }[] = [];
  let sawVEvent = false;

  for (const line of lines) {
    const [nameWithParams, ...valueParts] = line.split(":");
    if (!nameWithParams) continue;
    const value = valueParts.join(":");
    const nameParts = nameWithParams.split(";");
    const propName = nameParts[0]!.toUpperCase();
    const params = nameParts.slice(1).join(";").toUpperCase();

    if (propName === "BEGIN" && value.toUpperCase() === "VALARM") {
      inValarm = true;
      continue;
    }
    if (propName === "END" && value.toUpperCase() === "VALARM") {
      inValarm = false;
      continue;
    }
    if (propName === "BEGIN" && value.toUpperCase() === "VEVENT") {
      sawVEvent = true;
      continue;
    }

    switch (propName) {
      case "UID":
        if (!inValarm) uid = value;
        break;
      case "SUMMARY":
        if (!inValarm) summary = unescapeICalText(value);
        break;
      case "DESCRIPTION":
        if (!inValarm) description = unescapeICalText(value);
        break;
      case "LOCATION":
        if (!inValarm) location = unescapeICalText(value);
        break;
      case "DTSTART":
        dtstart = value;
        if (params.includes("VALUE=DATE") && !params.includes("VALUE=DATE-TIME")) {
          isAllDay = true;
        }
        break;
      case "DTEND":
        dtend = value;
        break;
      case "STATUS":
        status = value.toLowerCase();
        break;
      case "ORGANIZER": {
        const mailto = value.match(/mailto:(.+)/i);
        if (mailto) organizerEmail = mailto[1]!;
        break;
      }
      case "ATTENDEE": {
        const attendeeMailto = value.match(/mailto:(.+)/i);
        if (attendeeMailto) {
          const cnMatch = nameWithParams.match(/CN=([^;]+)/i);
          const statusMatch = nameWithParams.match(/PARTSTAT=([^;]+)/i);
          attendees.push({
            email: attendeeMailto[1]!,
            displayName: cnMatch?.[1]?.replace(/^"(.*)"$/, "$1"),
            responseStatus: statusMatch?.[1]?.toLowerCase(),
          });
        }
        break;
      }
      case "RRULE":
        if (!inValarm) {
          rrule = value;
        }
        break;
      case "TRIGGER": {
        if (inValarm) {
          // e.g. -PT15M / -PT1H30M / -P1D / -P1DT2H30M
          const match = value.match(/^-?P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/);
          if (match) {
            const days = parseInt(match[1] ?? "0", 10);
            const hours = parseInt(match[2] ?? "0", 10);
            const minutes = parseInt(match[3] ?? "0", 10);
            const total = days * 24 * 60 + hours * 60 + minutes;
            if (total > 0) reminderMinutes = total;
          }
        }
        break;
      }
    }
  }

  const startTime = dtstart ? parseICalDateTime(dtstart, isAllDay) : 0;
  let endTime = dtend ? parseICalDateTime(dtend, isAllDay) : startTime + 3600;
  // RFC 5545 makes an all-day DTEND exclusive, so it can never sit on DTSTART's
  // own DATE. Older builds of this app wrote exactly that (DTEND == DTSTART);
  // read such a row as a one-day event rather than a zero-length one, which no
  // view can draw.
  if (isAllDay && endTime <= startTime) {
    endTime = startTime + 86400;
  }

  if (!sawVEvent) return null;

  return {
    remoteEventId: href ?? uid ?? crypto.randomUUID(),
    uid,
    etag: null,
    summary,
    description,
    location,
    startTime,
    endTime,
    isAllDay,
    status,
    organizerEmail,
    attendeesJson: attendees.length > 0 ? JSON.stringify(attendees) : null,
    htmlLink: null,
    icalData,
    rrule,
    reminderMinutes,
  };
}

/** Unfold continuation lines (RFC 5545 §3.1) */
function unfoldLines(icalData: string): string[] {
  const raw = icalData.replace(/\r\n[ \t]/g, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  return raw.split("\n").filter((l) => l.length > 0);
}

function formatDateTimeUTC(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function formatDateOnly(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

/**
 * Parse an event date as a LOCAL day. A bare `YYYY-MM-DD` would otherwise be
 * read as UTC midnight, which lands on the previous day for negative UTC
 * offsets and silently writes DTSTART/DTEND one day early.
 */
function parseLocalDate(value: string): Date {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) {
    return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
  }
  return new Date(value);
}

function escapeICalText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

function unescapeICalText(text: string): string {
  return text
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

function parseICalDateTime(value: string, isAllDay: boolean): number {
  if (isAllDay) {
    // Format: YYYYMMDD
    const y = parseInt(value.substring(0, 4), 10);
    const m = parseInt(value.substring(4, 6), 10) - 1;
    const d = parseInt(value.substring(6, 8), 10);
    return Math.floor(new Date(y, m, d).getTime() / 1000);
  }

  // Format: YYYYMMDDTHHMMSS or YYYYMMDDTHHMMSSZ
  const isUTC = value.endsWith("Z");
  const cleaned = value.replace("Z", "");
  const y = parseInt(cleaned.substring(0, 4), 10);
  const m = parseInt(cleaned.substring(4, 6), 10) - 1;
  const d = parseInt(cleaned.substring(6, 8), 10);
  const h = parseInt(cleaned.substring(9, 11), 10);
  const min = parseInt(cleaned.substring(11, 13), 10);
  const s = parseInt(cleaned.substring(13, 15), 10) || 0;

  const date = isUTC
    ? new Date(Date.UTC(y, m, d, h, min, s))
    : new Date(y, m, d, h, min, s);

  return Math.floor(date.getTime() / 1000);
}
