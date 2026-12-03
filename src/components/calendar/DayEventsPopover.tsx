import { useT } from "@/i18n";
import type { DbCalendar } from "@/services/db/calendars";
import type { DbCalendarEvent } from "@/services/db/calendarEvents";
import { AnchoredPopover } from "./AnchoredPopover";
import { calendarColor } from "./colors";
import { isSameDay } from "@/utils/calendarLayout";

interface DayEventsPopoverProps {
  x: number;
  y: number;
  day: Date;
  events: DbCalendarEvent[];
  calendarById: Map<string, DbCalendar>;
  onClose: () => void;
  onEventClick: (event: DbCalendarEvent) => void;
}

function formatEventTime(event: DbCalendarEvent, day: Date): string | null {
  if (event.is_all_day) return null;
  const start = new Date(event.start_time * 1000);
  const end = new Date(event.end_time * 1000);
  if (!isSameDay(start, day) || !isSameDay(end, day)) return null;
  return `${start.getHours().toString().padStart(2, "0")}:${start
    .getMinutes()
    .toString()
    .padStart(2, "0")}`;
}

export function DayEventsPopover({
  x,
  y,
  day,
  events,
  calendarById,
  onClose,
  onEventClick,
}: DayEventsPopoverProps) {
  const t = useT();

  const sorted = [...events].sort((a, b) => {
    if (Boolean(a.is_all_day) !== Boolean(b.is_all_day)) {
      return a.is_all_day ? -1 : 1;
    }
    return a.start_time - b.start_time;
  });

  const dayNames = [t("Sun"), t("Mon"), t("Tue"), t("Wed"), t("Thu"), t("Fri"), t("Sat")];
  const weekdayName = dayNames[day.getDay()] ?? "";

  return (
    <AnchoredPopover x={x} y={y} width={320} onClose={onClose}>
      <div className="px-4 py-3">
        <div className="text-sm font-medium text-text-primary mb-2">
          {weekdayName} {day.getDate()}
        </div>
        <div className="max-h-80 overflow-y-auto space-y-1">
          {sorted.length === 0 && (
            <div className="text-xs text-text-tertiary py-2">{t("No events")}</div>
          )}
          {sorted.map((event) => {
            const calendar = event.calendar_id ? calendarById.get(event.calendar_id) : undefined;
            const color = calendarColor(calendar?.color);
            const time = formatEventTime(event, day);
            return (
              <button
                key={event.id}
                type="button"
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-left hover:bg-bg-hover transition-colors"
                onClick={() => {
                  onClose();
                  onEventClick(event);
                }}
              >
                <span
                  className="w-1.5 h-4 rounded-full shrink-0"
                  style={{ backgroundColor: color }}
                />
                <span className="text-xs text-text-tertiary tabular-nums w-10 shrink-0">
                  {event.is_all_day ? t("All day") : (time ?? "…")}
                </span>
                <span className="text-sm text-text-primary truncate">{event.summary}</span>
              </button>
            );
          })}
        </div>
        <div className="pt-2 mt-1 border-t border-border-secondary text-[11px] text-text-tertiary">
          {t("Total: {n} events", { n: sorted.length })}
        </div>
      </div>
    </AnchoredPopover>
  );
}
