import { useState, useCallback, useEffect, useRef } from "react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { X } from "lucide-react";
import type { DbCalendar } from "@/services/db/calendars";
import type { DbCalendarEvent } from "@/services/db/calendarEvents";
import type { CreateEventInput } from "@/services/calendar/types";
import type { EventDraft } from "@/stores/calendarStore";
import { searchContacts } from "@/services/db/contacts";
import type { DbContact } from "@/services/db/contacts";
import { useT } from "@/i18n";
import { toLocalDateTimeString, dateKey, allDayEndToInclusive } from "@/utils/calendarLayout";

export interface EventFormInput extends CreateEventInput {
  calendarId?: string;
}

interface EventFormProps {
  calendars?: DbCalendar[];
  defaultCalendarId?: string | null;
  /** Account email per account id, to label calendars that share a name. */
  accountEmails?: Map<string, string>;
  /** Prefills — a draft from quick-create, or values loaded from an existing event. */
  initial?: EventDraft;
  submitLabel: string;
  busy?: boolean;
  /** Hide the footer buttons when the container renders its own. */
  onCancel?: () => void;
  onSubmit: (input: EventFormInput) => void;
}

const RECURRENCE_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Does not repeat" },
  { value: "FREQ=DAILY", label: "Daily" },
  { value: "FREQ=WEEKLY", label: "Weekly" },
  { value: "FREQ=MONTHLY", label: "Monthly" },
  { value: "FREQ=YEARLY", label: "Yearly" },
];

const REMINDER_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: "None" },
  { value: 5, label: "5 minutes before" },
  { value: 10, label: "10 minutes before" },
  { value: 15, label: "15 minutes before" },
  { value: 30, label: "30 minutes before" },
  { value: 60, label: "1 hour before" },
  { value: 1440, label: "1 day before" },
];

export function EventForm({
  calendars,
  defaultCalendarId,
  accountEmails,
  initial,
  submitLabel,
  busy,
  onCancel,
  onSubmit,
}: EventFormProps) {
  const t = useT();
  const [summary, setSummary] = useState(initial?.summary ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [location, setLocation] = useState(initial?.location ?? "");
  const [allDay, setAllDay] = useState(initial?.isAllDay ?? false);
  const [startTime, setStartTime] = useState(
    initial?.startTime ?? getDefaultStart(),
  );
  const [endTime, setEndTime] = useState(initial?.endTime ?? getDefaultEnd());
  const [calendarId, setCalendarId] = useState<string>(
    initial?.calendarId ??
      defaultCalendarId ??
      calendars?.find((c) => c.is_primary)?.id ??
      calendars?.[0]?.id ??
      "",
  );
  const [attendees, setAttendees] = useState<
    { email: string; name?: string }[]
  >(initial?.attendees ?? []);
  const [recurrence, setRecurrence] = useState(initial?.recurrence ?? "");
  const [reminder, setReminder] = useState(initial?.reminderMinutes ?? 0);

  const toggleAllDay = useCallback(() => {
    setAllDay((prev) => {
      const next = !prev;
      if (next) {
        // Keep just the date parts.
        setStartTime((s) => s.slice(0, 10));
        setEndTime((e) => e.slice(0, 10));
      } else {
        // Restore a sane time of day.
        setStartTime((s) => (s.includes("T") ? s : `${s}T09:00`));
        setEndTime((e) => (e.includes("T") ? e : `${e}T10:00`));
      }
      return next;
    });
  }, []);

  const valid =
    summary.trim().length > 0 &&
    startTime.length > 0 &&
    endTime.length > 0 &&
    (allDay ? endTime >= startTime : endTime > startTime);

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!summary.trim()) return;
      const finalEnd = endTime < startTime ? startTime : endTime;
      onSubmit({
        summary: summary.trim(),
        description,
        location,
        isAllDay: allDay,
        startTime: allDay ? startTime.slice(0, 10) : startTime,
        endTime: allDay ? finalEnd.slice(0, 10) : finalEnd,
        attendees: attendees.length
          ? attendees.map((a) => ({ email: a.email }))
          : undefined,
        // "" and 0 mean "no recurrence / no reminder": they clear values when
        // editing, and are simply ignored by the create path.
        recurrence,
        reminderMinutes: reminder,
        calendarId: calendarId || undefined,
      });
    },
    [
      summary,
      description,
      location,
      allDay,
      startTime,
      endTime,
      attendees,
      recurrence,
      reminder,
      calendarId,
      onSubmit,
    ],
  );

  const recurrenceOptions = RECURRENCE_OPTIONS.some(
    (o) => o.value === recurrence,
  )
    ? RECURRENCE_OPTIONS
    : [
        { value: recurrence, label: t("Custom repeat") },
        ...RECURRENCE_OPTIONS,
      ];
  const reminderOptions = REMINDER_OPTIONS.some((o) => o.value === reminder)
    ? REMINDER_OPTIONS
    : [
        { value: reminder, label: t("{n} minutes before", { n: reminder }) },
        ...REMINDER_OPTIONS,
      ];

  return (
    <form onSubmit={handleSubmit} className="p-4 space-y-3">
      <TextField
        label={t("Title")}
        type="text"
        value={summary}
        onChange={(e) => setSummary(e.target.value)}
        placeholder={t("Event title")}
        autoFocus
      />

      {calendars && calendars.length > 1 && (
        <div>
          <label className="text-xs text-text-secondary block mb-1">
            {t("Calendar")}
          </label>
          <select
            value={calendarId}
            onChange={(e) => setCalendarId(e.target.value)}
            className="w-full px-3 py-1.5 bg-bg-tertiary border border-border-primary rounded text-sm text-text-primary outline-none focus:border-accent"
          >
            {Array.from(groupByAccount(calendars)).map(([accountId, rows]) => (
              <optgroup
                key={accountId}
                label={accountEmails?.get(accountId) ?? accountId.slice(0, 8)}
              >
                {rows.map((cal) => (
                  <option key={cal.id} value={cal.id}>
                    {cal.display_name ?? t("Calendar")}
                    {cal.is_primary ? t(" (Primary)") : ""}
                    {cal.id === defaultCalendarId ? t(" · default") : ""}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      )}

      <label className="flex items-center gap-2 text-sm text-text-primary select-none">
        <input
          type="checkbox"
          checked={allDay}
          onChange={toggleAllDay}
          className="accent-accent"
        />
        {t("All day")}
      </label>

      <div className="grid grid-cols-2 gap-3">
        <TextField
          label={t("Start")}
          type={allDay ? "date" : "datetime-local"}
          value={startTime}
          onChange={(e) => setStartTime(e.target.value)}
        />
        <TextField
          label={t("End")}
          type={allDay ? "date" : "datetime-local"}
          value={endTime}
          onChange={(e) => setEndTime(e.target.value)}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-xs text-text-secondary block mb-1">
            {t("Repeat")}
          </label>
          <select
            value={recurrence}
            onChange={(e) => setRecurrence(e.target.value)}
            className="w-full px-3 py-1.5 bg-bg-tertiary border border-border-primary rounded text-sm text-text-primary outline-none focus:border-accent"
          >
            {recurrenceOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {t(o.label)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-xs text-text-secondary block mb-1">
            {t("Reminder")}
          </label>
          <select
            value={reminder}
            onChange={(e) => setReminder(Number(e.target.value))}
            className="w-full px-3 py-1.5 bg-bg-tertiary border border-border-primary rounded text-sm text-text-primary outline-none focus:border-accent"
          >
            {reminderOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {t(o.label)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <TextField
        label={t("Location")}
        type="text"
        value={location}
        onChange={(e) => setLocation(e.target.value)}
        placeholder={t("Add location")}
      />

      <AttendeeField
        attendees={attendees}
        onChange={setAttendees}
      />

      <div>
        <label className="text-xs text-text-secondary block mb-1">
          {t("Description")}
        </label>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t("Add description")}
          rows={3}
          className="w-full px-3 py-1.5 bg-bg-tertiary border border-border-primary rounded text-sm text-text-primary outline-none focus:border-accent resize-none"
        />
      </div>

      {(onCancel || busy !== undefined) && (
        <div className="flex justify-end gap-2 pt-2">
          {onCancel && (
            <Button type="button" variant="secondary" size="md" onClick={onCancel}>
              {t("Cancel")}
            </Button>
          )}
          <Button
            type="submit"
            variant="primary"
            size="md"
            disabled={!valid || busy}
          >
            {submitLabel}
          </Button>
        </div>
      )}
    </form>
  );
}

function AttendeeField({
  attendees,
  onChange,
}: {
  attendees: { email: string; name?: string }[];
  onChange: (next: { email: string; name?: string }[]) => void;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<DbContact[]>([]);
  const [showResults, setShowResults] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      return;
    }
    const id = setTimeout(() => {
      searchContacts(query.trim(), 5)
        .then(setResults)
        .catch(() => setResults([]));
    }, 200);
    return () => clearTimeout(id);
  }, [query]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setShowResults(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const addAttendee = (contact: { email: string; name?: string }) => {
    if (!contact.email) return;
    if (attendees.some((a) => a.email === contact.email)) return;
    onChange([...attendees, contact]);
    setQuery("");
    setShowResults(false);
  };

  const addRaw = () => {
    const value = query.trim();
    if (value.includes("@") && !attendees.some((a) => a.email === value)) {
      addAttendee({ email: value });
    }
  };

  return (
    <div ref={boxRef} className="relative">
      <label className="text-xs text-text-secondary block mb-1">
        {t("Attendees")}
      </label>
      {attendees.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-1.5">
          {attendees.map((a) => (
            <span
              key={a.email}
              className="inline-flex items-center gap-1 rounded-full bg-bg-tertiary pl-2 pr-1 py-0.5 text-xs text-text-primary"
            >
              {a.name || a.email}
              <button
                type="button"
                onClick={() =>
                  onChange(attendees.filter((x) => x.email !== a.email))
                }
                className="text-text-tertiary hover:text-text-primary"
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      <input
        type="text"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setShowResults(true);
        }}
        onFocus={() => setShowResults(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (results.length > 0 && showResults) {
              const pick = results.find(
                (r) => !attendees.some((a) => a.email === r.email),
              );
              if (pick) addAttendee({ email: pick.email, name: pick.display_name ?? undefined });
              else addRaw();
            } else {
              addRaw();
            }
          } else if (e.key === "Backspace" && !query && attendees.length) {
            onChange(attendees.slice(0, -1));
          } else if (e.key === "Escape") {
            setShowResults(false);
          }
        }}
        placeholder={t("Add attendees")}
        className="w-full px-3 py-1.5 bg-bg-tertiary border border-border-primary rounded text-sm text-text-primary outline-none focus:border-accent"
      />
      {showResults && results.length > 0 && (
        <div className="absolute left-0 right-0 top-full mt-1 z-20 bg-bg-primary border border-border-primary rounded-md shadow-lg max-h-48 overflow-auto">
          {results.map((r) => (
            <button
              key={r.id}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() =>
                addAttendee({ email: r.email, name: r.display_name ?? undefined })
              }
              className="w-full text-left px-3 py-1.5 text-sm hover:bg-bg-hover flex items-baseline justify-between gap-2"
            >
              <span className="text-text-primary truncate">
                {r.display_name || r.email}
              </span>
              {r.display_name && (
                <span className="text-xs text-text-tertiary truncate">
                  {r.email}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function groupByAccount(calendars: DbCalendar[]): Map<string, DbCalendar[]> {
  const groups = new Map<string, DbCalendar[]>();
  for (const calendar of calendars) {
    const rows = groups.get(calendar.account_id);
    if (rows) rows.push(calendar);
    else groups.set(calendar.account_id, [calendar]);
  }
  return groups;
}

function getDefaultStart(): string {
  const now = new Date();
  now.setMinutes(0, 0, 0);
  now.setHours(now.getHours() + 1);
  return toLocalDateTimeString(now);
}

function getDefaultEnd(): string {
  const now = new Date();
  now.setMinutes(0, 0, 0);
  now.setHours(now.getHours() + 2);
  return toLocalDateTimeString(now);
}

/** Convert a stored event into form values (for editing). */
export function eventToDraft(event: DbCalendarEvent): EventDraft {
  const start = new Date(event.start_time * 1000);
  const end = new Date(event.end_time * 1000);
  let attendees: { email: string }[] | undefined;
  if (event.attendees_json) {
    try {
      const parsed = JSON.parse(event.attendees_json) as { email?: string }[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        attendees = parsed
          .filter((a) => typeof a.email === "string")
          .map((a) => ({ email: a.email as string }));
      }
    } catch {
      // ignore malformed JSON
    }
  }
  return {
    summary: event.summary ?? "",
    description: event.description ?? "",
    location: event.location ?? "",
    startTime: event.is_all_day
      ? dateKey(start)
      : toLocalDateTimeString(start),
    // Stored all-day ends are exclusive (midnight after the last day); the
    // date field shows the last day of the range.
    endTime: event.is_all_day ? dateKey(allDayEndToInclusive(end)) : toLocalDateTimeString(end),
    isAllDay: Boolean(event.is_all_day),
    attendees,
    recurrence: event.rrule ?? "",
    reminderMinutes: event.reminder_minutes ?? 0,
    calendarId: event.calendar_id ?? undefined,
  };
}
