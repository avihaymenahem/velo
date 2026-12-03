/**
 * Pure layout helpers for the calendar views. No React, no DOM — only
 * date/geometry math, so every rule the views render by is unit-testable.
 */

export interface TimedLayoutSource {
  start_time: number; // unix seconds
  end_time: number; // unix seconds
}

export interface PositionedSegment<E> {
  event: E;
  /** Seconds after local midnight this segment starts (clamped to the day). */
  startSec: number;
  /** Seconds after local midnight this segment ends (clamped to the day). */
  endSec: number;
  /** 0-based lane within the day's overlap cluster. */
  column: number;
  /** Lanes in this segment's cluster — width should be 1/columns of the day column. */
  columns: number;
}

/**
 * Lay out one day's timed events. Events keep their true start/end; events
 * that overlap in time are packed into side-by-side columns within their
 * overlap cluster (the Google Calendar "narrow columns" behaviour).
 */
export function layoutTimedEvents<E extends TimedLayoutSource>(
  events: E[],
  dayStartSec: number,
  dayEndSec: number,
): PositionedSegment<E>[] {
  const dayLength = dayEndSec - dayStartSec;
  const clamped = events
    .filter((e) => e.end_time > dayStartSec && e.start_time < dayEndSec)
    .map((e) => ({
      event: e,
      startSec: Math.max(0, e.start_time - dayStartSec),
      endSec: Math.min(dayLength, e.end_time - dayStartSec),
    }))
    .sort((a, b) => a.startSec - b.startSec || b.endSec - a.endSec);

  const result: PositionedSegment<E>[] = [];
  let cluster: { event: E; startSec: number; endSec: number; column: number }[] = [];
  let clusterEnd = 0;
  let columnEnds: number[] = [];

  const flush = () => {
    if (cluster.length === 0) return;
    const total = columnEnds.length;
    for (const item of cluster) {
      result.push({ ...item, columns: total });
    }
    cluster = [];
    columnEnds = [];
  };

  for (const item of clamped) {
    // A new cluster starts once nothing in the current one is still running.
    if (cluster.length > 0 && item.startSec >= clusterEnd) {
      flush();
      clusterEnd = 0;
    }
    let column = columnEnds.findIndex((end) => end <= item.startSec);
    if (column === -1) {
      column = columnEnds.length;
      columnEnds.push(item.endSec);
    } else {
      columnEnds[column] = item.endSec;
    }
    cluster.push({ ...item, column });
    clusterEnd = Math.max(clusterEnd, item.endSec);
  }
  flush();

  return result;
}

export interface MonthLaneSegment<E> {
  event: E;
  /** 0-based week row inside the month grid. */
  week: number;
  /** 0-based day index inside the whole grid where this segment starts. */
  startDay: number;
  /** Number of grid days this segment spans. */
  dayCount: number;
  /** Stacking lane within the week row. */
  lane: number;
  /** Event starts before the grid begins (continuation bar). */
  startsBeforeGrid: boolean;
  /** Event ends after the grid ends. */
  endsAfterGrid: boolean;
  /** First segment of this event inside the grid — the one that shows the title. */
  isFirstSegment: boolean;
}

/**
 * Lay out the month grid's spanning bars: all-day events and events that
 * cross a midnight each become lane bars, split per week row. Events that
 * live inside a single day are NOT included — they render as day chips.
 */
export function layoutMonthLanes<E extends TimedLayoutSource>(
  events: E[],
  gridStartSec: number,
  gridDayCount: number,
): MonthLaneSegment<E>[] {
  const daySec = 86400;
  const gridEndSec = gridStartSec + gridDayCount * daySec;

  interface Row {
    event: E;
    startDay: number;
    endDay: number; // inclusive
  }
  const rows: Row[] = [];

  for (const e of events) {
    if (e.end_time <= gridStartSec || e.start_time >= gridEndSec) continue;
    // -1s on the end so an event ending exactly at midnight belongs to the
    // previous day, not to an empty new one.
    const startDay = Math.max(0, Math.floor((e.start_time - gridStartSec) / daySec));
    const endDay = Math.min(
      gridDayCount - 1,
      Math.floor((e.end_time - 1 - gridStartSec) / daySec),
    );
    if (endDay < startDay) continue;
    rows.push({ event: e, startDay, endDay });
  }

  // Split into per-week segments and assign lanes inside every week row.
  const segments: MonthLaneSegment<E>[] = [];
  const weeks = Math.ceil(gridDayCount / 7);

  for (let week = 0; week < weeks; week++) {
    const weekStart = week * 7;
    const weekEnd = weekStart + 6;
    const weekRows = rows
      .filter((r) => r.startDay <= weekEnd && r.endDay >= weekStart)
      .map((r) => ({
        event: r.event,
        startDay: Math.max(weekStart, r.startDay),
        endDay: Math.min(weekEnd, r.endDay),
        gridStartDay: r.startDay,
        gridEndDay: r.endDay,
        startsBeforeGrid: r.event.start_time < gridStartSec,
        endsAfterGrid: r.event.end_time > gridEndSec,
      }))
      // Longest first, then earliest — long bars claim the top lanes.
      .sort(
        (a, b) =>
          b.endDay - b.startDay - (a.endDay - a.startDay) ||
          a.startDay - b.startDay ||
          a.event.start_time - b.event.start_time,
      );

    const laneEnds: number[] = [];
    for (const row of weekRows) {
      let lane = laneEnds.findIndex((end) => end < row.startDay);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(row.endDay);
      } else {
        laneEnds[lane] = row.endDay;
      }
      segments.push({
        event: row.event,
        week,
        startDay: row.startDay,
        dayCount: row.endDay - row.startDay + 1,
        lane,
        startsBeforeGrid: row.startsBeforeGrid,
        endsAfterGrid: row.endsAfterGrid,
        // A bar that continues from before the grid never anchors the title.
        isFirstSegment: row.gridStartDay === row.startDay && !row.startsBeforeGrid,
      });
    }
  }

  return segments;
}

/** Minutes since local midnight of `date` (fractional seconds included). */
export function minutesSinceMidnight(date: Date): number {
  return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
}

/** Snap minutes-since-midnight to a grid (default 15 minutes). */
export function snapMinutes(minutes: number, snap = 15): number {
  return Math.round(minutes / snap) * snap;
}

/** Midnight of the given date, as a new Date. */
export function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Same date shifted by `days`, time-of-day preserved. */
export function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

/** Local date key, YYYY-MM-DD. */
export function dateKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Parse YYYY-MM-DD into a local Date at midnight; null when malformed. */
export function parseDateKey(key: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isNaN(d.getTime()) ? null : d;
}

/** YYYY-MM-DDTHH:mm suitable for datetime-local inputs, in local time. */
export function toLocalDateTimeString(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dateKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** True when both dates are the same local calendar day. */
export function isSameDay(a: Date, b: Date): boolean {
  return dateKey(a) === dateKey(b);
}

/**
 * All-day events use two end conventions, and these helpers are the only place
 * they meet:
 *  - UI/draft: `endTime` is the LAST day of the range (inclusive, date-only) —
 *    that is what a date field means to a person.
 *  - Storage and the wire (RFC 5545 `DTEND`, Google `end.date`, this DB's
 *    `end_time`): the end is EXCLUSIVE — local midnight right after the last
 *    day.
 * A date-only string is always parsed as LOCAL midnight; `new Date("2026-12-01")`
 * would be UTC midnight, which shifts the day in negative UTC offsets.
 */
export function localMidnight(value: string | Date): Date {
  if (value instanceof Date) return startOfDay(value);
  return parseDateKey(value) ?? startOfDay(new Date(value));
}

/** Inclusive UI end day → exclusive stored end (local midnight, +1 day). */
export function allDayEndToExclusive(end: string | Date): Date {
  return addDays(localMidnight(end), 1);
}

/** Exclusive stored end → inclusive UI end day (local midnight, −1 day). */
export function allDayEndToInclusive(end: Date): Date {
  return addDays(localMidnight(end), -1);
}

export interface AllDayTimedSource {
  is_all_day?: number | boolean | null;
  start_time: number;
  end_time: number;
}

/**
 * Read-time repair for all-day rows whose end never got the exclusive +1:
 * older builds wrote `DTEND` on `DTSTART`'s own DATE (which RFC 5545 forbids),
 * leaving `start_time === end_time`, and such rows are dropped by
 * `layoutMonthLanes`. Read them as a one-day event instead of losing them.
 */
export function normalizeAllDayEnd<E extends AllDayTimedSource>(event: E): E {
  if (!event.is_all_day || event.end_time > event.start_time) return event;
  return { ...event, end_time: event.start_time + 86400 } as E;
}

/**
 * Human-friendly duration between two datetimes ("45 分钟", "1.5 小时").
 * Used by drag feedback and the quick-create popover.
 */
export function formatDuration(startSec: number, endSec: number): string {
  const minutes = Math.max(0, Math.round((endSec - startSec) / 60));
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = minutes / 60;
  return Number.isInteger(hours) ? `${hours} 小时` : `${hours.toFixed(1)} 小时`;
}
