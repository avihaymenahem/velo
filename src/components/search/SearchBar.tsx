import { Fragment, useState, useRef, useCallback, useEffect } from "react";
import { useAccountStore } from "@/stores/accountStore";
import { useThreadStore } from "@/stores/threadStore";
import { useSmartFolderStore } from "@/stores/smartFolderStore";
import { useLabelStore } from "@/stores/labelStore";
import { getAllContacts } from "@/services/db/contacts";
import {
  buildContactSuggestions,
  buildHistorySuggestions,
  buildLabelSuggestions,
  getOperatorSuggestions,
  getStaticValueSuggestions,
  getSuggestionContext,
  type SuggestionContext,
  type SuggestionDescriptor,
} from "@/services/search/searchSuggestions";
import {
  clearSearchHistory,
  getSearchHistory,
  recordSearch,
  removeSearchHistoryEntry,
  type SearchHistoryEntry,
} from "@/services/search/searchHistory";
import { InputDialog } from "@/components/ui/InputDialog";
import { Search, X, FolderPlus, Filter, User, Tag, Check, Clock } from "lucide-react";
import { useT } from "@/i18n";

function SuggestionIcon({ kind }: { kind: SuggestionDescriptor["kind"] }) {
  if (kind === "contact") return <User size={13} className="shrink-0 text-text-tertiary" />;
  if (kind === "label") return <Tag size={13} className="shrink-0 text-text-tertiary" />;
  if (kind === "operator") return <Filter size={13} className="shrink-0 text-text-tertiary" />;
  if (kind === "history") return <Clock size={13} className="shrink-0 text-text-tertiary" />;
  return <Check size={13} className="shrink-0 text-text-tertiary" />;
}

export function SearchBar() {
  const t = useT();
  const searchQuery = useThreadStore((s) => s.searchQuery);
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const labels = useLabelStore((s) => s.labels);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const contextRef = useRef<SuggestionContext | null>(null);
  const requestRef = useRef(0);
  const suppressFocusRef = useRef(false);
  const historyRef = useRef<SearchHistoryEntry[]>([]);
  const contactsRef = useRef<Awaited<ReturnType<typeof getAllContacts>> | null>(null);

  const [showSaveModal, setShowSaveModal] = useState(false);
  const [open, setOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<SuggestionDescriptor[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);

  const loadHistory = useCallback(async () => {
    try {
      historyRef.current = await getSearchHistory();
    } catch {
      historyRef.current = [];
    }
  }, []);

  // Contacts change slowly; cache the top candidates for the session so typo
  // matching works locally instead of relying on a LIKE query at every keystroke.
  const loadContactCandidates = useCallback(async () => {
    if (contactsRef.current) return contactsRef.current;
    const contacts = await getAllContacts(200);
    contactsRef.current = contacts;
    return contacts;
  }, []);

  const refresh = useCallback(
    (value: string, caret: number) => {
      const ctx = getSuggestionContext(value, caret);
      contextRef.current = ctx;

      if (ctx.kind === "none") {
        setOpen(false);
        setSuggestions([]);
        return;
      }

      if (ctx.kind === "operator") {
        const operators = getOperatorSuggestions(ctx.prefix);
        const list =
          value.trim() === ""
            ? [...buildHistorySuggestions(historyRef.current), ...operators]
            : operators;
        setSuggestions(list);
        setActiveIndex(0);
        setOpen(list.length > 0);
        return;
      }

      const operator = ctx.operator!;

      if (operator === "from" || operator === "to") {
        const request = ++requestRef.current;
        setSuggestions([]);
        setActiveIndex(0);
        setOpen(true);
        loadContactCandidates()
          .then((contacts) => {
            if (requestRef.current !== request) return;
            const list = buildContactSuggestions(operator, contacts, 6, ctx.prefix);
            setSuggestions(list);
            setActiveIndex(0);
            setOpen(list.length > 0);
          })
          .catch((err) => {
            console.error("Contact suggestions failed:", err);
            if (requestRef.current === request) {
              setSuggestions([]);
              setOpen(false);
            }
          });
        return;
      }

      const list =
        operator === "label"
          ? buildLabelSuggestions(labels, ctx.prefix)
          : getStaticValueSuggestions(operator, ctx.prefix);

      setSuggestions(list);
      setActiveIndex(0);
      setOpen(list.length > 0);
    },
    [labels, loadContactCandidates],
  );

  const applySuggestion = useCallback(
    (suggestion: SuggestionDescriptor) => {
      const input = inputRef.current;
      const current = useThreadStore.getState().searchQuery;
      const caret = input?.selectionStart ?? current.length;
      const ctx = getSuggestionContext(current, caret);
      if (ctx.kind === "none") {
        setOpen(false);
        return;
      }

      const nextValue = current.slice(0, ctx.tokenStart) + suggestion.insert + current.slice(ctx.tokenEnd);
      const nextCaret = ctx.tokenStart + suggestion.insert.length;
      useThreadStore.getState().setSearchQuery(nextValue);

      if (suggestion.kind === "operator") {
        // Keep suggestions open so the operator's value can be picked next.
        requestAnimationFrame(() => {
          if (!input) return;
          input.focus();
          input.setSelectionRange(nextCaret, nextCaret);
          refresh(nextValue, nextCaret);
        });
        return;
      }

      // A complete filter/value was chosen; remember it as a recent search.
      void recordSearch(nextValue);

      requestRef.current++;
      setOpen(false);
      setSuggestions([]);
      requestAnimationFrame(() => {
        input?.focus();
        input?.setSelectionRange(nextCaret, nextCaret);
      });
    },
    [refresh],
  );

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const handleSaveAsSmartFolder = useCallback(() => {
    if (useThreadStore.getState().searchQuery.trim().length < 2) return;
    setShowSaveModal(true);
  }, []);

  const handleChange = useCallback((value: string) => {
    useThreadStore.getState().setSearchQuery(value);
  }, []);

  const handleInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value;
    handleChange(value);
    refresh(value, event.target.selectionStart ?? value.length);
  };

  const handleFocus = () => {
    if (suppressFocusRef.current) {
      suppressFocusRef.current = false;
      return;
    }
    const value = useThreadStore.getState().searchQuery;
    const caret = inputRef.current?.selectionStart ?? value.length;
    refresh(value, caret);

    // Load recent searches asynchronously, then refresh the empty-input list so
    // history appears above the operator completions.
    if (value.trim() === "") {
      void loadHistory().then(() => {
        const current = useThreadStore.getState().searchQuery;
        if (document.activeElement === inputRef.current && current.trim() === "") {
          refresh(current, inputRef.current?.selectionStart ?? 0);
        }
      });
    }
  };

  const handleClear = useCallback(() => {
    suppressFocusRef.current = true;
    useThreadStore.getState().clearSearch();
    setOpen(false);
    setSuggestions([]);
    inputRef.current?.focus();
    queueMicrotask(() => {
      suppressFocusRef.current = false;
    });
  }, []);

  const handleClearHistory = useCallback(() => {
    void clearSearchHistory()
      .then(() => {
        historyRef.current = [];
        const value = useThreadStore.getState().searchQuery;
        refresh(value, inputRef.current?.selectionStart ?? value.length);
      })
      .catch(() => {});
  }, [refresh]);

  const handleRemoveHistoryEntry = useCallback(
    (entry: SuggestionDescriptor) => {
      void removeSearchHistoryEntry(entry.insert)
        .then(() => {
          historyRef.current = historyRef.current.filter(
            (item) => item.query.toLowerCase() !== entry.insert.toLowerCase(),
          );
          const value = useThreadStore.getState().searchQuery;
          refresh(value, inputRef.current?.selectionStart ?? value.length);
        })
        .catch(() => {});
    },
    [refresh],
  );

  const handleCaretMove = () => {
    const input = inputRef.current;
    if (!input) return;
    refresh(input.value, input.selectionStart ?? input.value.length);
  };

  const handleKeyUp = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
      handleCaretMove();
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (open && suggestions.length > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((index) => (index + 1) % suggestions.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((index) => (index - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        const suggestion = suggestions[activeIndex];
        if (suggestion) {
          event.preventDefault();
          applySuggestion(suggestion);
          return;
        }
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        return;
      }
    }

    // A plain Enter on free text means "run this search now" — remember it.
    if (event.key === "Enter") {
      const query = useThreadStore.getState().searchQuery;
      if (query.trim().length >= 2) void recordSearch(query);
    }

    if (event.key === "Escape") {
      useThreadStore.getState().clearSearch();
      setOpen(false);
      inputRef.current?.blur();
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <Search
        size={14}
        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-tertiary pointer-events-none"
      />
      <input
        ref={inputRef}
        type="text"
        value={searchQuery}
        onChange={handleInput}
        onFocus={handleFocus}
        onClick={handleCaretMove}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        placeholder={t("Search... (from: to: has:attachment)")}
        role="combobox"
        aria-expanded={open && suggestions.length > 0}
        aria-autocomplete="list"
        aria-controls="search-suggestions"
        className="w-full bg-bg-tertiary text-text-primary text-sm pl-8 pr-14 py-1.5 rounded-md border border-border-primary focus:border-accent focus:outline-none placeholder:text-text-tertiary"
      />
      {searchQuery && (
        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
          {searchQuery.trim().length >= 2 && (
            <button
              onClick={handleSaveAsSmartFolder}
              className="text-text-tertiary hover:text-accent transition-colors"
              title={t("Save as Smart Folder")}
            >
              <FolderPlus size={14} />
            </button>
          )}
          <button
            onClick={handleClear}
            className="text-text-tertiary hover:text-text-primary transition-colors"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {open && suggestions.length > 0 && (
        <div
          id="search-suggestions"
          role="listbox"
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-md border border-border-primary bg-bg-primary shadow-lg py-1"
        >
          {suggestions.map((suggestion, index) => (
            <Fragment key={suggestion.id}>
              {suggestion.kind === "history" &&
                suggestions[index - 1]?.kind !== "history" && (
                  <div
                    role="presentation"
                    className="px-2.5 pt-1.5 pb-0.5 text-[10px] font-medium uppercase tracking-wide text-text-tertiary"
                  >
                    {t("Recent searches")}
                  </div>
                )}
              {suggestion.kind === "operator" &&
                suggestions[index - 1]?.kind === "history" && (
                  <div
                    role="presentation"
                    className="px-2.5 pt-1.5 pb-0.5 text-[10px] font-medium uppercase tracking-wide text-text-tertiary"
                  >
                    {t("Operators")}
                  </div>
                )}
              <div
                role="option"
                aria-selected={index === activeIndex}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => applySuggestion(suggestion)}
                className={`group flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left text-sm transition-colors ${
                  index === activeIndex
                    ? "bg-accent-light text-accent-hover"
                    : "text-text-primary hover:bg-bg-secondary"
                }`}
              >
                <SuggestionIcon kind={suggestion.kind} />
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="truncate font-medium">
                    {suggestion.labelKey ? t(suggestion.labelKey) : suggestion.label}
                  </span>
                  {(suggestion.detailKey || suggestion.detail) && (
                    <span className="ml-auto truncate text-xs text-text-tertiary">
                      {suggestion.detailKey ? t(suggestion.detailKey) : suggestion.detail}
                    </span>
                  )}
                </span>
                {suggestion.kind === "history" && (
                  <span
                    role="button"
                    tabIndex={-1}
                    aria-label={t("Remove from history")}
                    title={t("Remove from history")}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                    }}
                    onClick={(event) => {
                      event.stopPropagation();
                      handleRemoveHistoryEntry(suggestion);
                    }}
                    className="shrink-0 rounded p-0.5 text-text-tertiary opacity-0 transition-opacity hover:text-text-primary group-hover:opacity-100"
                  >
                    <X size={12} />
                  </span>
                )}
              </div>
            </Fragment>
          ))}
          <div className="flex items-center justify-between gap-2 border-t border-border-secondary px-2.5 py-1 text-[11px] text-text-tertiary">
            <span className="truncate">{t("Navigate: ↑↓ · Insert: Enter · Close: Esc")}</span>
            {suggestions.some((suggestion) => suggestion.kind === "history") && (
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={handleClearHistory}
                className="shrink-0 text-text-tertiary hover:text-accent transition-colors"
              >
                {t("Clear history")}
              </button>
            )}
          </div>
        </div>
      )}

      <InputDialog
        isOpen={showSaveModal}
        onClose={() => setShowSaveModal(false)}
        onSubmit={(values) => {
          useSmartFolderStore.getState().createFolder(values.name!.trim(), useThreadStore.getState().searchQuery.trim(), activeAccountId ?? undefined);
        }}
        title={t("Save as Smart Folder")}
        fields={[
          { key: "name", label: t("Name"), defaultValue: searchQuery.trim() },
        ]}
        submitLabel={t("Save")}
      />
    </div>
  );
}