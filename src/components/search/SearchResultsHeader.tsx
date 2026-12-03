import { useThreadStore } from "@/stores/threadStore";
import { useT } from "@/i18n";
import { saveSearchPreferences } from "@/services/search/searchHistory";
import { SearchFilterChips } from "./SearchFilterChips";

export function SearchResultsHeader() {
  const t = useT();
  const searchTotal = useThreadStore((s) => s.searchTotal);
  const searchLoading = useThreadStore((s) => s.searchLoading);
  const searchScope = useThreadStore((s) => s.searchScope);
  const searchSort = useThreadStore((s) => s.searchSort);
  const setSearchScope = useThreadStore((s) => s.setSearchScope);
  const setSearchSort = useThreadStore((s) => s.setSearchSort);

  const handleScopeChange = (scope: "all" | "accounts") => {
    setSearchScope(scope);
    void saveSearchPreferences({ scope, sort: useThreadStore.getState().searchSort });
  };

  const handleSortChange = (sort: "relevance" | "date") => {
    setSearchSort(sort);
    void saveSearchPreferences({ scope: useThreadStore.getState().searchScope, sort });
  };

  return (
    <div className="px-3 py-2 border-b border-border-primary space-y-2">
      <div className="flex items-baseline justify-between gap-2 min-w-0">
        <span className="text-sm font-semibold text-text-primary truncate">
          {t("Search results")}
        </span>
        <span className="text-xs text-text-tertiary shrink-0">
          {searchLoading
            ? t("Searching...")
            : t("{count} conversations", { count: searchTotal })}
        </span>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex items-center rounded-md border border-border-primary overflow-hidden text-xs">
          <button
            onClick={() => handleScopeChange("all")}
            aria-pressed={searchScope === "all"}
            className={`px-2.5 py-1 transition-colors ${
              searchScope === "all"
                ? "bg-accent text-white"
                : "bg-bg-tertiary text-text-secondary hover:bg-bg-hover"
            }`}
          >
            {t("All mail")}
          </button>
          <button
            onClick={() => handleScopeChange("accounts")}
            aria-pressed={searchScope === "accounts"}
            className={`px-2.5 py-1 border-l border-border-primary transition-colors ${
              searchScope === "accounts"
                ? "bg-accent text-white"
                : "bg-bg-tertiary text-text-secondary hover:bg-bg-hover"
            }`}
          >
            {t("All accounts")}
          </button>
        </div>
        <select
          value={searchSort}
          onChange={(e) => handleSortChange(e.target.value as "relevance" | "date")}
          className="bg-bg-tertiary text-text-secondary text-xs rounded-md border border-border-primary px-2 py-1 focus:outline-none focus:border-accent"
        >
          <option value="relevance">{t("Most relevant")}</option>
          <option value="date">{t("Newest first")}</option>
        </select>
      </div>
      <SearchFilterChips />
    </div>
  );
}