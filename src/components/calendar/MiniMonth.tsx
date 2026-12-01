import { useMemo } from "react";
import type { DbCalendar } from "@/services/db/calendars";
import type { DbCalendarEvent } from "@/services/db/calendarEvents";
import { useT } from "@/i18n";
import { addDays, allDayEndToInclusive, dateKey, startOfDay } from "@/utils/calendarLayout";
import { calendarColor } from "./colors";

interface MiniMonthProps {
  currentDate: Date;
  events: DbCalendarEvent[];
  calendarById: Map<string, DbCalendar>;
  onSelect: (day: Date) => void;
}

export function MiniMonth({ currentDate, events, calendarById, onSelect }: MiniMonthProps) {
  const t = useT();
  const dayNames = [t("Sun"), t("Mon"), t("Tue"), t("Wed"), t("Thu"), t("Fri"), t("Sat")];
  const monthNames = [
    t("January"), t("February"), t("March"), t("April"), t("May"), t("June"),
    t("July"), t("August"), t("September"), t("October"), t("November"), t("December"),
  ];

  const todayKey = dateKey(new Date());
  const focusKey = dateKey(currentDate);

  const { days, dotsByDay } = useMemo(() => {
    const monthStart = startOfDay(
      new Date(currentDate.getFullYear(), currentDate.getMonth(), 1),
    );
    const gridStart = addDays(monthStart, -monthStart.getDay());
    const gridDays = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));

    const dots = new Map<string, string[]>();
    for (const event of events) {
      const startDay = startOfDay(new Date(event.start_time * 1000));
      // An all-day end_time is exclusive (midnight after the last day), so the
      // dot for the last day must come from the day before it.
      const endDay = event.is_all_day
        ? startOfDay(allDayEndToInclusive(new Date(event.end_time * 1000)))
        : startOfDay(new Date(event.end_time * 1000));
      const color = calendarColor(
        event.calendar_id ? calendarById.get(event.calendar_id)?.color : undefined,
      );
      for (let d = new Date(startDay); d <= endDay; d.setDate(d.getDate() + 1)) {
        const key = dateKey(d);
        const list = dots.get(key) ?? [];
        if (!list.includes(color)) list.push(color);
        dots.set(key, list);
      }
    }
    return { days: gridDays, dotsByDay: dots };
  }, [currentDate, events, calendarById]);

  const monthName = monthNames[currentDate.getMonth()] ?? "";

  return (
    <div className="px-2 py-2 select-none">
      <div className="text-xs font-medium text-text-secondary text-center mb-1.5">
        {monthName} {currentDate.getFullYear()}
      </div>
      <div className="grid grid-cols-7 mb-0.5">
        {dayInitials(dayNames).map((initial, i) => (
          <div key={i} className="text-center text-[10px] text-text-tertiary">
            {initial}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5">
        {days.map((day) => {
          const key = dateKey(day);
          const isToday = key === todayKey;
          const isFocus = key === focusKey;
          const inMonth = day.getMonth() === currentDate.getMonth();
          const dots = (dotsByDay.get(key) ?? []).slice(0, 3);
          return (
            <button
              key={key}
              type="button"
              className={`h-7 w-7 mx-auto rounded-full flex flex-col items-center justify-center gap-[2px] transition-colors hover:bg-bg-hover ${
                isFocus ? "bg-accent hover:bg-accent" : ""
              } ${inMonth ? "" : "opacity-40"}`}
              onClick={() => onSelect(day)}
              title={`${day.getMonth() + 1}/${day.getDate()}`}
            >
              <span
                className={`text-[11px] leading-none ${
                  isToday && !isFocus
                    ? "text-accent font-bold"
                    : isFocus
                      ? "text-white"
                      : "text-text-secondary"
                }`}
              >
                {day.getDate()}
              </span>
              {dots.length > 0 && (
                <span className="flex gap-[2px] leading-none h-[3px]">
                  {dots.map((c, idx) => (
                    <span
                      key={idx}
                      className="w-[3px] h-[3px] rounded-full"
                      style={{ backgroundColor: isFocus ? "rgba(255,255,255,0.9)" : c }}
                    />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Single-char weekday initials. Chinese weekdays (周日..周六) all share the
 * same first character, so fall back to the second character (日一二三四五六).
 */
function dayInitials(dayNames: string[]): string[] {
  const first = dayNames.map((n) => n.slice(0, 1));
  const allSame = first.every((c) => c === first[0]);
  return dayNames.map((n, i) => (allSame ? n.slice(1, 2) : (first[i] ?? "")));
}
