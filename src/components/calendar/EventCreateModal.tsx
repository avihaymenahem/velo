import { useState, useCallback } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { TextField } from "@/components/ui/TextField";
import type { DbCalendar } from "@/services/db/calendars";
import { useT } from "@/i18n";

interface EventCreateModalProps {
  calendars?: DbCalendar[];
  /** Calendar new events go to, when the user has picked one on the calendar page. */
  defaultCalendarId?: string;
  /** Account email per account id, to label calendars that share a name. */
  accountEmails?: Map<string, string>;
  onClose: () => void;
  onCreate: (event: {
    summary: string;
    description: string;
    location: string;
    startTime: string;
    endTime: string;
    calendarId?: string;
  }) => void;
}

export function EventCreateModal({
  calendars,
  defaultCalendarId,
  accountEmails,
  onClose,
  onCreate,
}: EventCreateModalProps) {
  const t = useT();
  const [summary, setSummary] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [startTime, setStartTime] = useState(getDefaultStart());
  const [endTime, setEndTime] = useState(getDefaultEnd());
  const [calendarId, setCalendarId] = useState<string>(
    defaultCalendarId ??
      calendars?.find((c) => c.is_primary)?.id ??
      calendars?.[0]?.id ??
      "",
  );

  const handleSubmit = useCallback((e: React.FormEvent) => {
    e.preventDefault();
    if (!summary.trim()) return;
    onCreate({
      summary: summary.trim(),
      description,
      location,
      startTime,
      endTime,
      calendarId: calendarId || undefined,
    });
  }, [summary, description, location, startTime, endTime, calendarId, onCreate]);

  return (
    <Modal isOpen={true} onClose={onClose} title={t("Create Event")} width="w-full max-w-md">
      <form onSubmit={handleSubmit} className="p-4 space-y-3">
        <TextField
          label={t("Title")}
          type="text"
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder={t("Event title")}
          autoFocus
        />

        {calendars && calendars.length > 1 && (
          <div>
            <label className="text-xs text-text-secondary block mb-1">{t("Calendar")}</label>
            <select
              value={calendarId}
              onChange={(e) => setCalendarId(e.target.value)}
              className="w-full px-3 py-1.5 bg-bg-tertiary border border-border-primary rounded text-sm text-text-primary outline-none focus:border-accent"
            >
              {Array.from(groupByAccount(calendars)).map(([accountId, rows]) => (
                <optgroup
                  key={accountId}
                  label={accountEmails?.get(accountId) ?? accountId.slice(0, 8)}
                >
                  {rows.map((cal) => (
                    <option key={cal.id} value={cal.id}>
                      {cal.display_name ?? t("Calendar")}
                      {cal.is_primary ? t(" (Primary)") : ""}
                      {cal.id === defaultCalendarId ? t(" · default") : ""}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <TextField
            label={t("Start")}
            type="datetime-local"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
          />
          <TextField
            label={t("End")}
            type="datetime-local"
            value={endTime}
            onChange={(e) => setEndTime(e.target.value)}
          />
        </div>

        <TextField
          label={t("Location")}
          type="text"
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          placeholder={t("Add location")}
        />

        <div>
          <label className="text-xs text-text-secondary block mb-1">{t("Description")}</label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t("Add description")}
            rows={3}
            className="w-full px-3 py-1.5 bg-bg-tertiary border border-border-primary rounded text-sm text-text-primary outline-none focus:border-accent resize-none"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={onClose}
          >
            {t("Cancel")}
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="md"
            disabled={!summary.trim()}
          >
            {t("Create")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function groupByAccount(calendars: DbCalendar[]): Map<string, DbCalendar[]> {
  const groups = new Map<string, DbCalendar[]>();
  for (const calendar of calendars) {
    const rows = groups.get(calendar.account_id);
    if (rows) rows.push(calendar);
    else groups.set(calendar.account_id, [calendar]);
  }
  return groups;
}

function getDefaultStart(): string {
  const now = new Date();
  now.setMinutes(0, 0, 0);
  now.setHours(now.getHours() + 1);
  return toLocalISOString(now);
}

function getDefaultEnd(): string {
  const now = new Date();
  now.setMinutes(0, 0, 0);
  now.setHours(now.getHours() + 2);
  return toLocalISOString(now);
}

function toLocalISOString(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
