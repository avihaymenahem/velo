import { describe, it, expect, beforeEach, vi } from "vitest";

const { settingsStore } = vi.hoisted(() => ({ settingsStore: new Map<string, string>() }));

vi.mock("@/services/db/settings", () => ({
  getSetting: vi.fn(async (key: string) => settingsStore.get(key) ?? null),
  setSetting: vi.fn(async (key: string, value: string) => {
    settingsStore.set(key, value);
  }),
}));

import {
  SEARCH_HISTORY_LIMIT,
  clearSearchHistory,
  getSearchHistory,
  getSearchPreferences,
  recordSearch,
  removeSearchHistoryEntry,
  saveSearchPreferences,
} from "./searchHistory";

describe("search history", () => {
  beforeEach(() => {
    settingsStore.clear();
  });

  it("starts empty", async () => {
    expect(await getSearchHistory()).toEqual([]);
  });

  it("records a query at the top", async () => {
    await recordSearch("budget");
    const history = await getSearchHistory();
    expect(history).toHaveLength(1);
    expect(history[0]?.query).toBe("budget");
  });

  it("normalizes whitespace and trims", async () => {
    await recordSearch("  budget   report  ");
    expect((await getSearchHistory())[0]?.query).toBe("budget report");
  });

  it("ignores queries shorter than two characters", async () => {
    await recordSearch(" a ");
    expect(await getSearchHistory()).toEqual([]);
  });

  it("de-duplicates case-insensitively and moves the entry to the top", async () => {
    await recordSearch("Budget");
    await recordSearch("invoice");
    await recordSearch("budget");

    const history = await getSearchHistory();
    expect(history.map((entry) => entry.query)).toEqual(["budget", "invoice"]);
  });

  it("caps the history length", async () => {
    for (let i = 0; i < SEARCH_HISTORY_LIMIT + 5; i++) {
      await recordSearch(`query ${i}`);
    }
    const history = await getSearchHistory();
    expect(history).toHaveLength(SEARCH_HISTORY_LIMIT);
    expect(history[0]?.query).toBe(`query ${SEARCH_HISTORY_LIMIT + 4}`);
  });

  it("drops malformed history entries", async () => {
    settingsStore.set(
      "search_history",
      JSON.stringify([
        { query: "ok", lastUsedAt: 1 },
        { query: "", lastUsedAt: 1 },
        { lastUsedAt: 1 },
        null,
        "nope",
      ]),
    );
    const history = await getSearchHistory();
    expect(history).toEqual([{ query: "ok", lastUsedAt: 1 }]);
  });

  it("returns empty history for invalid JSON", async () => {
    settingsStore.set("search_history", "not json");
    expect(await getSearchHistory()).toEqual([]);
  });

  it("removes a single entry case-insensitively", async () => {
    await recordSearch("budget");
    await recordSearch("invoice");
    await removeSearchHistoryEntry("BUDGET");
    expect((await getSearchHistory()).map((entry) => entry.query)).toEqual(["invoice"]);
  });

  it("clears all history", async () => {
    await recordSearch("budget");
    await clearSearchHistory();
    expect(await getSearchHistory()).toEqual([]);
  });
});

describe("search preferences", () => {
  beforeEach(() => {
    settingsStore.clear();
  });

  it("defaults to all mail and relevance", async () => {
    expect(await getSearchPreferences()).toEqual({ scope: "all", sort: "relevance" });
  });

  it("saves and restores preferences", async () => {
    await saveSearchPreferences({ scope: "accounts", sort: "date" });
    expect(await getSearchPreferences()).toEqual({ scope: "accounts", sort: "date" });
  });

  it("falls back to defaults for invalid values", async () => {
    settingsStore.set("search_prefs", JSON.stringify({ scope: "nonsense", sort: 42 }));
    expect(await getSearchPreferences()).toEqual({ scope: "all", sort: "relevance" });
  });

  it("falls back to defaults for invalid JSON", async () => {
    settingsStore.set("search_prefs", "{");
    expect(await getSearchPreferences()).toEqual({ scope: "all", sort: "relevance" });
  });
});