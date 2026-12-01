import { useMemo, useRef, useState, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent } from "react";

import type { DbCalendar } from "@/services/db/calendars";
import type { DbCalendarEvent } from "@/services/db/calendarEvents";
import { useT } from "@/i18n";
import type { QuickCreateInput } from "@/stores/calendarStore";
import {
  addDays,
  dateKey,
  layoutMonthLanes,
  startOfDay,
  type MonthLaneSegment,
} from "@/utils/calendarLayout";
import { DayEventsPopover } from "./DayEventsPopover";
import { EventCard } from "./EventCard";
import { calendarColor, calendarColorAlpha } from "./colors";

const LANE_CAPACITY = 2;
const TOTAL_ROWS = 3;

interface MonthViewProps {
  currentDate: Date;
  events: DbCalendarEvent[];
  calendarById: Map<string, DbCalendar>;
  onEventClick: (event: DbCalendarEvent) => void;
  onQuickCreate: (req: QuickCreateInput) => void;
  onMove: (event: DbCalendarEvent, newStart: Date, newEnd: Date) => void;
}

interface DayPopoverState {
  day: Date;
  events: DbCalendarEvent[];
  x: number;
  y: number;
}

/** Cross-cell drag on empty space → multi-day all-day create. */
interface CreateRangeState {
  anchor: number;
  current: number;
}

/** Drag an all-day/multi-day lane bar to another day. */
interface BarDragState {
  event: DbCalendarEvent;
  anchorCell: number;
  segStartDay: number;
  dayCount: number;
  currentCell: number;
}

function isMultiDayEvent(event: DbCalendarEvent): boolean {
  return (
    Boolean(event.is_all_day) ||
    dateKey(new Date(event.start_time * 1000)) !== dateKey(new Date(event.end_time * 1000))
  );
}

export function MonthView({
  currentDate,
  events,
  calendarById,
  onEventClick,
  onQuickCreate,
  onMove,
}: MonthViewProps) {
  const t = useT();
  const gridRef = useRef<HTMLDivElement>(null);
  const suppressBarClickRef = useRef(false);
  const [dayPopover, setDayPopover] = useState<DayPopoverState | null>(null);
  const [createRange, setCreateRange] = useState<CreateRangeState | null>(null);
  const [barDrag, setBarDrag] = useState<BarDragState | null>(null);

  const dayNames = useMemo(
    () => [t("Sun"), t("Mon"), t("Tue"), t("Wed"), t("Thu"), t("Fri"), t("Sat")],
    [t],
  );

  const model = useMemo(() => {
    const monthStart = startOfDay(
      new Date(currentDate.getFullYear(), currentDate.getMonth(), 1),
    );
    const gridStart = addDays(monthStart, -monthStart.getDay());
    const gridStartSec = Math.floor(gridStart.getTime() / 1000);

    const days: Date[] = [];
    for (let i = 0; i < 42; i++) days.push(addDays(gridStart, i));

    const laneEvents = events.filter(isMultiDayEvent);
    const lanes = layoutMonthLanes(laneEvents, gridStartSec, 42);

    const segmentsByDay = new Map<number, MonthLaneSegment<DbCalendarEvent>[]>();
    for (const seg of lanes) {
      for (let d = seg.startDay; d < seg.startDay + seg.dayCount; d++) {
        if (d < 0 || d > 41) continue;
        const list = segmentsByDay.get(d) ?? [];
        list.push(seg);
        segmentsByDay.set(d, list);
      }
    }

    const timedByDay: DbCalendarEvent[][] = [];
    const allByDay: DbCalendarEvent[][] = [];
    for (let i = 0; i < 42; i++) {
      const day = days[i];
      if (!day) continue;
      const dayStartSec = Math.floor(day.getTime() / 1000);
      const dayEndSec = dayStartSec + 86400;
      const timed: DbCalendarEvent[] = [];
      const all: DbCalendarEvent[] = [];
      for (const e of events) {
        if (e.start_time < dayEndSec && e.end_time > dayStartSec) {
          all.push(e);
          if (!isMultiDayEvent(e)) timed.push(e);
        }
      }
      timed.sort((a, b) => a.start_time - b.start_time);
      timedByDay.push(timed);
      allByDay.push(all);
    }

    return { days, segmentsByDay, timedByDay, allByDay };
  }, [currentDate, events]);

  const todayKey = dateKey(new Date());

  // ----- Grid drag: empty-space press + drag across cells → all-day create -----

  const cellFromPointer = (e: RPointerEvent): number | null => {
    const grid = gridRef.current;
    if (!grid) return null;
    const rect = grid.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const col = Math.floor(((e.clientX - rect.left) / rect.width) * 7);
    const row = Math.floor(((e.clientY - rect.top) / rect.height) * 6);
    if (col < 0 || col > 6 || row < 0 || row > 5) return null;
    return row * 7 + col;
  };

  const gridPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // Bars, chips and the "+N more" button are buttons — leave their clicks alone.
    if ((e.target as HTMLElement).closest("button")) return;
    const cell = cellFromPointer(e);
    if (cell === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setCreateRange({ anchor: cell, current: cell });
  };

  const gridPointerMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (!createRange) return;
    const cell = cellFromPointer(e);
    if (cell === null || cell === createRange.current) return;
    setCreateRange({ ...createRange, current: cell });
  };

  const gridPointerUp = (e: RPointerEvent<HTMLDivElement>) => {
    if (!createRange) return;
    const { anchor, current } = createRange;
    setCreateRange(null);
    const day = model.days[anchor];
    if (!day) return;
    if (anchor !== current) {
      // Dragged across cells → multi-day all-day event.
      const startIdx = Math.min(anchor, current);
      const endIdx = Math.max(anchor, current);
      const dayCount = endIdx - startIdx + 1;
      const startDay = model.days[startIdx] ?? day;
      onQuickCreate({
        dateKey: dateKey(startDay),
        startSec: 0,
        endSec: dayCount * 86400,
        isAllDay: true,
        x: e.clientX,
        y: e.clientY,
      });
    } else {
      // Plain click on empty cell → timed quick create on that day.
      onQuickCreate({
        dateKey: dateKey(day),
        startSec: 0,
        endSec: 0,
        isAllDay: false,
        x: e.clientX,
        y: e.clientY,
      });
    }
  };

  // ----- Lane bar drag: move all-day/multi-day event -----

  const barPointerDown = (
    e: RPointerEvent<HTMLButtonElement>,
    seg: MonthLaneSegment<DbCalendarEvent>,
  ) => {
    if (e.button !== 0) return;
    const cell = cellFromPointer(e);
    if (cell === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    suppressBarClickRef.current = false;
    setBarDrag({
      event: seg.event,
      anchorCell: cell,
      segStartDay: seg.startDay,
      dayCount: seg.dayCount,
      currentCell: cell,
    });
  };

  const barPointerMove = (e: RPointerEvent<HTMLButtonElement>) => {
    if (!barDrag) return;
    const cell = cellFromPointer(e);
    if (cell === null || cell === barDrag.currentCell) return;
    setBarDrag({ ...barDrag, currentCell: cell });
  };

  const barPointerUp = () => {
    if (!barDrag) return;
    const drag = barDrag;
    setBarDrag(null);
    const delta = drag.currentCell - drag.anchorCell;
    if (delta === 0) return;
    suppressBarClickRef.current = true;
    const start = new Date(drag.event.start_time * 1000);
    const end = new Date(drag.event.end_time * 1000);
    onMove(drag.event, addDays(start, delta), addDays(end, delta));
  };

  const barClick = (e: RMouseEvent, event: DbCalendarEvent) => {
    e.stopPropagation();
    if (suppressBarClickRef.current) {
      suppressBarClickRef.current = false;
      return;
    }
    onEventClick(event);
  };

  // ----- Selection highlights -----

  const createSelectedIdx = useMemo(() => {
    if (!createRange) return null;
    const anchorRow = Math.floor(createRange.anchor / 7);
    const anchorCol = createRange.anchor % 7;
    const currentRow = Math.floor(createRange.current / 7);
    const currentCol = createRange.current % 7;
    const set = new Set<number>();
    for (let r = Math.min(anchorRow, currentRow); r <= Math.max(anchorRow, currentRow); r++) {
      for (let c = Math.min(anchorCol, currentCol); c <= Math.max(anchorCol, currentCol); c++) {
        set.add(r * 7 + c);
      }
    }
    return set;
  }, [createRange]);

  const barTargetIdx = useMemo(() => {
    if (!barDrag) return null;
    const delta = barDrag.currentCell - barDrag.anchorCell;
    const set = new Set<number>();
    for (let d = 0; d < barDrag.dayCount; d++) {
      const idx = barDrag.segStartDay + delta + d;
      if (idx >= 0 && idx <= 41) set.add(idx);
    }
    return set;
  }, [barDrag]);

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="grid grid-cols-7 border-b border-border-secondary">
        {dayNames.map((name) => (
          <div
            key={name}
            className="px-2 py-1.5 text-xs font-medium text-text-tertiary text-center"
          >
            {name}
          </div>
        ))}
      </div>
      <div
        ref={gridRef}
        className="flex-1 grid grid-cols-7 grid-rows-6 min-h-0 border-l border-t border-border-secondary select-none touch-none"
        onPointerDown={gridPointerDown}
        onPointerMove={gridPointerMove}
        onPointerUp={gridPointerUp}
        onPointerCancel={() => setCreateRange(null)}
      >
        {model.days.map((day, i) => {
          const inMonth = day.getMonth() === currentDate.getMonth();
          const isToday = dateKey(day) === todayKey;
          const segs = model.segmentsByDay.get(i) ?? [];
          const maxLane = segs.reduce((acc, s) => Math.max(acc, s.lane), 0);
          const lanesUsed = Math.min(LANE_CAPACITY, segs.length > 0 ? maxLane + 1 : 0);
          const hiddenLanes = Math.max(0, segs.length > 0 ? maxLane + 1 - LANE_CAPACITY : 0);
          const timed = model.timedByDay[i] ?? [];
          const chipSlots = Math.max(0, TOTAL_ROWS - lanesUsed);
          const shownChips = timed.slice(0, chipSlots);
          const more = timed.length - shownChips.length + hiddenLanes;

          return (
            <div
              key={i}
              className="relative border-r border-b border-border-secondary p-1 flex flex-col gap-0.5 min-h-[80px] cursor-pointer hover:bg-bg-hover/40 transition-colors"
            >
              {createSelectedIdx?.has(i) && (
                <div className="absolute inset-0 bg-accent/15 pointer-events-none" />
              )}
              {barTargetIdx?.has(i) && (
                <div className="absolute inset-0 border-2 border-dashed border-accent rounded-sm bg-accent/10 pointer-events-none" />
              )}

              <div className="flex items-center gap-1 h-6 shrink-0">
                <span
                  className={
                    isToday
                      ? "w-6 h-6 shrink-0 rounded-full bg-accent text-white text-xs font-medium flex items-center justify-center"
                      : `w-6 h-6 shrink-0 flex items-center justify-center text-xs ${
                          inMonth ? "text-text-secondary" : "text-text-tertiary/60"
                        }`
                  }
                >
                  {day.getDate()}
                </span>
                {isToday && (
                  <span className="text-[10px] leading-none text-accent">{t("Today")}</span>
                )}
              </div>

              {Array.from({ length: lanesUsed }, (_, laneIdx) => {
                const seg = segs.find((s) => s.lane === laneIdx);
                if (!seg) return <div key={laneIdx} className="h-[18px]" />;
                const isFirstCell = seg.startDay === i;
                const isLastCell = seg.startDay + seg.dayCount - 1 === i;
                const color = calendarColor(
                  seg.event.calendar_id ? calendarById.get(seg.event.calendar_id)?.color : undefined,
                );
                return (
                  <button
                    key={laneIdx}
                    className="relative z-10 -mx-1 h-[18px] px-1.5 text-[11px] leading-[16px] truncate text-white text-left hover:scale-[1.02] transition-transform"
                    style={{
                      backgroundColor: calendarColorAlpha(color, 0.85),
                      borderLeft: `2px solid ${color}`,
                      borderRadius: `${isFirstCell ? 4 : 0}px ${isLastCell ? 4 : 0}px ${isLastCell ? 4 : 0}px ${isFirstCell ? 4 : 0}px`,
                    }}
                    onPointerDown={(e) => barPointerDown(e, seg)}
                    onPointerMove={barPointerMove}
                    onPointerUp={barPointerUp}
                    onPointerCancel={() => setBarDrag(null)}
                    onClick={(e) => barClick(e, seg.event)}
                    title={seg.event.summary ?? undefined}
                  >
                    {seg.startsBeforeGrid && isFirstCell ? "‹ " : ""}
                    {isFirstCell ? seg.event.summary : ""}
                    {seg.endsAfterGrid && isLastCell ? " ›" : ""}
                  </button>
                );
              })}

              {shownChips.map((event) => (
                <EventCard
                  key={event.id}
                  event={event}
                  calendar={event.calendar_id ? calendarById.get(event.calendar_id) : undefined}
                  onClick={onEventClick}
                />
              ))}

              {more > 0 && (
                <button
                  className="relative z-10 text-left text-[11px] text-text-tertiary hover:text-accent px-1 truncate"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDayPopover({ day, events: model.allByDay[i] ?? [], x: e.clientX, y: e.clientY });
                  }}
                >
                  {t("+{count} more", { count: more })}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {dayPopover && (
        <DayEventsPopover
          x={dayPopover.x}
          y={dayPopover.y}
          day={dayPopover.day}
          events={dayPopover.events}
          calendarById={calendarById}
          onClose={() => setDayPopover(null)}
          onEventClick={onEventClick}
        />
      )}
    </div>
  );
}
