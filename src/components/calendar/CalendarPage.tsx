import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useAccountStore } from "@/stores/accountStore";
import {
  getCalendarEventsAcrossAccounts,
  upsertCalendarEvent,
  type DbCalendarEvent,
} from "@/services/db/calendarEvents";
import {
  getAllCalendars,
  getAllVisibleCalendars,
  getCalendarsForAccount,
  upsertCalendar,
  setCalendarVisibility,
  type DbCalendar,
} from "@/services/db/calendars";
import { getSetting, setSetting } from "@/services/db/settings";
import { getCalendarProvider, hasCalendarSupport } from "@/services/calendar/providerFactory";
import type { CalendarEventData, CreateEventInput } from "@/services/calendar/types";
import { CalendarToolbar, type CalendarView } from "./CalendarToolbar";
import { MonthView } from "./MonthView";
import { WeekView } from "./WeekView";
import { DayView } from "./DayView";
import { EventCreateModal } from "./EventCreateModal";
import { EventDetailModal } from "./EventDetailModal";
import { CalendarList } from "./CalendarList";
import { CalendarReauthBanner } from "./CalendarReauthBanner";
import { useT } from "@/i18n";

export function CalendarPage() {
  const t = useT();
  const accounts = useAccountStore((s) => s.accounts);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [view, setView] = useState<CalendarView>("month");
  const [events, setEvents] = useState<DbCalendarEvent[]>([]);
  const [calendars, setCalendars] = useState<DbCalendar[]>([]);
  const [loading, setLoading] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<DbCalendarEvent | null>(null);
  const [reauthAccountIds, setReauthAccountIds] = useState<string[]>([]);
  const [calendarErrors, setCalendarErrors] = useState<string[]>([]);
  const [showCalendarList, setShowCalendarList] = useState(true);
  const [hasCalendar, setHasCalendar] = useState(true);
  const [defaultCalendarId, setDefaultCalendarId] = useState("");
  const reauthDoneRef = useRef<Set<string>>(new Set());

  const accountEmailById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.email])),
    [accounts],
  );

  const getRange = useCallback((): { start: Date; end: Date } => {
    const d = new Date(currentDate);
    if (view === "month") {
      const start = new Date(d.getFullYear(), d.getMonth(), 1);
      start.setDate(start.getDate() - start.getDay());
      const end = new Date(d.getFullYear(), d.getMonth() + 1, 0);
      end.setDate(end.getDate() + (6 - end.getDay()));
      end.setHours(23, 59, 59, 999);
      return { start, end };
    }
    if (view === "week") {
      const start = new Date(d);
      start.setDate(start.getDate() - start.getDay());
      start.setHours(0, 0, 0, 0);
      const end = new Date(start);
      end.setDate(end.getDate() + 6);
      end.setHours(23, 59, 59, 999);
      return { start, end };
    }
    const start = new Date(d);
    start.setHours(0, 0, 0, 0);
    const end = new Date(d);
    end.setHours(23, 59, 59, 999);
    return { start, end };
  }, [currentDate, view]);

  const loadCalendars = useCallback(async () => {
    try {
      const cals = await getAllCalendars();
      setCalendars(cals);
    } catch {
      // ignore
    }
  }, []);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    const { start, end } = getRange();
    const startTs = Math.floor(start.getTime() / 1000);
    const endTs = Math.floor(end.getTime() / 1000);

    // Paint from the local cache first, across every account.
    try {
      const visible = await getAllVisibleCalendars();
      const cached = await getCalendarEventsAcrossAccounts(
        visible.map((c) => c.id),
        startTs,
        endTs,
      );
      setEvents(cached);
    } catch {
      // ignore cache errors
    }

    try {
      const supportedFlags = await Promise.all(
        accounts.map(async (account) => [account.id, await hasCalendarSupport(account.id)] as const),
      );
      const supportedIds = supportedFlags.filter(([, ok]) => ok).map(([id]) => id);
      setHasCalendar(supportedIds.length > 0);
      if (supportedIds.length === 0) return;

      const results = await Promise.allSettled(
        supportedIds.map((accountId) => syncAccountCalendars(accountId, start, end)),
      );

      const reauthIds: string[] = [];
      const errors: string[] = [];
      results.forEach((result, index) => {
        if (result.status === "fulfilled") return;
        const accountId = supportedIds[index];
        if (!accountId) return;
        const message =
          result.reason instanceof Error ? result.reason.message : String(result.reason);
        if (message.includes("403") || message.includes("insufficient")) {
          if (reauthDoneRef.current.has(accountId)) {
            errors.push(
              t("Calendar access is still denied after re-authorization. Make sure the Google Calendar API is enabled in your Google Cloud Console project. Visit console.cloud.google.com → APIs & Services → Enable the \"Google Calendar API\"."),
            );
          } else {
            reauthIds.push(accountId);
          }
        } else {
          console.error("Failed to load calendar events:", result.reason);
        }
      });

      setReauthAccountIds(reauthIds);
      setCalendarErrors(errors);

      const allCals = await getAllCalendars();
      setCalendars(allCals);
      const visible = allCals.filter((c) => c.is_visible === 1);
      const fresh = await getCalendarEventsAcrossAccounts(
        visible.map((c) => c.id),
        startTs,
        endTs,
      );
      setEvents(fresh);
    } catch (err) {
      console.error("Failed to load calendar events:", err);
    } finally {
      setLoading(false);
    }
  }, [accounts, getRange, t]);

  useEffect(() => {
    loadCalendars();
    getSetting("default_calendar_id").then((id) => setDefaultCalendarId(id ?? ""));
    loadEvents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts.length, currentDate, view]);

  // Background sync writes events for every account; refresh when it lands.
  useEffect(() => {
    const handler = () => {
      loadCalendars();
      loadEvents();
    };
    window.addEventListener("velo-calendar-sync-done", handler);
    return () => window.removeEventListener("velo-calendar-sync-done", handler);
  }, [loadCalendars, loadEvents]);

  const handlePrev = useCallback(() => {
    setCurrentDate((d) => {
      const next = new Date(d);
      if (view === "month") next.setMonth(next.getMonth() - 1);
      else if (view === "week") next.setDate(next.getDate() - 7);
      else next.setDate(next.getDate() - 1);
      return next;
    });
  }, [view]);

  const handleNext = useCallback(() => {
    setCurrentDate((d) => {
      const next = new Date(d);
      if (view === "month") next.setMonth(next.getMonth() + 1);
      else if (view === "week") next.setDate(next.getDate() + 7);
      else next.setDate(next.getDate() + 1);
      return next;
    });
  }, [view]);

  const handleToday = useCallback(() => {
    setCurrentDate(new Date());
  }, []);

  const handleSetDefaultCalendar = useCallback(async (calendarId: string) => {
    await setSetting("default_calendar_id", calendarId);
    setDefaultCalendarId(calendarId);
  }, []);

  const handleCreateEvent = useCallback(
    async (eventData: {
      summary: string;
      description: string;
      location: string;
      startTime: string;
      endTime: string;
      calendarId?: string;
    }) => {
      try {
        const explicit = eventData.calendarId
          ? calendars.find((c) => c.id === eventData.calendarId)
          : undefined;
        const target =
          explicit ??
          calendars.find((c) => c.id === defaultCalendarId) ??
          calendars.find((c) => c.is_primary) ??
          calendars[0];

        if (!target) return;

        const provider = await getCalendarProvider(target.account_id);

        const input: CreateEventInput = {
          summary: eventData.summary,
          description: eventData.description || undefined,
          location: eventData.location || undefined,
          startTime: eventData.startTime,
          endTime: eventData.endTime,
        };

        const created = await provider.createEvent(target.remote_id, input);
        await upsertCalendarEventFromProvider(target.account_id, target.id, created);

        setShowCreate(false);
        loadEvents();
      } catch (err) {
        console.error("Failed to create event:", err);
      }
    },
    [calendars, defaultCalendarId, loadEvents],
  );

  const handleEventClick = useCallback((event: DbCalendarEvent) => {
    setSelectedEvent(event);
  }, []);

  const handleEventUpdated = useCallback(() => {
    setSelectedEvent(null);
    loadEvents();
  }, [loadEvents]);

  if (accounts.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-text-tertiary text-sm">
        {t("Connect an account to use Calendar")}
      </div>
    );
  }

  if (!hasCalendar) {
    return (
      <div className="flex-1 flex items-center justify-center text-text-tertiary text-sm">
        <div className="text-center">
          <p>{t("Calendar is not configured for this account.")}</p>
          <p className="mt-1 text-xs">{t("For IMAP accounts, configure CalDAV in Settings.")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col flex-1 min-w-0 overflow-hidden bg-bg-primary">
      <CalendarToolbar
        currentDate={currentDate}
        view={view}
        onPrev={handlePrev}
        onNext={handleNext}
        onToday={handleToday}
        onViewChange={setView}
        onCreateEvent={() => setShowCreate(true)}
        onToggleCalendarList={() => setShowCalendarList((v) => !v)}
        showCalendarListButton={calendars.length > 0}
      />

      {reauthAccountIds.map((accountId) => (
        <CalendarReauthBanner
          key={accountId}
          accountId={accountId}
          email={accountEmailById.get(accountId) ?? ""}
          onReauthSuccess={() => {
            reauthDoneRef.current.add(accountId);
            setReauthAccountIds((ids) => ids.filter((id) => id !== accountId));
            setCalendarErrors([]);
            loadEvents();
          }}
        />
      ))}

      {calendarErrors.length > 0 && reauthAccountIds.length === 0 && (
        <div className="mx-6 my-4 p-4 rounded-lg bg-danger/10 border border-danger/30 flex items-start gap-3">
          <div className="space-y-1">
            <p className="text-sm font-medium text-text-primary">{t("Calendar access error")}</p>
            {calendarErrors.map((message, index) => (
              <p key={index} className="text-xs text-text-secondary">
                {message}
              </p>
            ))}
          </div>
        </div>
      )}

      {loading && events.length === 0 && (
        <div className="flex-1 flex items-center justify-center text-text-tertiary text-sm">
          {t("Loading calendar...")}
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        {showCalendarList && calendars.length > 0 && (
          <CalendarList
            calendars={calendars}
            accountEmails={accountEmailById}
            defaultCalendarId={defaultCalendarId}
            onSetDefault={handleSetDefaultCalendar}
            onVisibilityChange={async (calendarId, visible) => {
              await setCalendarVisibility(calendarId, visible);
              await loadCalendars();
              loadEvents();
            }}
          />
        )}

        <div className="flex-1 min-w-0">
          {view === "month" && (
            <MonthView currentDate={currentDate} events={events} onEventClick={handleEventClick} />
          )}
          {view === "week" && (
            <WeekView currentDate={currentDate} events={events} onEventClick={handleEventClick} />
          )}
          {view === "day" && (
            <DayView currentDate={currentDate} events={events} onEventClick={handleEventClick} />
          )}
        </div>
      </div>

      {showCreate && (
        <EventCreateModal
          calendars={calendars}
          defaultCalendarId={defaultCalendarId}
          accountEmails={accountEmailById}
          onClose={() => setShowCreate(false)}
          onCreate={handleCreateEvent}
        />
      )}

      {selectedEvent && (
        <EventDetailModal
          event={selectedEvent}
          calendars={calendars}
          accountId={selectedEvent.account_id}
          onClose={() => setSelectedEvent(null)}
          onUpdated={handleEventUpdated}
        />
      )}
    </div>
  );
}

/**
 * Refresh one account's calendars and the events of its visible calendars.
 * One account failing must not stop the others, so callers fan this out with
 * Promise.allSettled.
 */
async function syncAccountCalendars(accountId: string, start: Date, end: Date): Promise<void> {
  const provider = await getCalendarProvider(accountId);

  const remoteCalendars = await provider.listCalendars();
  for (const cal of remoteCalendars) {
    await upsertCalendar({
      accountId,
      provider: provider.type,
      remoteId: cal.remoteId,
      displayName: cal.displayName,
      color: cal.color,
      isPrimary: cal.isPrimary,
    });
  }

  const localCalendars = (await getCalendarsForAccount(accountId)).filter(
    (cal) => cal.is_visible === 1,
  );

  for (const calendar of localCalendars) {
    try {
      const apiEvents = await provider.fetchEvents(
        calendar.remote_id,
        start.toISOString(),
        end.toISOString(),
      );
      for (const event of apiEvents) {
        await upsertCalendarEventFromProvider(accountId, calendar.id, event);
      }
    } catch (err) {
      // A single read-only or broken calendar should not blank the account.
      console.warn(`Failed to fetch events for calendar ${calendar.display_name}:`, err);
    }
  }
}

async function upsertCalendarEventFromProvider(
  accountId: string,
  calendarId: string | null,
  event: CalendarEventData,
): Promise<void> {
  await upsertCalendarEvent({
    accountId,
    googleEventId: event.remoteEventId,
    summary: event.summary,
    description: event.description,
    location: event.location,
    startTime: event.startTime,
    endTime: event.endTime,
    isAllDay: event.isAllDay,
    status: event.status,
    organizerEmail: event.organizerEmail,
    attendeesJson: event.attendeesJson,
    htmlLink: event.htmlLink,
    calendarId,
    remoteEventId: event.remoteEventId,
    etag: event.etag,
    icalData: event.icalData,
    uid: event.uid,
  });
}