import type { DbAttachment } from "@/services/db/attachments";
import { getEmailProvider } from "@/services/email/providerFactory";
import { parseVEvent } from "./icalHelper";
import type { EventDraft } from "@/stores/calendarStore";
import { dateKey, toLocalDateTimeString, allDayEndToInclusive } from "@/utils/calendarLayout";

/**
 * .ics calendar invite handling: detect invite attachments, fetch their
 * content and turn the first VEVENT into an EventDraft prefill for the
 * create form.
 */

export function isIcsAttachment(att: Pick<DbAttachment, "filename" | "mime_type">): boolean {
  const name = att.filename?.toLowerCase() ?? "";
  const mime = att.mime_type?.toLowerCase() ?? "";
  return name.endsWith(".ics") || mime === "text/calendar" || mime === "application/ics";
}

async function fetchIcsText(accountId: string, messageId: string, att: DbAttachment): Promise<string> {
  const provider = await getEmailProvider(accountId);
  const response = await provider.fetchAttachment(messageId, att.gmail_attachment_id!);

  // Normalize URL-safe base64 (Gmail API) to standard base64
  const base64 = response.data.replace(/-/g, "+").replace(/_/g, "/");
  const binaryStr = atob(base64);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Fetch the .ics attachment and parse it into an EventDraft prefill.
 * Returns null when the file cannot be fetched or contains no VEVENT.
 */
export async function loadIcsDraft(
  accountId: string,
  messageId: string,
  att: DbAttachment,
): Promise<EventDraft | null> {
  const text = await fetchIcsText(accountId, messageId, att);
  const data = parseVEvent(text);
  if (!data) return null;

  const start = new Date(data.startTime * 1000);
  const end = new Date(data.endTime * 1000);

  let attendees: { email: string }[] | undefined;
  if (data.attendeesJson) {
    try {
      const parsed = JSON.parse(data.attendeesJson) as { email?: string }[];
      const emails = parsed.filter((a) => typeof a.email === "string" && a.email).map((a) => ({ email: a.email! }));
      if (emails.length > 0) attendees = emails;
    } catch {
      // malformed attendees — ignore
    }
  }

  return {
    summary: data.summary ?? "",
    description: data.description ?? undefined,
    location: data.location ?? undefined,
    isAllDay: data.isAllDay,
    startTime: data.isAllDay ? dateKey(start) : toLocalDateTimeString(start),
    // VEVENT DTEND is exclusive; the form wants the last day of the range.
    endTime: data.isAllDay ? dateKey(allDayEndToInclusive(end)) : toLocalDateTimeString(end),
    attendees,
    recurrence: data.rrule ?? undefined,
    reminderMinutes: data.reminderMinutes ?? undefined,
  };
}
