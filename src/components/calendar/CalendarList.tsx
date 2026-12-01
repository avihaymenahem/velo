import { useMemo } from "react";
import type { DbCalendar } from "@/services/db/calendars";
import { useT } from "@/i18n";
import { Trash2 } from "lucide-react";

interface CalendarListProps {
  calendars: DbCalendar[];
  /** account id → the address shown as the group heading */
  accountEmails: Map<string, string>;
  defaultCalendarId: string;
  onSetDefault: (calendarId: string) => void;
  onVisibilityChange: (calendarId: string, visible: boolean) => void;
  /** Omit to hide the per-calendar delete action (e.g. in settings). */
  onDeleteCalendar?: (calendar: DbCalendar) => void;
}

export function CalendarList({
  calendars,
  accountEmails,
  defaultCalendarId,
  onSetDefault,
  onVisibilityChange,
  onDeleteCalendar,
}: CalendarListProps) {
  const t = useT();

  const groups = useMemo(() => {
    const byAccount = new Map<string, DbCalendar[]>();
    for (const calendar of calendars) {
      const list = byAccount.get(calendar.account_id);
      if (list) list.push(calendar);
      else byAccount.set(calendar.account_id, [calendar]);
    }
    return Array.from(byAccount.entries());
  }, [calendars]);

  return (
    <div className="w-56 border-r border-border-primary p-3 overflow-y-auto shrink-0 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-text-secondary">{t("Calendars")}</span>
        <span className="text-[0.6rem] text-text-tertiary">
          {t("{count} total", { count: calendars.length })}
        </span>
      </div>

      <div className="space-y-3">
        {groups.map(([accountId, rows]) => (
          <div key={accountId}>
            <p className="text-[0.6rem] font-medium text-text-tertiary px-1 mb-1 truncate">
              {accountEmails.get(accountId) ?? rows[0]?.provider ?? ""}
            </p>
            <div className="space-y-0.5">
              {rows.map((calendar) => {
                const color = calendar.color ?? "var(--color-accent)";
                const isVisible = calendar.is_visible === 1;
                return (
                  <div
                    key={calendar.id}
                    className="group flex items-center gap-2 px-1 py-1 rounded hover:bg-bg-hover"
                  >
                    <button
                      onClick={() => onVisibilityChange(calendar.id, !isVisible)}
                      title={isVisible ? t("Hide") : t("Show")}
                      className="w-3.5 h-3.5 rounded-[3px] flex items-center justify-center shrink-0"
                      style={{
                        background: isVisible ? color : "transparent",
                        border: isVisible ? "none" : "1px solid var(--color-border-primary)",
                      }}
                    >
                      {isVisible && (
                        <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                          <path
                            d="M1 4l2 2 4-4"
                            stroke="white"
                            strokeWidth="1.4"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      )}
                    </button>
                    <span
                      className={`text-xs truncate flex-1 ${
                        isVisible ? "text-text-primary" : "text-text-tertiary"
                      }`}
                      title={calendar.display_name ?? t("Calendar")}
                    >
                      {calendar.display_name ?? t("Calendar")}
                    </span>
                    {calendar.id === defaultCalendarId && (
                      <span className="text-[0.55rem] px-1 py-px rounded-full bg-accent/10 text-accent shrink-0">
                        {t("Write target")}
                      </span>
                    )}
                    {calendar.is_primary === 1 && calendar.id !== defaultCalendarId && (
                      <span className="text-[0.55rem] text-text-tertiary shrink-0">
                        {t("Primary")}
                      </span>
                    )}
                    {/* A primary calendar is the account's default target, so it
                        is the one collection that should stay put. */}
                    {onDeleteCalendar && calendar.is_primary !== 1 && (
                      <button
                        onClick={() => onDeleteCalendar(calendar)}
                        title={t("Delete calendar")}
                        className="shrink-0 text-text-tertiary hover:text-danger opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-auto pt-3 border-t border-border-primary">
        <label className="text-[0.6rem] font-medium text-text-tertiary block mb-1">
          {t("New events go to")}
        </label>
        <select
          value={defaultCalendarId}
          onChange={(e) => onSetDefault(e.target.value)}
          className="w-full bg-bg-tertiary text-text-primary text-xs px-2 py-1.5 rounded border border-border-primary focus:border-accent outline-none"
        >
          <option value="">{t("Primary calendar of the first account")}</option>
          {groups.map(([accountId, rows]) => (
            <optgroup key={accountId} label={accountEmails.get(accountId) ?? ""}>
              {rows.map((calendar) => (
                <option key={calendar.id} value={calendar.id}>
                  {calendar.display_name ?? t("Calendar")}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
    </div>
  );
}