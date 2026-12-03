import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useAccountStore } from "@/stores/accountStore";
import { useCalendarStore } from "@/stores/calendarStore";
import { showToast } from "@/stores/toastStore";
import { router } from "@/router";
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
import { parseNaturalLanguageEvent } from "@/services/calendar/naturalLanguageEvents";
import {
  createEventOptimistic,
  deleteCalendarAction,
  pruneMissingCalendars,
  updateEventOptimistic,
} from "@/services/calendar/calendarActions";
import type { CalendarEventData } from "@/services/calendar/types";
import { CalendarToolbar, type CalendarView } from "./CalendarToolbar";
import { MonthView } from "./MonthView";
import { WeekView } from "./WeekView";
import { DayView } from "./DayView";
import { EventDetailModal } from "./EventDetailModal";
import { EventForm, type EventFormInput } from "./EventForm";
import { QuickCreatePopover } from "./QuickCreatePopover";
import { CalendarList } from "./CalendarList";
import { CalendarReauthBanner } from "./CalendarReauthBanner";
import { MiniMonth } from "./MiniMonth";
import { Modal } from "@/components/ui/Modal";
import { useT } from "@/i18n";
import { dateKey, parseDateKey, allDayEndToInclusive, normalizeAllDayEnd } from "@/utils/calendarLayout";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function CalendarPage() {
  const t = useT();
  const accounts = useAccountStore((s) => s.accounts);
  const quickCreateStore = useCalendarStore((s) => s.quickCreate);
  void quickCreateStore;
  const fullDraft = useCalendarStore((s) => s.fullDraft);
  const openFullCreate = useCalendarStore((s) => s.openFullCreate);
  const openQuickCreate = useCalendarStore((s) => s.openQuickCreate);
  const expandQuickCreate = useCalendarStore((s) => s.expandQuickCreate);
  const closeCreate = useCalendarStore((s) => s.closeCreate);

  const search = useRouterState({ select: (s) => s.location.search }) as {
    view?: string;
    date?: string;
  };
  const view: CalendarView =
    search.view === "day" || search.view === "week" || search.view === "month"
      ? search.view
      : "month";
  const currentDate = useMemo(() => {
    if (search.date && DATE_PATTERN.test(search.date)) {
      return parseDateKey(search.date) ?? new Date();
    }
    return new Date();
  }, [search.date]);

  const [events, setEvents] = useState<DbCalendarEvent[]>([]);
  const [calendars, setCalendars] = useState<DbCalendar[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<DbCalendarEvent | null>(null);
  const [reauthAccountIds, setReauthAccountIds] = useState<string[]>([]);
  const [calendarErrors, setCalendarErrors] = useState<string[]>([]);
  const [showCalendarList, setShowCalendarList] = useState(true);
  const [hasCalendar, setHasCalendar] = useState(true);
  const [defaultCalendarId, setDefaultCalendarId] = useState("");
  const [createBusy, setCreateBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const reauthDoneRef = useRef<Set<string>>(new Set());

  const handleAiAdd = useCallback(async (text: string) => {
    setAiBusy(true);
    try {
      const draft = await parseNaturalLanguageEvent(text);
      if (!draft) {
        showToast(t("Could not understand that"), { tone: "error" });
        return;
      }
      openFullCreate(draft);
    } catch (err) {
      console.error("AI quick add failed:", err);
      showToast(t("Could not understand that"), { tone: "error" });
    } finally {
      setAiBusy(false);
    }
  }, [openFullCreate, t]);

  const accountEmailById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.email])),
    [accounts],
  );

  const calendarById = useMemo(
    () => new Map(calendars.map((c) => [c.id, c])),
    [calendars],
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

  const reloadFromDb = useCallback(async () => {
    const { start, end } = getRange();
    const startTs = Math.floor(start.getTime() / 1000);
    const endTs = Math.floor(end.getTime() / 1000);
    try {
      const visible = await getAllVisibleCalendars();
      const rows = await getCalendarEventsAcrossAccounts(visible.map((c) => c.id), startTs, endTs);
      setEvents(rows.map(normalizeAllDayEnd));
      setCalendars(await getAllCalendars());
    } catch {
      // ignore cache errors
    }
  }, [getRange]);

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
      setEvents(cached.map(normalizeAllDayEnd));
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
      setEvents(fresh.map(normalizeAllDayEnd));
    } catch (err) {
      console.error("Failed to load calendar events:", err);
    } finally {
      setLoading(false);
    }
  }, [accounts, getRange, t]);

  useEffect(() => {
    getSetting("default_calendar_id").then((id) => setDefaultCalendarId(id ?? ""));
    loadEvents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts.length, currentDate, view]);

  // Background sync writes events for every account; refresh when it lands.
  useEffect(() => {
    const handler = () => {
      loadEvents();
    };
    window.addEventListener("velo-calendar-sync-done", handler);
    return () => window.removeEventListener("velo-calendar-sync-done", handler);
  }, [loadEvents]);

  // Optimistic actions already wrote to the DB; repaint from the cache only.
  useEffect(() => {
    const handler = () => {
      void reloadFromDb();
    };
    window.addEventListener("velo-calendar-events-changed", handler);
    return () => window.removeEventListener("velo-calendar-events-changed", handler);
  }, [reloadFromDb]);

  const navigateTo = useCallback((nextView: CalendarView, nextDate: Date) => {
    void router.navigate({
      to: "/calendar",
      search: { view: nextView, date: dateKey(nextDate) },
    });
  }, []);

  const setView = useCallback(
    (nextView: CalendarView) => navigateTo(nextView, currentDate),
    [navigateTo, currentDate],
  );

  const setDate = useCallback(
    (nextDate: Date) => navigateTo(view, nextDate),
    [navigateTo, view],
  );

  const handlePrev = useCallback(() => {
    const next = new Date(currentDate);
    if (view === "month") next.setMonth(next.getMonth() - 1);
    else if (view === "week") next.setDate(next.getDate() - 7);
    else next.setDate(next.getDate() - 1);
    navigateTo(view, next);
  }, [currentDate, view, navigateTo]);

  const handleNext = useCallback(() => {
    const next = new Date(currentDate);
    if (view === "month") next.setMonth(next.getMonth() + 1);
    else if (view === "week") next.setDate(next.getDate() + 7);
    else next.setDate(next.getDate() + 1);
    navigateTo(view, next);
  }, [currentDate, view, navigateTo]);

  const handleToday = useCallback(() => {
    navigateTo(view, new Date());
  }, [view, navigateTo]);

  // Keyboard shortcuts dispatched by useKeyboardShortcuts while on /calendar.
  useEffect(() => {
    const handler = (e: Event) => {
      const action = (e as CustomEvent<{ action?: string }>).detail?.action;
      switch (action) {
        case "prev":
          handlePrev();
          break;
        case "next":
          handleNext();
          break;
        case "today":
          handleToday();
          break;
        case "view-day":
          setView("day");
          break;
        case "view-week":
          setView("week");
          break;
        case "view-month":
          setView("month");
          break;
        case "create":
          openFullCreate();
          break;
      }
    };
    window.addEventListener("velo-calendar-shortcut", handler);
    return () => window.removeEventListener("velo-calendar-shortcut", handler);
  }, [handlePrev, handleNext, handleToday, setView, openFullCreate]);

  const handleSetDefaultCalendar = useCallback(async (calendarId: string) => {
    await setSetting("default_calendar_id", calendarId);
    setDefaultCalendarId(calendarId);
  }, []);

  const handleDeleteCalendar = useCallback(
    async (calendar: DbCalendar) => {
      const email = accountEmailById.get(calendar.account_id) ?? "";
      const label = calendar.display_name ?? t("Calendar");
      const name = email ? `${label} (${email})` : label;
      if (
        !window.confirm(
          t("Delete the calendar \u201c{name}\u201d and all of its events on the server?", { name }),
        )
      ) {
        return;
      }
      const deleted = await deleteCalendarAction(calendar);
      if (!deleted) return;
      if (defaultCalendarId === calendar.id) {
        await setSetting("default_calendar_id", "");
        setDefaultCalendarId("");
      }
      await loadEvents();
    },
    [accountEmailById, defaultCalendarId, loadEvents, t],
  );

  const handleCreateInput = useCallback(
    async (input: EventFormInput) => {
      const target =
        (input.calendarId ? calendars.find((c) => c.id === input.calendarId) : undefined) ??
        calendars.find((c) => c.id === defaultCalendarId) ??
        calendars.find((c) => c.is_primary) ??
        calendars[0];

      if (!target) {
        showToast(t("No calendar available"), { tone: "error" });
        return;
      }

      setCreateBusy(true);
      const ok = await createEventOptimistic({
        accountId: target.account_id,
        calendarId: target.id,
        input,
      });
      setCreateBusy(false);
      if (ok) closeCreate();
    },
    [calendars, defaultCalendarId, t, closeCreate],
  );

  const handleEventClick = useCallback((event: DbCalendarEvent) => {
    setSelectedEvent(event);
  }, []);

  const handleMove = useCallback(
    (event: DbCalendarEvent, newStart: Date, newEnd: Date) => {
      if (event.is_all_day) {
        // The form contract wants date-only strings whose end is the LAST day of
        // the range; newEnd still carries the stored exclusive end, so step it
        // back one day (calendarActions re-adds it on the way out).
        void updateEventOptimistic(event, {
          startTime: dateKey(newStart),
          endTime: dateKey(allDayEndToInclusive(newEnd)),
          isAllDay: true,
        });
      } else {
        void updateEventOptimistic(event, {
          startTime: newStart.toISOString(),
          endTime: newEnd.toISOString(),
        });
      }
    },
    [],
  );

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
        onCreateEvent={() => openFullCreate()}
        onAiAdd={handleAiAdd}
        aiBusy={aiBusy}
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

      <div className="flex flex-1 min-h-0">
        {showCalendarList && calendars.length > 0 && (
          <div className="flex flex-col shrink-0 min-h-0">
            <div className="border-r border-b border-border-primary">
              <MiniMonth
                currentDate={currentDate}
                events={events}
                calendarById={calendarById}
                onSelect={setDate}
              />
            </div>
            <div className="flex-1 min-h-0 flex flex-col">
              <CalendarList
                calendars={calendars}
                accountEmails={accountEmailById}
                defaultCalendarId={defaultCalendarId}
                onSetDefault={handleSetDefaultCalendar}
                onVisibilityChange={async (calendarId, visible) => {
                  await setCalendarVisibility(calendarId, visible);
                  await reloadFromDb();
                }}
                onDeleteCalendar={handleDeleteCalendar}
              />
            </div>
          </div>
        )}

        <div className="flex-1 min-w-0 flex flex-col">
          {loading && events.length === 0 ? (
            <div className="flex-1 grid grid-cols-7 grid-rows-6 gap-px m-4 rounded-lg overflow-hidden border border-border-secondary bg-border-secondary/40">
              {Array.from({ length: 42 }, (_, i) => (
                <div
                  key={i}
                  className="bg-bg-primary animate-pulse"
                  style={{ animationDelay: `${((i % 7) + Math.floor(i / 7)) * 60}ms` }}
                />
              ))}
            </div>
          ) : (
            <>
              {view === "month" && (
                <MonthView
                  currentDate={currentDate}
                  events={events}
                  calendarById={calendarById}
                  onEventClick={handleEventClick}
                  onQuickCreate={openQuickCreate}
                  onMove={handleMove}
                />
              )}
              {view === "week" && (
                <WeekView
                  currentDate={currentDate}
                  events={events}
                  calendarById={calendarById}
                  onEventClick={handleEventClick}
                  onQuickCreate={openQuickCreate}
                  onMove={handleMove}
                  onDayClick={(day) => {
                    navigateTo("day", day);
                  }}
                />
              )}
              {view === "day" && (
                <DayView
                  currentDate={currentDate}
                  events={events}
                  calendarById={calendarById}
                  onEventClick={handleEventClick}
                  onQuickCreate={openQuickCreate}
                  onMove={handleMove}
                />
              )}
            </>
          )}
        </div>
      </div>

      <QuickCreatePopover
        calendars={calendars}
        defaultCalendarId={defaultCalendarId}
        accountEmails={accountEmailById}
        onSave={handleCreateInput}
        onExpand={expandQuickCreate}
      />

      {fullDraft && (
        <Modal
          isOpen={true}
          onClose={closeCreate}
          title={t("Create Event")}
          width="w-full max-w-md"
        >
          <EventForm
            calendars={calendars}
            defaultCalendarId={defaultCalendarId}
            accountEmails={accountEmailById}
            initial={fullDraft}
            submitLabel={t("Create")}
            busy={createBusy}
            onCancel={closeCreate}
            onSubmit={handleCreateInput}
          />
        </Modal>
      )}

      {selectedEvent && (
        <EventDetailModal
          event={selectedEvent}
          calendars={calendars}
          onClose={() => setSelectedEvent(null)}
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
  // Drop local rows for calendars the server no longer has. A failed or empty
  // listing must never be read as "everything was deleted", hence the guard.
  if (remoteCalendars.length > 0) {
    await pruneMissingCalendars(
      accountId,
      remoteCalendars.map((cal) => cal.remoteId),
    );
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
    rrule: event.rrule,
    reminderMinutes: event.reminderMinutes,
  });
}
