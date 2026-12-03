import { callLlm } from "@/services/ai/llmGateway";
import type { EventDraft } from "@/stores/calendarStore";
import { dateKey, toLocalDateTimeString } from "@/utils/calendarLayout";

/**
 * AI natural-language quick add: turn "Friday 3pm coffee with Wang" into an
 * EventDraft prefill. Runs through the llmGateway privacy gate (feature
 * "calendar_parse", default L2 — user-authored text).
 */

const SYSTEM_PROMPT = `You convert natural language into calendar event data.
Reply with ONLY a JSON object, no prose, no markdown fences:
{
  "summary": string,            // short event title
  "isAllDay": boolean,
  "start": string,              // ISO 8601 datetime with local time, or "YYYY-MM-DD" when isAllDay
  "end": string,                // same format; reasonable default duration if unspecified
  "location": string | null,
  "description": string | null,
  "attendees": string[] | null, // email addresses mentioned in the text, else null
  "recurrence": "daily" | "weekly" | "monthly" | "yearly" | null,
  "reminderMinutes": number | null  // minutes before start, e.g. 10
}
Resolve relative dates ("tomorrow", "next Friday") against the given current
time. When no time of day is given, default to a 1-hour daytime slot. Use null
for anything not mentioned.`;

interface ParsedEvent {
  summary?: string;
  isAllDay?: boolean;
  start?: string;
  end?: string;
  location?: string | null;
  description?: string | null;
  attendees?: string[] | null;
  recurrence?: string | null;
  reminderMinutes?: number | null;
}

const RRULE_BY_NAME: Record<string, string> = {
  daily: "FREQ=DAILY",
  weekly: "FREQ=WEEKLY",
  monthly: "FREQ=MONTHLY",
  yearly: "FREQ=YEARLY",
};

function extractJson(text: string): ParsedEvent | null {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fence?.[1] ?? text;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1)) as ParsedEvent;
  } catch {
    return null;
  }
}

/**
 * Parse free text into an EventDraft. Returns null when the model reply
 * cannot be parsed or the times are invalid.
 */
export async function parseNaturalLanguageEvent(
  text: string,
  now: Date = new Date(),
): Promise<EventDraft | null> {
  const result = await callLlm("calendar_parse", SYSTEM_PROMPT, {
    meta: `Current local datetime: ${toLocalDateTimeString(now)} (${now.toString()})`,
    body: text,
  });

  const parsed = extractJson(result.text);
  if (!parsed || !parsed.start) return null;

  const start = new Date(parsed.isAllDay ? `${parsed.start.slice(0, 10)}T00:00:00` : parsed.start);
  if (isNaN(start.getTime())) return null;

  let end: Date;
  if (parsed.end) {
    end = new Date(parsed.isAllDay ? `${parsed.end.slice(0, 10)}T00:00:00` : parsed.end);
    if (isNaN(end.getTime())) return null;
  } else {
    end = new Date(start.getTime() + (parsed.isAllDay ? 0 : 60 * 60 * 1000));
  }
  if (end.getTime() < start.getTime()) return null;

  const recurrence = parsed.recurrence ? RRULE_BY_NAME[parsed.recurrence.toLowerCase()] : undefined;

  const attendees = parsed.attendees
    ?.filter((a) => typeof a === "string" && a.includes("@"))
    .map((a) => ({ email: a }));

  return {
    summary: parsed.summary?.trim() || text.trim().slice(0, 60),
    description: parsed.description ?? undefined,
    location: parsed.location ?? undefined,
    isAllDay: parsed.isAllDay === true,
    startTime: parsed.isAllDay ? dateKey(start) : toLocalDateTimeString(start),
    endTime: parsed.isAllDay ? dateKey(end) : toLocalDateTimeString(end),
    attendees: attendees && attendees.length > 0 ? attendees : undefined,
    recurrence,
    reminderMinutes: typeof parsed.reminderMinutes === "number" && parsed.reminderMinutes > 0 ? parsed.reminderMinutes : undefined,
  };
}
