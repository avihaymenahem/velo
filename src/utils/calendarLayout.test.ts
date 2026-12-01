import { describe, it, expect } from "vitest";
import {
  layoutTimedEvents,
  layoutMonthLanes,
  snapMinutes,
  parseDateKey,
  dateKey,
  startOfDay,
  addDays,
  formatDuration,
  allDayEndToExclusive,
  allDayEndToInclusive,
  normalizeAllDayEnd,
} from "./calendarLayout";

const DAY = 86400;
const midnight = (iso: string) => Math.floor(new Date(`${iso}T00:00:00`).getTime() / 1000);

describe("layoutTimedEvents", () => {
  const dayStart = midnight("2026-11-30");
  const dayEnd = dayStart + DAY;

  it("places non-overlapping events in one column", () => {
    const laid = layoutTimedEvents(
      [
        { start_time: dayStart + 9 * 3600, end_time: dayStart + 10 * 3600 },
        { start_time: dayStart + 14 * 3600, end_time: dayStart + 15 * 3600 },
      ],
      dayStart,
      dayEnd,
    );
    expect(laid).toHaveLength(2);
    expect(laid[0]!.column).toBe(0);
    expect(laid[1]!.column).toBe(0);
    expect(laid[0]!.columns).toBe(1);
  });

  it("packs overlapping events side by side", () => {
    const laid = layoutTimedEvents(
      [
        { start_time: dayStart + 9 * 3600, end_time: dayStart + 11 * 3600 }, // 9-11
        { start_time: dayStart + 10 * 3600 + 1800, end_time: dayStart + 11 * 3600 + 900 }, // 10:30-11:15
      ],
      dayStart,
      dayEnd,
    );
    expect(laid).toHaveLength(2);
    expect(laid[0]!.column).toBe(0);
    expect(laid[1]!.column).toBe(1);
    // Both belong to a 2-column cluster.
    expect(laid[0]!.columns).toBe(2);
    expect(laid[1]!.columns).toBe(2);
  });

  it("reuses a column after its event ends", () => {
    const laid = layoutTimedEvents(
      [
        { start_time: dayStart + 9 * 3600, end_time: dayStart + 10 * 3600 }, // 9-10
        { start_time: dayStart + 10 * 3600, end_time: dayStart + 11 * 3600 }, // 10-11 touches, no overlap
      ],
      dayStart,
      dayEnd,
    );
    expect(laid[0]!.column).toBe(0);
    expect(laid[1]!.column).toBe(0);
  });

  it("starts a new cluster when the previous one drained", () => {
    const laid = layoutTimedEvents(
      [
        { start_time: dayStart + 9 * 3600, end_time: dayStart + 10 * 3600 },
        { start_time: dayStart + 10 * 3600, end_time: dayStart + 10 * 3600 + 1800 },
        { start_time: dayStart + 14 * 3600, end_time: dayStart + 15 * 3600 },
      ],
      dayStart,
      dayEnd,
    );
    expect(laid[1]!.column).toBe(0);
    expect(laid[2]!.columns).toBe(1);
  });

  it("clamps events that spill across midnight", () => {
    const laid = layoutTimedEvents(
      [{ start_time: dayEnd - 3600, end_time: dayEnd + 3600 }],
      dayStart,
      dayEnd,
    );
    expect(laid).toHaveLength(1);
    expect(laid[0]!.startSec).toBe(23 * 3600);
    expect(laid[0]!.endSec).toBe(DAY);
  });

  it("drops events outside the day", () => {
    const laid = layoutTimedEvents(
      [{ start_time: dayStart - 7200, end_time: dayStart - 3600 }],
      dayStart,
      dayEnd,
    );
    expect(laid).toHaveLength(0);
  });

  it("keeps true start/end so one block renders per event with real height", () => {
    const laid = layoutTimedEvents(
      [{ start_time: dayStart + 10 * 3600, end_time: dayStart + 12 * 3600 }],
      dayStart,
      dayEnd,
    );
    expect(laid).toHaveLength(1);
    expect(laid[0]!.endSec - laid[0]!.startSec).toBe(2 * 3600);
  });
});

describe("layoutMonthLanes", () => {
  const gridStart = midnight("2026-11-01"); // a Sunday

  it("splits a multi-day event into per-week segments", () => {
    // Nov 1 (grid day 0) through Nov 12 midnight → days 0-10, 11 days across weeks 0 and 1.
    const laid = layoutMonthLanes(
      [{ start_time: gridStart, end_time: gridStart + 11 * DAY }],
      gridStart,
      35,
    );
    expect(laid).toHaveLength(2);
    expect(laid[0]!.week).toBe(0);
    expect(laid[0]!.dayCount).toBe(7);
    expect(laid[1]!.week).toBe(1);
    expect(laid[1]!.startDay).toBe(7);
    expect(laid[1]!.dayCount).toBe(4);
    expect(laid[0]!.isFirstSegment).toBe(true);
    expect(laid[1]!.isFirstSegment).toBe(false);
  });

  it("stacks overlapping bars in different lanes", () => {
    const laid = layoutMonthLanes(
      [
        { start_time: gridStart, end_time: gridStart + 3 * DAY }, // days 0-2
        { start_time: gridStart + DAY, end_time: gridStart + 4 * DAY }, // days 1-3
      ],
      gridStart,
      35,
    );
    expect(laid).toHaveLength(2);
    const lanes = laid.map((s) => s.lane).sort();
    expect(lanes).toEqual([0, 1]);
  });

  it("puts two disjoint bars in the same lane", () => {
    const laid = layoutMonthLanes(
      [
        { start_time: gridStart, end_time: gridStart + DAY },
        { start_time: gridStart + 2 * DAY, end_time: gridStart + 3 * DAY },
      ],
      gridStart,
      35,
    );
    expect(laid.map((s) => s.lane)).toEqual([0, 0]);
  });

  it("marks continuation bars at the grid edges", () => {
    const laid = layoutMonthLanes(
      [{ start_time: gridStart - DAY, end_time: gridStart + 2 * DAY }],
      gridStart,
      35,
    );
    expect(laid).toHaveLength(1);
    expect(laid[0]!.startsBeforeGrid).toBe(true);
    expect(laid[0]!.isFirstSegment).toBe(false);
  });

  it("keeps an event ending at midnight on its last real day", () => {
    // Ends exactly at midnight of day 1 → belongs to day 0 only.
    const laid = layoutMonthLanes(
      [{ start_time: gridStart, end_time: gridStart + DAY }],
      gridStart,
      35,
    );
    expect(laid).toHaveLength(1);
    expect(laid[0]!.dayCount).toBe(1);
  });
});

describe("time helpers", () => {
  it("snaps to the 15 minute grid", () => {
    expect(snapMinutes(7)).toBe(0);
    expect(snapMinutes(8)).toBe(15);
    expect(snapMinutes(53)).toBe(60);
    expect(snapMinutes(45, 30)).toBe(60);
  });

  it("round-trips date keys", () => {
    const d = new Date(2026, 10, 30, 14, 5);
    expect(dateKey(d)).toBe("2026-11-30");
    expect(parseDateKey("2026-11-30")!.getTime()).toBe(
      new Date(2026, 10, 30).getTime(),
    );
    expect(parseDateKey("not-a-date")).toBeNull();
  });

  it("startOfDay strips time", () => {
    const d = startOfDay(new Date(2026, 10, 30, 23, 59));
    expect(d.getHours()).toBe(0);
  });

  it("addDays crosses month boundaries", () => {
    expect(dateKey(addDays(new Date(2026, 10, 30), 2))).toBe("2026-12-02");
  });

  it("formats durations", () => {
    expect(formatDuration(0, 45 * 60)).toBe("45 分钟");
    expect(formatDuration(0, 2 * 3600)).toBe("2 小时");
    expect(formatDuration(0, 90 * 60)).toBe("1.5 小时");
  });
});

describe("all-day end helpers", () => {
  it("converts the inclusive last day to an exclusive end", () => {
    const exclusive = allDayEndToExclusive("2026-12-02");
    expect(exclusive).toEqual(new Date(2026, 11, 3));
  });

  it("converts a stored exclusive end back to the inclusive last day", () => {
    const inclusive = allDayEndToInclusive(new Date(2026, 11, 3));
    expect(dateKey(inclusive)).toBe("2026-12-02");
  });

  it("normalizes a corrupted all-day row (end == start) to one day", () => {
    const start = midnight("2026-11-30");
    const normalized = normalizeAllDayEnd({
      is_all_day: 1,
      start_time: start,
      end_time: start,
    });

    expect(normalized.end_time).toBe(start + DAY);
  });

  it("leaves healthy rows untouched", () => {
    const start = midnight("2026-12-01");
    const end = midnight("2026-12-03");
    const event = { is_all_day: 1, start_time: start, end_time: end };

    expect(normalizeAllDayEnd(event)).toBe(event);

    const timed = { is_all_day: 0, start_time: start, end_time: start };
    expect(normalizeAllDayEnd(timed)).toBe(timed);
  });
});
