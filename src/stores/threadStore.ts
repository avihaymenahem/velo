import { create } from "zustand";
import type { ThreadPriority } from "@/services/db/threadPriorities";

export interface Thread {
  id: string;
  accountId: string;
  subject: string | null;
  snippet: string | null;
  lastMessageAt: number;
  messageCount: number;
  isRead: boolean;
  isStarred: boolean;
  isPinned: boolean;
  isMuted: boolean;
  hasAttachments: boolean;
  labelIds: string[];
  fromName: string | null;
  fromAddress: string | null;
  priority?: ThreadPriority | null;
  priorityReason?: string | null;
}

interface ThreadState {
  threads: Thread[];
  threadMap: Map<string, Thread>;
  selectedThreadId: string | null;
  selectedThreadIds: Set<string>;
  isLoading: boolean;
  searchQuery: string;
  searchThreadIds: Set<string> | null; // legacy: null = no active search
  searchActive: boolean;
  searchLoading: boolean;
  searchTotal: number;
  searchResults: Thread[];
  searchScope: "all" | "accounts";
  searchSort: "relevance" | "date";
  setThreads: (threads: Thread[]) => void;
  cacheThread: (thread: Thread) => void;
  selectThread: (id: string | null) => void;
  toggleThreadSelection: (id: string) => void;
  selectThreadRange: (id: string) => void;
  clearMultiSelect: () => void;
  selectAll: () => void;
  selectAllFromHere: () => void;
  setLoading: (loading: boolean) => void;
  updateThread: (id: string, updates: Partial<Thread>) => void;
  removeThread: (id: string) => void;
  removeThreads: (ids: string[]) => void;
  setSearch: (query: string, threadIds: Set<string> | null) => void;
  setSearchQuery: (query: string) => void;
  setSearchActive: (active: boolean) => void;
  setSearchLoading: (loading: boolean) => void;
  setSearchResults: (threads: Thread[], total: number) => void;
  setSearchScope: (scope: "all" | "accounts") => void;
  setSearchSort: (sort: "relevance" | "date") => void;
  clearSearch: () => void;
}

export const useThreadStore = create<ThreadState>((set, get) => ({
  threads: [],
  threadMap: new Map(),
  selectedThreadId: null,
  selectedThreadIds: new Set(),
  isLoading: false,
  searchQuery: "",
  searchThreadIds: null,
  searchActive: false,
  searchLoading: false,
  searchTotal: 0,
  searchResults: [],
  searchScope: "all",
  searchSort: "relevance",

  setThreads: (threads) => set({ threads, threadMap: new Map(threads.map((t) => [t.id, t])) }),
  // Add or replace a single thread in the lookup map without altering the
  // rendered list (`threads`). Lets the reading pane show a thread that is not
  // part of the currently loaded view (search results, deep links, recategorized
  // threads dropped by a background sync reload) while keeping the list intact.
  cacheThread: (thread) =>
    set((state) => {
      const threadMap = new Map(state.threadMap);
      threadMap.set(thread.id, thread);
      return { threadMap };
    }),
  selectThread: (selectedThreadId) => set({ selectedThreadId, selectedThreadIds: new Set() }),
  toggleThreadSelection: (id) =>
    set((state) => {
      const next = new Set(state.selectedThreadIds);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return { selectedThreadIds: next };
    }),
  selectThreadRange: (id) => {
    const state = get();
    const threads = state.searchActive ? state.searchResults : state.threads;
    // Find the anchor: last selected thread or the currently viewed thread
    const anchor = state.selectedThreadId ?? [...state.selectedThreadIds].pop();
    if (!anchor) {
      set({ selectedThreadIds: new Set([id]) });
      return;
    }
    const anchorIdx = threads.findIndex((t) => t.id === anchor);
    const targetIdx = threads.findIndex((t) => t.id === id);
    if (anchorIdx === -1 || targetIdx === -1) return;
    const start = Math.min(anchorIdx, targetIdx);
    const end = Math.max(anchorIdx, targetIdx);
    const rangeIds = threads.slice(start, end + 1).map((t) => t.id);
    set((s) => ({
      selectedThreadIds: new Set([...s.selectedThreadIds, ...rangeIds]),
    }));
  },
  clearMultiSelect: () => set({ selectedThreadIds: new Set() }),
  selectAll: () => {
    const state = get();
    const threads = state.searchActive ? state.searchResults : state.threads;
    set({ selectedThreadIds: new Set(threads.map((t) => t.id)) });
  },
  selectAllFromHere: () => {
    const state = get();
    const threads = state.searchActive ? state.searchResults : state.threads;
    const { selectedThreadId } = state;
    const idx = threads.findIndex((t) => t.id === selectedThreadId);
    const startIdx = idx === -1 ? 0 : idx;
    const ids = threads.slice(startIdx).map((t) => t.id);
    set((s) => ({
      selectedThreadIds: new Set([...s.selectedThreadIds, ...ids]),
    }));
  },
  setLoading: (isLoading) => set({ isLoading }),
  updateThread: (id, updates) =>
    set((state) => {
      const threads = state.threads.map((t) =>
        t.id === id ? { ...t, ...updates } : t,
      );
      const searchResults = state.searchResults.map((t) =>
        t.id === id ? { ...t, ...updates } : t,
      );
      const threadMap = new Map(state.threadMap);
      const existing = threadMap.get(id);
      if (existing) threadMap.set(id, { ...existing, ...updates });
      return { threads, searchResults, threadMap };
    }),
  removeThread: (id) =>
    set((state) => {
      const threadMap = new Map(state.threadMap);
      threadMap.delete(id);
      const next = new Set(state.selectedThreadIds);
      next.delete(id);
      const wasInResults = state.searchResults.some((t) => t.id === id);
      return {
        threads: state.threads.filter((t) => t.id !== id),
        searchResults: state.searchResults.filter((t) => t.id !== id),
        searchTotal: wasInResults ? Math.max(0, state.searchTotal - 1) : state.searchTotal,
        threadMap,
        selectedThreadId: state.selectedThreadId === id ? null : state.selectedThreadId,
        selectedThreadIds: next,
      };
    }),
  removeThreads: (ids) =>
    set((state) => {
      const idsSet = new Set(ids);
      const threadMap = new Map(state.threadMap);
      for (const id of ids) threadMap.delete(id);
      const next = new Set(state.selectedThreadIds);
      for (const id of ids) next.delete(id);
      const removedFromResults = state.searchResults.filter((t) => idsSet.has(t.id)).length;
      return {
        threads: state.threads.filter((t) => !idsSet.has(t.id)),
        searchResults: state.searchResults.filter((t) => !idsSet.has(t.id)),
        searchTotal: Math.max(0, state.searchTotal - removedFromResults),
        threadMap,
        selectedThreadId: state.selectedThreadId && idsSet.has(state.selectedThreadId) ? null : state.selectedThreadId,
        selectedThreadIds: next,
      };
    }),
  setSearch: (query, threadIds) => set({ searchQuery: query, searchThreadIds: threadIds }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setSearchActive: (searchActive) => set({ searchActive }),
  setSearchLoading: (searchLoading) => set({ searchLoading }),
  setSearchResults: (searchResults, searchTotal) => set({ searchResults, searchTotal }),
  setSearchScope: (searchScope) => set({ searchScope }),
  setSearchSort: (searchSort) => set({ searchSort }),
  clearSearch: () =>
    set({
      searchQuery: "",
      searchThreadIds: null,
      searchActive: false,
      searchLoading: false,
      searchTotal: 0,
      searchResults: [],
    }),
}));
