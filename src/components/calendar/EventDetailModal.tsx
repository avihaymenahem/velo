import { useState } from "react";
import { MapPin, Clock, User, Pencil, Trash2, Repeat, Bell } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import type { DbCalendarEvent } from "@/services/db/calendarEvents";
import type { DbCalendar } from "@/services/db/calendars";
import { deleteEventOptimistic, updateEventOptimistic } from "@/services/calendar/calendarActions";
import type { UpdateEventInput } from "@/services/calendar/types";
import { useT, type TFunction } from "@/i18n";
import { EventForm, eventToDraft, type EventFormInput } from "./EventForm";
import { calendarColor } from "./colors";
import { isSameDay, allDayEndToInclusive } from "@/utils/calendarLayout";

interface EventDetailModalProps {
  event: DbCalendarEvent;
  calendars: DbCalendar[];
  onClose: () => void;
}

function formatDate(d: Date): string {
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function formatTime(d: Date): string {
  return `${d.getHours().toString().padStart(2, "0")}:${d
    .getMinutes()
    .toString()
    .padStart(2, "0")}`;
}

function recurrenceLabel(rrule: string, t: TFunction): string {
  const freq = /FREQ=([A-Z]+)/.exec(rrule)?.[1];
  return freq ? t(freq) : "";
}

export function EventDetailModal({ event, calendars, onClose }: EventDetailModalProps) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const calendar = calendars.find((c) => c.id === event.calendar_id);
  const color = calendarColor(calendar?.color);
  const start = new Date(event.start_time * 1000);
  const end = new Date(event.end_time * 1000);
  // Stored all-day ends are exclusive; show the last day of the range.
  const allDayEnd = allDayEndToInclusive(end);

  const attendees: string[] = (() => {
    try {
      const parsed = event.attendees_json ? (JSON.parse(event.attendees_json) as unknown) : null;
      if (Array.isArray(parsed)) {
        return parsed
          .map((a) => (typeof a === "object" && a && "email" in a ? String(a.email) : ""))
          .filter(Boolean);
      }
    } catch {
      // ignore malformed JSON
    }
    return [];
  })();

  const timeLabel = event.is_all_day
    ? isSameDay(start, allDayEnd)
      ? t("All day")
      : `${formatDate(start)} – ${formatDate(allDayEnd)} · ${t("All day")}`
    : isSameDay(start, end)
      ? `${formatDate(start)} ${formatTime(start)} – ${formatTime(end)}`
      : `${formatDate(start)} ${formatTime(start)} – ${formatDate(end)} ${formatTime(end)}`;

  const handleUpdate = async (input: EventFormInput) => {
    setBusy(true);
    const update: UpdateEventInput = {
      summary: input.summary,
      description: input.description,
      location: input.location,
      startTime: input.startTime,
      endTime: input.endTime,
      isAllDay: input.isAllDay,
      recurrence: input.recurrence,
      reminderMinutes: input.reminderMinutes,
    };
    const ok = await updateEventOptimistic(event, update);
    setBusy(false);
    if (ok) onClose();
  };

  const handleDelete = async () => {
    setBusy(true);
    const ok = await deleteEventOptimistic(event);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Modal
      isOpen={true}
      onClose={editing ? () => setEditing(false) : onClose}
      title={editing ? t("Edit Event") : t("Event Details")}
      width="w-full max-w-md"
    >
      {editing ? (
        <EventForm
          calendars={calendars}
          initial={eventToDraft(event)}
          submitLabel={t("Save")}
          busy={busy}
          onCancel={() => setEditing(false)}
          onSubmit={handleUpdate}
        />
      ) : (
        <div className="p-4 space-y-4">
          <div className="flex items-center gap-2 text-xs text-text-tertiary">
            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: color }} />
            <span>{calendar?.display_name ?? t("Calendar")}</span>
            {event.rrule && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-bg-tertiary text-text-secondary">
                <Repeat size={11} />
                {t("Repeats {freq}", { freq: recurrenceLabel(event.rrule, t) })}
              </span>
            )}
            {event.reminder_minutes !== null && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-bg-tertiary text-text-secondary">
                <Bell size={11} />
                {t("{n} minutes before", { n: event.reminder_minutes })}
              </span>
            )}
          </div>

          <div>
            <h3 className="text-base font-medium text-text-primary">{event.summary}</h3>
            <div className="mt-2 flex items-center gap-2 text-sm text-text-secondary">
              <Clock size={14} className="text-text-tertiary shrink-0" />
              {timeLabel}
            </div>
            {event.location && (
              <div className="mt-1.5 flex items-center gap-2 text-sm text-text-secondary">
                <MapPin size={14} className="text-text-tertiary shrink-0" />
                {event.location}
              </div>
            )}
            {attendees.length > 0 && (
              <div className="mt-1.5 flex items-start gap-2 text-sm text-text-secondary">
                <User size={14} className="text-text-tertiary shrink-0 mt-0.5" />
                <div className="flex flex-wrap gap-1">
                  {attendees.map((email) => (
                    <span
                      key={email}
                      className="px-1.5 py-0.5 rounded bg-bg-tertiary text-xs text-text-secondary"
                    >
                      {email}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {event.description && (
            <div className="text-sm text-text-secondary whitespace-pre-wrap border-t border-border-secondary pt-3">
              {event.description}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-border-secondary">
            {confirmDelete ? (
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="md" onClick={() => setConfirmDelete(false)} disabled={busy}>
                  {t("Cancel")}
                </Button>
                <Button
                  variant="danger"
                  size="md"
                  onClick={handleDelete}
                  disabled={busy}
                >
                  {t("Confirm delete")}
                </Button>
              </div>
            ) : (
              <Button
                variant="secondary"
                size="md"
                onClick={() => setConfirmDelete(true)}
                disabled={busy}
                icon={<Trash2 size={14} />}
              >
                {t("Delete")}
              </Button>
            )}
            <div className="flex items-center gap-2">
              <Button variant="primary" size="md" onClick={() => setEditing(true)} icon={<Pencil size={14} />}>
                {t("Edit")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
