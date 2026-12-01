/**
 * Search history and remembered search preferences (Phase ④).
 *
 * Persisted in the `settings` key-value table as JSON, so no migration is
 * needed. History is capped and de-duplicated case-insensitively; the most
 * recently used query stays on top.
 */

import { getSetting, setSetting } from "@/services/db/settings";
import type { SearchScope, SearchSort } from "@/services/db/search";

export interface SearchHistoryEntry {
  query: string;
  lastUsedAt: number;
}

export interface SearchPreferences {
  scope: SearchScope;
  sort: SearchSort;
}

const HISTORY_KEY = "search_history";
const PREFS_KEY = "search_prefs";

export const SEARCH_HISTORY_LIMIT = 20;

const DEFAULT_PREFERENCES: SearchPreferences = { scope: "all", sort: "relevance" };

function normalizeQuery(query: string): string {
  return query.trim().replace(/\s+/g, " ");
}

export async function getSearchHistory(): Promise<SearchHistoryEntry[]> {
  const raw = await getSetting(HISTORY_KEY);
  if (!raw) return [];

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is SearchHistoryEntry =>
          !!entry &&
          typeof entry === "object" &&
          typeof (entry as SearchHistoryEntry).query === "string" &&
          typeof (entry as SearchHistoryEntry).lastUsedAt === "number" &&
          (entry as SearchHistoryEntry).query.trim().length > 0,
      )
      .slice(0, SEARCH_HISTORY_LIMIT);
  } catch {
    return [];
  }
}

/** Record a search query, moving it to the top and de-duplicating by query. */
export async function recordSearch(query: string): Promise<void> {
  const q = normalizeQuery(query);
  if (q.length < 2) return;

  const history = await getSearchHistory();
  const next: SearchHistoryEntry[] = [
    { query: q, lastUsedAt: Date.now() },
    ...history.filter((entry) => entry.query.toLowerCase() !== q.toLowerCase()),
  ].slice(0, SEARCH_HISTORY_LIMIT);

  await setSetting(HISTORY_KEY, JSON.stringify(next));
}

export async function removeSearchHistoryEntry(query: string): Promise<void> {
  const q = normalizeQuery(query).toLowerCase();
  if (!q) return;
  const history = await getSearchHistory();
  const next = history.filter((entry) => entry.query.toLowerCase() !== q);
  await setSetting(HISTORY_KEY, JSON.stringify(next));
}

export async function clearSearchHistory(): Promise<void> {
  await setSetting(HISTORY_KEY, "[]");
}

export async function getSearchPreferences(): Promise<SearchPreferences> {
  const raw = await getSetting(PREFS_KEY);
  if (!raw) return { ...DEFAULT_PREFERENCES };

  try {
    const parsed = JSON.parse(raw) as Partial<SearchPreferences> | null;
    return {
      scope: parsed?.scope === "accounts" ? "accounts" : "all",
      sort: parsed?.sort === "date" ? "date" : "relevance",
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export async function saveSearchPreferences(preferences: SearchPreferences): Promise<void> {
  await setSetting(PREFS_KEY, JSON.stringify(preferences));
}