import type { DbCalendar } from "@/services/db/calendars";
import type { DbCalendarEvent } from "@/services/db/calendarEvents";
import type { QuickCreateInput } from "@/stores/calendarStore";
import { addDays, startOfDay } from "@/utils/calendarLayout";
import { TimeGrid } from "./TimeGrid";

interface WeekViewProps {
  currentDate: Date;
  events: DbCalendarEvent[];
  calendarById: Map<string, DbCalendar>;
  onEventClick: (event: DbCalendarEvent) => void;
  onQuickCreate: (req: QuickCreateInput) => void;
  onMove: (event: DbCalendarEvent, newStart: Date, newEnd: Date) => void;
  onDayClick?: (day: Date) => void;
}

export function WeekView({
  currentDate,
  events,
  calendarById,
  onEventClick,
  onQuickCreate,
  onMove,
  onDayClick,
}: WeekViewProps) {
  const weekStart = startOfDay(currentDate);
  weekStart.setDate(weekStart.getDate() - weekStart.getDay());
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  return (
    <TimeGrid
      days={days}
      events={events}
      calendarById={calendarById}
      onEventClick={onEventClick}
      onQuickCreate={onQuickCreate}
      onMove={onMove}
      onDayClick={onDayClick}
    />
  );
}
