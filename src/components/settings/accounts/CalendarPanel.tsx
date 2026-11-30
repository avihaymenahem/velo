import { useCallback, useEffect, useState } from "react";
import { CalendarDays, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/i18n";
import { getSetting, setSetting } from "@/services/db/settings";
import {
  getCalendarsForAccount,
  setCalendarVisibility,
  type DbCalendar,
} from "@/services/db/calendars";
import { hasCalendarSupport } from "@/services/calendar/providerFactory";
import type { DbAccount } from "@/services/db/accounts";
import { CalDavSettings } from "../CalDavSettings";

interface CalendarPanelProps {
  account: DbAccount;
  onChanged?: () => void;
}

export function CalendarPanel({ account, onChanged }: CalendarPanelProps) {
  const t = useT();
  const [calendars, setCalendars] = useState<DbCalendar[]>([]);
  const [defaultCalendarId, setDefaultCalendarId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [rows, defaultId] = await Promise.all([
      getCalendarsForAccount(account.id),
      getSetting("default_calendar_id"),
    ]);
    setCalendars(rows);
    setDefaultCalendarId(defaultId ?? "");
  }, [account.id]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    load().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const handleToggle = async (calendar: DbCalendar) => {
    setBusyId(calendar.id);
    try {
      await setCalendarVisibility(calendar.id, calendar.is_visible !== 1);
      await load();
      onChanged?.();
    } finally {
      setBusyId(null);
    }
  };

  const handleSetDefault = async (calendar: DbCalendar) => {
    setBusyId(calendar.id);
    try {
      await setSetting("default_calendar_id", calendar.id);
      setDefaultCalendarId(calendar.id);
    } finally {
      setBusyId(null);
    }
  };

  const isGmail = account.provider === "gmail_api";
  const supported = hasCalendarSupport(account.id);

  return (
    <div className="space-y-4">
      <p className="text-xs text-text-tertiary max-w-prose">
        {isGmail
          ? t("Calendars come from the Google account itself. Pick the one Velo should write new events to.")
          : t("Calendars come from the CalDAV server below. The calendar page merges them with your other accounts.")}
      </p>

      {!isGmail && (
        <div className="rounded-lg border border-border-primary bg-bg-secondary p-3">
          <CalDavSettings
            account={account}
            onSaved={() => {
              onChanged?.();
              load();
            }}
          />
        </div>
      )}

      <div>
        <h4 className="text-sm font-medium text-text-primary mb-2 flex items-center gap-2">
          <CalendarDays size={14} className="text-text-tertiary" />
          {t("Calendars in this account")}
        </h4>

        {loading ? (
          <p className="text-sm text-text-tertiary flex items-center gap-2">
            <Loader2 size={13} className="animate-spin" /> {t("Loading...")}
          </p>
        ) : !supported ? (
          <p className="text-sm text-text-tertiary">{t("No calendar connected for this account yet.")}</p>
        ) : calendars.length === 0 ? (
          <p className="text-sm text-text-tertiary">
            {t("Calendars appear after the next sync.")}
          </p>
        ) : (
          <div className="space-y-1.5">
            {calendars.map((calendar) => {
              const isDefaultTarget = defaultCalendarId === calendar.id;
              return (
                <div
                  key={calendar.id}
                  className="flex items-center gap-3 px-3 py-2 rounded-lg bg-bg-secondary border border-border-primary"
                >
                  <button
                    onClick={() => handleToggle(calendar)}
                    disabled={busyId === calendar.id}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left"
                    title={calendar.is_visible === 1 ? t("Hide on the calendar page") : t("Show on the calendar page")}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-[3px] flex items-center justify-center shrink-0"
                      style={{
                        background: calendar.is_visible === 1 ? (calendar.color ?? "var(--color-accent)") : "transparent",
                        border: calendar.is_visible === 1 ? "none" : "1px solid var(--color-border-primary)",
                      }}
                    >
                      {calendar.is_visible === 1 && (
                        <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                          <path d="M1 4l2 2 4-4" stroke="white" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      )}
                    </span>
                    <span className="text-sm text-text-primary truncate">
                      {calendar.display_name ?? t("Calendar")}
                    </span>
                    {calendar.is_primary === 1 && (
                      <span className="text-[0.6rem] px-1.5 py-0.5 rounded-full bg-bg-tertiary text-text-tertiary">
                        {t("Primary")}
                      </span>
                    )}
                    <span className="text-[0.6rem] px-1.5 py-0.5 rounded-full bg-bg-tertiary text-text-tertiary uppercase">
                      {calendar.provider === "caldav" ? "CalDAV" : t("Google")}
                    </span>
                  </button>

                  <Button
                    variant={isDefaultTarget ? "primary" : "ghost"}
                    size="xs"
                    icon={isDefaultTarget ? <Check size={12} /> : undefined}
                    onClick={() => handleSetDefault(calendar)}
                    disabled={busyId === calendar.id}
                  >
                    {isDefaultTarget ? t("New events go here") : t("Use for new events")}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
        <p className="text-xs text-text-tertiary mt-2">
          {t("The default is global: new events created from any account land in this calendar.")}
        </p>
      </div>
    </div>
  );
}