import type { DbCalendar } from "@/services/db/calendars";
import type { DbCalendarEvent } from "@/services/db/calendarEvents";
import { useT } from "@/i18n";
import { calendarColor, calendarColorAlpha } from "./colors";

interface EventCardProps {
  event: DbCalendarEvent;
  calendar?: DbCalendar;
  onClick?: (event: DbCalendarEvent) => void;
}

export function EventCard({ event, calendar, onClick }: EventCardProps) {
  const t = useT();
  const color = calendarColor(calendar?.color);
  const start = new Date(event.start_time * 1000);
  const timeLabel = event.is_all_day
    ? t("All day")
    : `${start.getHours().toString().padStart(2, "0")}:${start
        .getMinutes()
        .toString()
        .padStart(2, "0")}`;

  return (
    <button
      type="button"
      className="w-full flex items-center gap-1.5 px-1.5 py-1 rounded text-left text-xs truncate transition-transform hover:scale-[1.02]"
      style={{
        backgroundColor: calendarColorAlpha(calendar?.color, 0.12),
        color,
      }}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.(event);
      }}
      title={`${timeLabel} ${event.summary}`}
    >
      {!event.is_all_day && (
        <span className="font-medium tabular-nums shrink-0">{timeLabel}</span>
      )}
      <span className="truncate">{event.summary}</span>
      {event.rrule && (
        <span
          className="shrink-0 ml-auto w-1.5 h-1.5 rounded-full"
          style={{ backgroundColor: color }}
          title={t("Repeats")}
        />
      )}
    </button>
  );
}

export function EventCardFull({ event, calendar, onClick }: EventCardProps) {
  const t = useT();
  const color = calendarColor(calendar?.color);
  const start = new Date(event.start_time * 1000);
  const end = new Date(event.end_time * 1000);
  const fmt = (d: Date) =>
    `${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}`;
  const timeLabel = event.is_all_day ? t("All day") : `${fmt(start)} – ${fmt(end)}`;

  return (
    <button
      type="button"
      className="w-full flex items-start gap-2 px-2 py-1.5 rounded text-left transition-colors hover:bg-bg-hover"
      onClick={(e) => {
        e.stopPropagation();
        onClick?.(event);
      }}
    >
      <span className="w-2 h-2 rounded-full mt-1 shrink-0" style={{ backgroundColor: color }} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-text-primary truncate">{event.summary}</span>
        <span className="block text-xs text-text-tertiary">
          {timeLabel}
          {event.location ? ` · ${event.location}` : ""}
        </span>
      </span>
    </button>
  );
}
