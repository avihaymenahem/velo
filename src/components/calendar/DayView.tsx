import type { DbCalendar } from "@/services/db/calendars";
import type { DbCalendarEvent } from "@/services/db/calendarEvents";
import type { QuickCreateInput } from "@/stores/calendarStore";
import { startOfDay } from "@/utils/calendarLayout";
import { TimeGrid } from "./TimeGrid";

interface DayViewProps {
  currentDate: Date;
  events: DbCalendarEvent[];
  calendarById: Map<string, DbCalendar>;
  onEventClick: (event: DbCalendarEvent) => void;
  onQuickCreate: (req: QuickCreateInput) => void;
  onMove: (event: DbCalendarEvent, newStart: Date, newEnd: Date) => void;
}

export function DayView({
  currentDate,
  events,
  calendarById,
  onEventClick,
  onQuickCreate,
  onMove,
}: DayViewProps) {
  return (
    <TimeGrid
      days={[startOfDay(currentDate)]}
      events={events}
      calendarById={calendarById}
      onEventClick={onEventClick}
      onQuickCreate={onQuickCreate}
      onMove={onMove}
    />
  );
}
