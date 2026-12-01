import { useEffect, useRef, useState } from "react";
import type { DbCalendar } from "@/services/db/calendars";
import type { DbCalendarEvent } from "@/services/db/calendarEvents";
import type { QuickCreateInput } from "@/stores/calendarStore";
import {
  layoutTimedEvents,
  layoutMonthLanes,
  minutesSinceMidnight,
  snapMinutes,
  addDays,
  dateKey,
  startOfDay,
} from "@/utils/calendarLayout";
import { calendarColor, calendarColorAlpha } from "./colors";
import { useT } from "@/i18n";

const HOUR_HEIGHT = 48;
const SNAP_MINUTES = 15;
const GUTTER = "4rem";
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export interface TimeGridProps {
  /** 1 day for day view, 7 for week view. */
  days: Date[];
  events: DbCalendarEvent[];
  calendarById: Map<string, DbCalendar>;
  onEventClick: (event: DbCalendarEvent) => void;
  onQuickCreate: (req: QuickCreateInput) => void;
  /** Commit a drag move / resize. */
  onMove: (event: DbCalendarEvent, newStart: Date, newEnd: Date) => void;
  /** Click on a day header (week view) — switch to that day. */
  onDayClick?: (day: Date) => void;
}

type DragState =
  | { kind: "create"; dayIndex: number; anchorMin: number; currentMin: number }
  | { kind: "createAllDay"; anchorDay: number; currentDay: number }
  | {
      kind: "move";
      event: DbCalendarEvent;
      grabMin: number;
      dayIndex: number;
      startMin: number;
      endMin: number;
    }
  | { kind: "resize"; event: DbCalendarEvent; dayIndex: number; startMin: number; endMin: number };

export function TimeGrid({
  days,
  events,
  calendarById,
  onEventClick,
  onQuickCreate,
  onMove,
  onDayClick,
}: TimeGridProps) {
  const t = useT();
  const scrollRef = useRef<HTMLDivElement>(null);
  const columnsRef = useRef<HTMLDivElement>(null);
  const allDayRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickRef = useRef(false);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [nowMin, setNowMin] = useState(() => minutesSinceMidnight(new Date()));

  // now-line heartbeat
  useEffect(() => {
    const id = setInterval(
      () => setNowMin(minutesSinceMidnight(new Date())),
      30_000,
    );
    return () => clearInterval(id);
  }, []);

  // auto-scroll near the current time on mount
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const target = nowMin > 90 ? nowMin - 60 : 8 * 60;
    el.scrollTop = Math.max(0, (target / 60) * HOUR_HEIGHT - 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const timed = events.filter((e) => !e.is_all_day);
  const allDay = events.filter((e) => e.is_all_day);
  const todayIndex = days.findIndex(
    (d) => d.toDateString() === new Date().toDateString(),
  );

  // ---- coordinates -----------------------------------------------------

  const pointerToLocal = (e: React.PointerEvent) => {
    const el = columnsRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const colWidth = rect.width / days.length;
    const dayIndex = Math.max(
      0,
      Math.min(days.length - 1, Math.floor((e.clientX - rect.left) / colWidth)),
    );
    const minutes = snapMinutes(
      Math.max(0, Math.min(24 * 60, ((e.clientY - rect.top) / HOUR_HEIGHT) * 60)),
      SNAP_MINUTES,
    );
    return { dayIndex, minutes };
  };

  // ---- create drag (empty space) ----------------------------------------

  const gridPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const local = pointerToLocal(e);
    if (!local) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: "create",
      dayIndex: local.dayIndex,
      anchorMin: local.minutes,
      currentMin: local.minutes,
    };
    setDragState({ ...dragRef.current });
  };

  const gridPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current || dragRef.current.kind !== "create") return;
    const local = pointerToLocal(e);
    if (!local) return;
    dragRef.current = { ...dragRef.current, currentMin: local.minutes };
    setDragState({ ...dragRef.current });
  };

  const gridPointerUp = (e: React.PointerEvent) => {
    const state = dragRef.current;
    dragRef.current = null;
    setDragState(null);
    if (!state || state.kind !== "create") return;
    const from = Math.min(state.anchorMin, state.currentMin);
    const to = Math.max(state.anchorMin, state.currentMin);
    const day = days[state.dayIndex];
    if (!day) return;
    onQuickCreate({
      dateKey: dateKey(day),
      startSec: from * 60,
      endSec: (from === to ? from + 60 : to) * 60,
      isAllDay: false,
      x: e.clientX,
      y: e.clientY,
    });
  };

  // ---- move / resize (event blocks) --------------------------------------

  const eventPointerDown = (
    e: React.PointerEvent,
    event: DbCalendarEvent,
    mode: "move" | "resize",
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    suppressClickRef.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
    const dayIndex = Math.max(
      0,
      days.findIndex(
        (d) =>
          event.start_time * 1000 >= startOfDay(d).getTime() &&
          event.start_time * 1000 < startOfDay(addDays(d, 1)).getTime(),
      ),
    );
    const startMin = Math.round((event.start_time % 86400) / 60);
    const endMin = Math.max(
      startMin + SNAP_MINUTES,
      Math.round((event.end_time % 86400) / 60),
    );
    const local = pointerToLocal(e);
    if (mode === "move" && local) {
      dragRef.current = {
        kind: "move",
        event,
        grabMin: local.minutes,
        dayIndex,
        startMin,
        endMin,
      };
    } else {
      dragRef.current = { kind: "resize", event, dayIndex, startMin, endMin };
    }
    setDragState({ ...dragRef.current });
  };

  const eventPointerMove = (e: React.PointerEvent) => {
    const state = dragRef.current;
    if (!state || state.kind === "create" || state.kind === "createAllDay") return;
    const local = pointerToLocal(e);
    if (!local) return;
    let next: DragState;
    if (state.kind === "move") {
      const duration = state.endMin - state.startMin;
      const grabOffset = state.grabMin - state.startMin;
      const newStart = Math.max(
        0,
        Math.min(24 * 60 - duration, local.minutes - grabOffset),
      );
      next = {
        ...state,
        dayIndex: local.dayIndex,
        startMin: newStart,
        endMin: newStart + duration,
      };
    } else {
      next = {
        ...state,
        endMin: Math.max(state.startMin + SNAP_MINUTES, local.minutes),
      };
    }
    dragRef.current = next;
    setDragState({ ...next });
  };

  const eventPointerUp = () => {
    const state = dragRef.current;
    dragRef.current = null;
    setDragState(null);
    if (!state || state.kind === "create" || state.kind === "createAllDay") return;
    const day = days[state.dayIndex];
    if (!day) return;
    const base = startOfDay(day);
    const newStart = new Date(base.getTime() + state.startMin * 60_000);
    const newEnd = new Date(base.getTime() + state.endMin * 60_000);
    if (
      newStart.getTime() !== state.event.start_time * 1000 ||
      newEnd.getTime() !== state.event.end_time * 1000
    ) {
      suppressClickRef.current = true;
      onMove(state.event, newStart, newEnd);
    }
  };

  const dragCancel = () => {
    dragRef.current = null;
    setDragState(null);
  };

  // ---- all-day row --------------------------------------------------------

  const allDayIndexFromEvent = (e: React.PointerEvent) => {
    const el = allDayRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return Math.max(
      0,
      Math.min(
        days.length - 1,
        Math.floor((e.clientX - rect.left) / (rect.width / days.length)),
      ),
    );
  };

  const allDayPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const dayIndex = allDayIndexFromEvent(e);
    if (dayIndex === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { kind: "createAllDay", anchorDay: dayIndex, currentDay: dayIndex };
    setDragState({ ...dragRef.current });
  };

  const allDayPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current || dragRef.current.kind !== "createAllDay") return;
    const dayIndex = allDayIndexFromEvent(e);
    if (dayIndex === null) return;
    dragRef.current = { ...dragRef.current, currentDay: dayIndex };
    setDragState({ ...dragRef.current });
  };

  const allDayPointerUp = (e: React.PointerEvent) => {
    const state = dragRef.current;
    dragRef.current = null;
    setDragState(null);
    if (!state || state.kind !== "createAllDay") return;
    const from = Math.min(state.anchorDay, state.currentDay);
    const to = Math.max(state.anchorDay, state.currentDay);
    const start = days[from];
    const endDay = days[to];
    if (!start || !endDay) return;
    const end = addDays(endDay, 1);
    onQuickCreate({
      dateKey: dateKey(start),
      startSec: 0,
      endSec: (end.getTime() - start.getTime()) / 1000,
      isAllDay: true,
      x: e.clientX,
      y: e.clientY,
    });
  };

  // ---- derived render state ------------------------------------------------

  const firstDay = days[0];
  const weekStartSec = firstDay ? startOfDay(firstDay).getTime() / 1000 : 0;
  const lanes = layoutMonthLanes(allDay, weekStartSec, days.length);
  const laneCount = lanes.reduce((max, l) => Math.max(max, l.lane + 1), 0);

  const createGhost =
    dragState?.kind === "create" && dragState.anchorMin !== dragState.currentMin
      ? dragState
      : null;
  const allDayGhost =
    dragState?.kind === "createAllDay" ? dragState : null;
  const moveState =
    dragState?.kind === "move" || dragState?.kind === "resize" ? dragState : null;

  const formatHour = (h: number) => {
    const n = h % 12 === 0 ? 12 : h % 12;
    return t(`${n}${h < 12 ? "am" : "pm"}`);
  };

  const dragTimeLabel = () => {
    if (!dragState) return null;
    if (dragState.kind === "create") {
      const from = Math.min(dragState.anchorMin, dragState.currentMin);
      const to = Math.max(dragState.anchorMin, dragState.currentMin);
      return `${fmtMinutes(from)} – ${fmtMinutes(from === to ? from + 60 : to)}`;
    }
    if (dragState.kind === "move" || dragState.kind === "resize") {
      return `${fmtMinutes(dragState.startMin)} – ${fmtMinutes(dragState.endMin)}`;
    }
    return null;
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* day headers */}
      <div
        className="flex items-end border-b border-border-primary"
        style={{ paddingLeft: GUTTER }}
      >
        {days.map((d, i) => {
          const isToday = d.toDateString() === new Date().toDateString();
          const dayName = DAY_NAMES[d.getDay()];
          return (
            <button
              key={i}
              type="button"
              onClick={() => onDayClick?.(d)}
              className="flex-1 flex flex-col items-center gap-0.5 py-1 rounded hover:bg-bg-hover"
            >
              <span className="text-xs text-text-secondary">
                {dayName ? t(dayName) : ""}
              </span>
              <span
                className={
                  isToday
                    ? "w-6 h-6 flex items-center justify-center rounded-full bg-accent text-white text-sm font-semibold"
                    : "text-sm text-text-primary"
                }
              >
                {d.getDate()}
              </span>
            </button>
          );
        })}
      </div>

      {/* all-day row */}
      <div className="flex border-b border-border-primary">
        <div
          className="shrink-0 flex items-center justify-center text-[10px] text-text-tertiary"
          style={{ width: GUTTER }}
        >
          {t("All day")}
        </div>
        <div
          ref={allDayRef}
          className="relative flex-1 select-none"
          style={{ height: Math.max(laneCount, 1) * 26 + 6 }}
          onPointerDown={allDayPointerDown}
          onPointerMove={allDayPointerMove}
          onPointerUp={allDayPointerUp}
          onPointerCancel={dragCancel}
        >
          {days.map((_, i) => (
            <div
              key={i}
              className="absolute top-0 bottom-0 border-l border-border-secondary"
              style={{
                left: `${(i / days.length) * 100}%`,
                width: `${100 / days.length}%`,
              }}
            />
          ))}
          {lanes.map((seg) => {
            const cal = calendarById.get(seg.event.calendar_id ?? "");
            const color = calendarColor(cal?.color);
            return (
              <button
                key={seg.event.id}
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => onEventClick(seg.event)}
                className="absolute rounded-sm text-left text-xs px-1.5 py-0.5 truncate cursor-pointer hover:brightness-95"
                style={{
                  left: `calc(${(seg.startDay / days.length) * 100}% + 2px)`,
                  width: `calc(${(seg.dayCount / days.length) * 100}% - 4px)`,
                  top: seg.lane * 26,
                  height: 22,
                  backgroundColor: calendarColorAlpha(cal?.color, 0.85),
                  color: "#fff",
                  borderLeft: `2px solid ${color}`,
                }}
              >
                {seg.event.summary}
              </button>
            );
          })}
          {allDayGhost && (
            <div
              className="absolute rounded-sm border-2 border-dashed border-accent bg-accent/10 pointer-events-none"
              style={{
                left: `calc(${(Math.min(allDayGhost.anchorDay, allDayGhost.currentDay) / days.length) * 100}% + 2px)`,
                width: `calc(${((Math.abs(allDayGhost.currentDay - allDayGhost.anchorDay) + 1) / days.length) * 100}% - 4px)`,
                top: 2,
                height: 22,
              }}
            />
          )}
        </div>
      </div>

      {/* scrollable time grid */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto min-h-0">
        <div className="relative" style={{ height: 24 * HOUR_HEIGHT }}>
          {/* hour lines */}
          {Array.from({ length: 24 }, (_, h) => (
            <div
              key={`line-${h}`}
              className="absolute border-t border-border-secondary pointer-events-none"
              style={{ left: GUTTER, right: 0, top: h * HOUR_HEIGHT }}
            />
          ))}
          {/* gutter labels */}
          {Array.from({ length: 24 }, (_, h) => (
            <div
              key={`label-${h}`}
              className="absolute text-[10px] text-text-tertiary -translate-y-1/2 pointer-events-none"
              style={{
                left: 0,
                width: GUTTER,
                top: h * HOUR_HEIGHT,
                textAlign: "center",
              }}
            >
              {h > 0 ? formatHour(h) : ""}
            </div>
          ))}
          {/* now line */}
          {todayIndex >= 0 && (
            <div
              className="absolute flex items-center pointer-events-none"
              style={{ left: GUTTER, right: 0, top: (nowMin / 60) * HOUR_HEIGHT }}
            >
              <div className="flex-1 h-px bg-red-500" />
              <span className="text-[10px] text-red-500 bg-bg-primary px-1 rounded-sm -mt-3">
                {fmtMinutes(nowMin)}
              </span>
            </div>
          )}
          {/* day columns */}
          <div
            ref={columnsRef}
            className="absolute top-0 bottom-0 flex cursor-pointer"
            style={{ left: GUTTER, right: 0 }}
            onPointerDown={gridPointerDown}
            onPointerMove={gridPointerMove}
            onPointerUp={gridPointerUp}
            onPointerCancel={dragCancel}
          >
            {days.map((d, i) => {
              const dayStart = startOfDay(d).getTime() / 1000;
              const positioned = layoutTimedEvents(timed, dayStart, dayStart + 86400);
              return (
                <div
                  key={i}
                  className="flex-1 relative border-l border-border-secondary"
                >
                  {/* create ghost */}
                  {createGhost && createGhost.dayIndex === i && (
                    <div
                      className="absolute left-0 right-0 rounded-sm border-2 border-dashed border-accent bg-accent/10 pointer-events-none z-10"
                      style={{
                        top:
                          (Math.min(createGhost.anchorMin, createGhost.currentMin) /
                            60) *
                          HOUR_HEIGHT,
                        height:
                          ((Math.max(
                            Math.abs(createGhost.currentMin - createGhost.anchorMin),
                            15,
                          ) /
                            60) *
                            HOUR_HEIGHT),
                      }}
                    />
                  )}
                  {positioned.map((seg) => {
                    const isDragging =
                      moveState && moveState.event.id === seg.event.id;
                    if (isDragging) return null;
                    return (
                      <TimedEventBlock
                        key={seg.event.id}
                        seg={seg}
                        calendar={calendarById.get(seg.event.calendar_id ?? "")}
                        onPointerDown={eventPointerDown}
                        onPointerMove={eventPointerMove}
                        onPointerUp={eventPointerUp}
                        onPointerCancel={dragCancel}
                        onClick={(event) => {
                          if (suppressClickRef.current) {
                            suppressClickRef.current = false;
                            return;
                          }
                          onEventClick(event);
                        }}
                      />
                    );
                  })}
                  {/* move / resize ghost */}
                  {moveState && moveState.dayIndex === i && (
                    <div
                      className="absolute left-0 right-0 rounded-sm overflow-hidden opacity-80 pointer-events-none z-10"
                      style={{
                        top: (moveState.startMin / 60) * HOUR_HEIGHT,
                        height: Math.max(
                          ((moveState.endMin - moveState.startMin) / 60) * HOUR_HEIGHT,
                          16,
                        ),
                        backgroundColor: calendarColorAlpha(
                          calendarById.get(moveState.event.calendar_id ?? "")?.color,
                          0.2,
                        ),
                        borderLeft: `3px solid ${calendarColor(
                          calendarById.get(moveState.event.calendar_id ?? "")?.color,
                        )}`,
                      }}
                    >
                      <div className="text-[11px] font-medium px-1 truncate" style={{ color: calendarColor(calendarById.get(moveState.event.calendar_id ?? "")?.color) }}>
                        {moveState.event.summary}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* drag time label */}
      {dragState && (dragState.kind === "create" || dragState.kind === "move" || dragState.kind === "resize") && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-text-primary text-bg-primary text-xs px-2 py-1 rounded-md shadow-lg pointer-events-none">
          {dragTimeLabel()}
        </div>
      )}
    </div>
  );
}

interface TimedEventBlockProps {
  seg: {
    event: DbCalendarEvent;
    startSec: number;
    endSec: number;
    column: number;
    columns: number;
  };
  calendar?: DbCalendar;
  onPointerDown: (
    e: React.PointerEvent,
    event: DbCalendarEvent,
    mode: "move" | "resize",
  ) => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  onClick: (event: DbCalendarEvent) => void;
}

function TimedEventBlock({
  seg,
  calendar,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onClick,
}: TimedEventBlockProps) {
  const t = useT();
  const height = Math.max(((seg.endSec - seg.startSec) / 3600) * HOUR_HEIGHT, 16);
  const widthPct = 100 / seg.columns;
  const color = calendarColor(calendar?.color);
  const showTime = height >= 30;
  const isDragHandle = height >= 24;
  return (
    <div
      role="button"
      tabIndex={0}
      className="absolute rounded-sm overflow-hidden cursor-pointer select-none group"
      style={{
        top: (seg.startSec / 3600) * HOUR_HEIGHT,
        height,
        left: `calc(${seg.column * widthPct}% + 1px)`,
        width: `calc(${widthPct}% - 2px)`,
        backgroundColor: calendarColorAlpha(calendar?.color, 0.12),
        borderLeft: `2px solid ${color}`,
      }}
      onPointerDown={(e) => onPointerDown(e, seg.event, "move")}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onClick={() => onClick(seg.event)}
      onKeyDown={(e) => {
        if (e.key === "Enter") onClick(seg.event);
      }}
    >
      <div className="px-1 py-0.5 h-full flex flex-col">
        {showTime && (
          <span
            className="text-[10px] leading-tight truncate"
            style={{ color }}
          >
            {fmtMinutes(Math.round(seg.startSec / 60))}
            {seg.event.is_all_day ? ` · ${t("All day")}` : ""}
          </span>
        )}
        <span
          className="text-[11px] font-medium leading-tight truncate"
          style={{ color }}
        >
          {seg.event.summary}
        </span>
      </div>
      {isDragHandle && (
        <div
          className="absolute left-0 right-0 bottom-0 h-1.5 cursor-ns-resize opacity-0 group-hover:opacity-100"
          style={{ backgroundColor: color }}
          onPointerDown={(e) => onPointerDown(e, seg.event, "resize")}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
        />
      )}
    </div>
  );
}

function fmtMinutes(min: number): string {
  const m = Math.max(0, Math.min(24 * 60, min));
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(h).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}
