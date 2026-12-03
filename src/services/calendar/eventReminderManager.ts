import { getEventsWithRemindersInRange } from "@/services/db/calendarEvents";
import { notifyEventReminder } from "@/services/notifications/notificationManager";

/**
 * Background checker that fires OS notifications for upcoming calendar
 * events with a reminderMinutes value. Same 60s-interval pattern as the
 * snooze / scheduled-send checkers.
 */

let intervalId: number | null = null;
const notified = new Set<string>();

/** Look-ahead window per check (15 min) — events further out are picked up on a later tick. */
const LOOK_AHEAD_SEC = 15 * 60;

function timeLabel(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

async function checkReminders(): Promise<void> {
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const events = await getEventsWithRemindersInRange(nowSec, nowSec + LOOK_AHEAD_SEC);

  for (const ev of events) {
    const key = `${ev.id}:${ev.start_time}`;
    if (notified.has(key)) continue;

    const reminderSec = (ev.reminder_minutes ?? 0) * 60;
    const dueAtMs = (ev.start_time - reminderSec) * 1000;

    if (nowMs >= ev.start_time * 1000) {
      // Event already started/ended — never notify, just mark as seen
      notified.add(key);
    } else if (dueAtMs <= nowMs) {
      notifyEventReminder(ev.summary || "", timeLabel(new Date(ev.start_time * 1000)));
      notified.add(key);
    }
  }

  // Keep the set bounded
  if (notified.size > 1000) notified.clear();
}

export function startEventReminderChecker(): void {
  if (intervalId !== null) return;
  void checkReminders().catch((err) => console.warn("Event reminder check failed:", err));
  intervalId = window.setInterval(() => {
    void checkReminders().catch((err) => console.warn("Event reminder check failed:", err));
  }, 60_000);
}

export function stopEventReminderChecker(): void {
  if (intervalId !== null) {
    window.clearInterval(intervalId);
    intervalId = null;
  }
}
