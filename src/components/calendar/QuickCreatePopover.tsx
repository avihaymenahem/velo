import { useState } from "react";
import type { DbCalendar } from "@/services/db/calendars";
import { useCalendarStore } from "@/stores/calendarStore";
import type { EventDraft, QuickCreateRequest } from "@/stores/calendarStore";
import type { EventFormInput } from "./EventForm";
import { AnchoredPopover } from "./AnchoredPopover";
import { toLocalDateTimeString, dateKey, addDays } from "@/utils/calendarLayout";
import { useT } from "@/i18n";

interface QuickCreatePopoverProps {
  calendars: DbCalendar[];
  defaultCalendarId: string | null;
  /** Account email per account id, to label calendars that share a name. */
  accountEmails?: Map<string, string>;
  onSave: (input: EventFormInput) => void;
  onExpand: (draft: EventDraft) => void;
}

/**
 * Minimal "type a title, hit enter" creation popover anchored where the user
 * clicked. "More options" hands the current values to the full form.
 *
 * The outer component stays mounted (it renders null while closed), so the
 * form itself is a separate child keyed by the request id — otherwise its
 * state would initialize once at mount and never follow the clicked day.
 */
export function QuickCreatePopover(props: QuickCreatePopoverProps) {
  const req = useCalendarStore((s) => s.quickCreate);
  const closeCreate = useCalendarStore((s) => s.closeCreate);
  if (!req) return null;
  return <QuickCreateForm key={req.id} req={req} onClose={closeCreate} {...props} />;
}

interface QuickCreateFormProps extends QuickCreatePopoverProps {
  req: QuickCreateRequest;
  onClose: () => void;
}

function QuickCreateForm({
  req,
  calendars,
  defaultCalendarId,
  accountEmails,
  onSave,
  onExpand,
  onClose,
}: QuickCreateFormProps) {
  const t = useT();

  const [summary, setSummary] = useState(req.prefill?.summary ?? "");
  const [allDay, setAllDay] = useState(req.prefill?.isAllDay ?? req.isAllDay ?? false);
  const [startTime, setStartTime] = useState(
    req.prefill?.startTime ?? defaultTime(req.dateKey, req.startSec, req.isAllDay ?? false),
  );
  const [endTime, setEndTime] = useState(
    req.prefill?.endTime ??
      defaultEndTime(req.dateKey, req.startSec, req.endSec, req.isAllDay ?? false),
  );
  const [calendarId, setCalendarId] = useState<string>(
    req.prefill?.calendarId ??
      defaultCalendarId ??
      calendars.find((c) => c.is_primary)?.id ??
      calendars[0]?.id ??
      "",
  );

  const valid =
    summary.trim().length > 0 &&
    startTime.length > 0 &&
    endTime.length > 0 &&
    (allDay ? endTime >= startTime : endTime > startTime);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const finalEnd = endTime < startTime ? startTime : endTime;
    onSave({
      summary: summary.trim(),
      description: req.prefill?.description ?? "",
      location: req.prefill?.location ?? "",
      isAllDay: allDay,
      startTime: allDay ? startTime.slice(0, 10) : startTime,
      endTime: allDay ? finalEnd.slice(0, 10) : finalEnd,
      attendees: req.prefill?.attendees,
      recurrence: req.prefill?.recurrence ?? "",
      reminderMinutes: req.prefill?.reminderMinutes ?? 0,
      calendarId: calendarId || undefined,
    });
  };

  const draft: EventDraft = {
    summary,
    description: req.prefill?.description ?? "",
    location: req.prefill?.location ?? "",
    startTime,
    endTime,
    isAllDay: allDay,
    attendees: req.prefill?.attendees,
    recurrence: req.prefill?.recurrence,
    reminderMinutes: req.prefill?.reminderMinutes,
    calendarId: calendarId || undefined,
  };

  const inputClass =
    "w-full px-3 py-1.5 bg-bg-tertiary border border-border-primary rounded text-sm text-text-primary outline-none focus:border-accent";

  return (
    <AnchoredPopover x={req.x} y={req.y} width={320} onClose={onClose}>
      <form onSubmit={handleSave} className="p-3 space-y-2.5">
        <input
          type="text"
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder={t("Event title")}
          autoFocus
          className={`${inputClass} font-medium`}
        />

        <label className="flex items-center gap-2 text-sm text-text-primary select-none">
          <input
            type="checkbox"
            checked={allDay}
            onChange={() => {
              const next = !allDay;
              setAllDay(next);
              if (next) {
                setStartTime((s) => s.slice(0, 10));
                setEndTime((e) => e.slice(0, 10));
              } else {
                setStartTime((s) => (s.includes("T") ? s : `${s}T09:00`));
                setEndTime((e) => (e.includes("T") ? e : `${e}T10:00`));
              }
            }}
            className="accent-accent"
          />
          {t("All day")}
        </label>

        <div className="grid grid-cols-2 gap-2">
          <input
            type={allDay ? "date" : "datetime-local"}
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            className={inputClass}
            aria-label={t("Start")}
          />
          <input
            type={allDay ? "date" : "datetime-local"}
            value={endTime}
            onChange={(e) => setEndTime(e.target.value)}
            className={inputClass}
            aria-label={t("End")}
          />
        </div>

        {calendars.length > 1 && (
          <select
            value={calendarId}
            onChange={(e) => setCalendarId(e.target.value)}
            className={inputClass}
            aria-label={t("Calendar")}
          >
            {calendars.map((cal) => (
              <option key={cal.id} value={cal.id}>
                {cal.display_name ?? t("Calendar")}
                {cal.is_primary ? t(" (Primary)") : ""}
                {cal.id === defaultCalendarId ? t(" · default") : ""}
                {accountEmails && calendars.length > 1
                  ? ` · ${accountEmails.get(cal.account_id) ?? ""}`
                  : ""}
              </option>
            ))}
          </select>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => onExpand(draft)}
            className="text-sm text-accent hover:underline"
          >
            {t("More options")}
          </button>
          <button
            type="submit"
            disabled={!valid}
            className="px-4 py-1.5 rounded-md bg-accent text-white text-sm font-medium hover:bg-accent-hover disabled:opacity-50"
          >
            {t("Save")}
          </button>
        </div>
      </form>
    </AnchoredPopover>
  );
}

function defaultTime(dateKeyStr: string | undefined, startSec: number | undefined, isAllDay: boolean): string {
  if (isAllDay) return dateKeyStr ?? dateKey(new Date());
  if (!dateKeyStr) return toLocalDateTimeString(roundNextHour(new Date()));
  const d = new Date(`${dateKeyStr}T00:00:00`);
  if (startSec && startSec > 0) {
    d.setSeconds(0, 0);
    return toLocalDateTimeString(new Date(d.getTime() + startSec * 1000));
  }
  // No explicit time (month view click): 9:00 on the clicked day, or the
  // next full hour when the clicked day is today.
  if (dateKeyStr === dateKey(new Date())) {
    return toLocalDateTimeString(roundNextHour(new Date()));
  }
  d.setHours(9, 0, 0, 0);
  return toLocalDateTimeString(d);
}

function defaultEndTime(
  dateKeyStr: string | undefined,
  startSec: number | undefined,
  endSec: number | undefined,
  isAllDay: boolean,
): string {
  if (isAllDay) {
    // All-day range: endSec carries the total span in days (N * 86400) —
    // the end field is the LAST day of the range, not the day after.
    const base = new Date(`${dateKeyStr ?? dateKey(new Date())}T00:00:00`);
    const spanDays = endSec && endSec > 0 ? Math.max(1, Math.round(endSec / 86400)) : 1;
    return dateKey(addDays(base, spanDays - 1));
  }
  if (!dateKeyStr) {
    const d = roundNextHour(new Date());
    d.setHours(d.getHours() + 1);
    return toLocalDateTimeString(d);
  }
  if (startSec && endSec && endSec > startSec) {
    const d = new Date(`${dateKeyStr}T00:00:00`);
    return toLocalDateTimeString(new Date(d.getTime() + endSec * 1000));
  }
  const d = new Date(`${dateKeyStr}T00:00:00`);
  if (startSec && startSec > 0) {
    return toLocalDateTimeString(new Date(d.getTime() + (startSec + 3600) * 1000));
  }
  if (dateKeyStr === dateKey(new Date())) {
    const next = roundNextHour(new Date());
    next.setHours(next.getHours() + 1);
    return toLocalDateTimeString(next);
  }
  d.setHours(10, 0, 0, 0);
  return toLocalDateTimeString(d);
}

function roundNextHour(d: Date): Date {
  const next = new Date(d);
  next.setMinutes(0, 0, 0);
  next.setHours(next.getHours() + 1);
  return next;
}

// Re-export for callers that need it.
export { dateKey };
