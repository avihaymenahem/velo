import { create } from "zustand";

/** Prefillable event fields shared by quick-create, full editor, email→event and AI parse. */
export interface EventDraft {
  summary?: string;
  description?: string;
  location?: string;
  /** ISO local datetime (datetime-local format: YYYY-MM-DDTHH:mm). */
  startTime?: string;
  endTime?: string;
  isAllDay?: boolean;
  attendees?: { email: string }[];
  /** RRULE body without the "RRULE:" prefix. */
  recurrence?: string;
  reminderMinutes?: number;
  calendarId?: string;
}

export interface QuickCreateRequest {
  /** Monotonic id — remounts the popover form on every open so state never leaks between requests. */
  id: number;
  /** Day the popover anchors to, YYYY-MM-DD. */
  dateKey: string;
  /** Unix seconds of the slot start (0 when only a day is known). */
  startSec: number;
  /** Unix seconds of the slot end (0 when unknown). */
  endSec: number;
  isAllDay: boolean;
  /** Screen coordinates for anchoring the popover. */
  x: number;
  y: number;
  prefill?: EventDraft;
}

/** What callers pass to openQuickCreate — the store assigns the id. */
export type QuickCreateInput = Omit<QuickCreateRequest, "id">;

interface CalendarState {
  /** Quick-create popover is open when set. */
  quickCreate: QuickCreateRequest | null;
  openQuickCreate: (req: Omit<QuickCreateRequest, "id">) => void;
  /** Full editor modal is open when set (quick-create "more options", toolbar, email→event, AI). */
  fullDraft: EventDraft | null;
  openFullCreate: (prefill?: EventDraft) => void;
  /** Promote the current quick-create draft into the full editor. */
  expandQuickCreate: (draft: EventDraft) => void;
  closeCreate: () => void;
  /** Event whose detail modal should be open (keyboard open/selection). */
  selectedEventId: string | null;
  setSelectedEventId: (id: string | null) => void;
}

let nextQuickCreateId = 1;

export const useCalendarStore = create<CalendarState>((set) => ({
  quickCreate: null,
  fullDraft: null,
  selectedEventId: null,

  openQuickCreate: (req) => set({ quickCreate: { ...req, id: nextQuickCreateId++ }, fullDraft: null }),

  openFullCreate: (prefill) => set({ fullDraft: prefill ?? {}, quickCreate: null }),

  expandQuickCreate: (draft) => set({ fullDraft: draft, quickCreate: null }),

  closeCreate: () => set({ quickCreate: null, fullDraft: null }),

  setSelectedEventId: (id) => set({ selectedEventId: id }),
}));
