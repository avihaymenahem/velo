import { useEffect, useCallback, useMemo, useRef, useState } from "react";
import { CSSTransition } from "react-transition-group";
import { ThreadCard } from "../email/ThreadCard";
import { CategoryTabs } from "../email/CategoryTabs";
import { SearchBar } from "../search/SearchBar";
import { SearchResultsHeader } from "../search/SearchResultsHeader";
import { EmailListSkeleton } from "../ui/Skeleton";
import { useThreadStore, type Thread } from "@/stores/threadStore";
import { useAccountStore } from "@/stores/accountStore";
import { useUIStore, type EmailSort } from "@/stores/uiStore";
import { useActiveLabel, useSelectedThreadId, useActiveCategory } from "@/hooks/useRouteNavigation";
import { navigateToThread, navigateToLabel } from "@/router/navigate";
import { getThreadsForAccount, getThreadsForCategory, getNeedsActionThreads, getThreadLabelIds, deleteThread as deleteThreadFromDb } from "@/services/db/threads";
import { getCategoryDetailsForThreads, getCategoryUnreadCounts } from "@/services/db/threadCategories";
import { isThreadPriority, setThreadPriority } from "@/services/db/threadPriorities";
import { setSenderPriorityOverride } from "@/services/db/senderPriorityOverrides";
import { getActiveFollowUpThreadIds } from "@/services/db/followUpReminders";
import { getBundleRules, getHeldThreadIds, getBundleSummaries, type DbBundleRule } from "@/services/db/bundleRules";
import { getGmailClient } from "@/services/gmail/tokenManager";
import { useLabelStore } from "@/stores/labelStore";
import { useSmartFolderStore } from "@/stores/smartFolderStore";
import { useContextMenuStore } from "@/stores/contextMenuStore";
import { useComposerStore } from "@/stores/composerStore";
import { getMessagesForThread } from "@/services/db/messages";
import { getSmartFolderSearchQuery, mapSmartFolderRows, type SmartFolderRow } from "@/services/search/smartFolderQuery";
import { parseSearchQuery } from "@/services/search/searchParser";
import { recordSearch } from "@/services/search/searchHistory";
import { searchThreads } from "@/services/db/search";
import { getDb } from "@/services/db/connection";
import { ensureFolderSynced } from "@/services/imap/lazySync";
import { UnsyncedFoldersBanner } from "@/components/ui/UnsyncedFoldersBanner";
import { useT } from "@/i18n";
import { Archive, Trash2, X, Ban, Filter, ChevronRight, Package, FolderSearch, ArrowUpDown, Flag, UserCog } from "lucide-react";
import { DigestCard } from "../email/DigestCard";
import { EmptyState } from "../ui/EmptyState";
import {
  InboxClearIllustration,
  NoSearchResultsIllustration,
  NoAccountIllustration,
  GenericEmptyIllustration,
} from "../ui/illustrations";

const PAGE_SIZE = 50;

// Map sidebar labels to Gmail label IDs
const LABEL_MAP: Record<string, string> = {
  inbox: "INBOX",
  starred: "STARRED",
  sent: "SENT",
  drafts: "DRAFT",
  trash: "TRASH",
  spam: "SPAM",
  snoozed: "SNOOZED",
  all: "", // no filter
};

export function EmailList({ width, listRef }: { width?: number; listRef?: React.Ref<HTMLDivElement> }) {
  const t = useT();
  const threads = useThreadStore((s) => s.threads);
  const selectedThreadId = useSelectedThreadId();
  const selectedThreadIds = useThreadStore((s) => s.selectedThreadIds);
  const isLoading = useThreadStore((s) => s.isLoading);
  const setThreads = useThreadStore((s) => s.setThreads);
  const setLoading = useThreadStore((s) => s.setLoading);
  const removeThreads = useThreadStore((s) => s.removeThreads);
  const clearMultiSelect = useThreadStore((s) => s.clearMultiSelect);
  const selectAll = useThreadStore((s) => s.selectAll);
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const isImapAccount = useAccountStore(
    (s) => s.accounts.find((a) => a.id === s.activeAccountId)?.provider === "imap",
  );
  const activeLabel = useActiveLabel();
  const readFilter = useUIStore((s) => s.readFilter);
  const setReadFilter = useUIStore((s) => s.setReadFilter);
  const readingPanePosition = useUIStore((s) => s.readingPanePosition);
  const userLabels = useLabelStore((s) => s.labels);
  const smartFolders = useSmartFolderStore((s) => s.folders);

  // Detect smart folder mode
  const isSmartFolder = activeLabel.startsWith("smart-folder:");
  const smartFolderId = isSmartFolder ? activeLabel.replace("smart-folder:", "") : null;
  const activeSmartFolder = smartFolderId ? smartFolders.find((f) => f.id === smartFolderId) ?? null : null;

  const inboxViewMode = useUIStore((s) => s.inboxViewMode);
  const emailSort = useUIStore((s) => s.emailSort);
  const setEmailSort = useUIStore((s) => s.setEmailSort);
  const routerCategory = useActiveCategory();

  // In split mode, use the router's category; in unified mode, always use "All"
  const activeCategory = inboxViewMode === "split" ? routerCategory : "All";

  // Lazy sync: opening a never-synced IMAP folder triggers an on-demand
  // background sync of that folder (no-op for already-synced folders).
  useEffect(() => {
    if (activeAccountId && activeLabel.startsWith("folder-")) {
      void ensureFolderSynced(activeAccountId, activeLabel);
    }
  }, [activeAccountId, activeLabel]);
  const setActiveCategory = inboxViewMode === "split"
    ? (cat: string) => navigateToLabel("inbox", { category: cat })
    : () => {};

  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [categoryMap, setCategoryMap] = useState<Map<string, string>>(() => new Map());
  const [categoryDetailMap, setCategoryDetailMap] = useState<
    Map<string, { category: string; source: string | null; matchedRuleId: string | null }>
  >(() => new Map());
  const [categoryUnreadCounts, setCategoryUnreadCounts] = useState<Map<string, number>>(() => new Map());
  const [followUpThreadIds, setFollowUpThreadIds] = useState<Set<string>>(() => new Set());
  const [bundleRules, setBundleRules] = useState<DbBundleRule[]>([]);
  const [heldThreadIds, setHeldThreadIds] = useState<Set<string>>(() => new Set());
  const [expandedBundles, setExpandedBundles] = useState<Set<string>>(() => new Set());
  const [bundleSummaries, setBundleSummaries] = useState<Map<string, { count: number; latestSubject: string | null; latestSender: string | null }>>(() => new Map());

  const openMenu = useContextMenuStore((s) => s.openMenu);
  const multiSelectCount = selectedThreadIds.size;

  const openComposer = useComposerStore((s) => s.openComposer);
  const multiSelectBarRef = useRef<HTMLDivElement>(null);

  const handleThreadContextMenu = useCallback((e: React.MouseEvent, threadId: string) => {
    e.preventDefault();
    openMenu("thread", { x: e.clientX, y: e.clientY }, { threadId });
  }, [openMenu]);

  const handleDraftClick = useCallback(async (thread: Thread) => {
    if (!activeAccountId) return;
    try {
      const messages = await getMessagesForThread(activeAccountId, thread.id);
      // Get the last message (the draft)
      const draftMsg = messages[messages.length - 1];
      if (!draftMsg) return;

      // Look up the Gmail draft ID so auto-save can update the existing draft
      let draftId: string | null = null;
      try {
        const client = await getGmailClient(activeAccountId);
        const drafts = await client.listDrafts();
        const match = drafts.find((d) => d.message.id === draftMsg.id);
        if (match) draftId = match.id;
      } catch {
        // If we can't get draft ID, composer will create a new draft on save
      }

      const to = draftMsg.to_addresses
        ? draftMsg.to_addresses.split(",").map((a) => a.trim()).filter(Boolean)
        : [];
      const cc = draftMsg.cc_addresses
        ? draftMsg.cc_addresses.split(",").map((a) => a.trim()).filter(Boolean)
        : [];
      const bcc = draftMsg.bcc_addresses
        ? draftMsg.bcc_addresses.split(",").map((a) => a.trim()).filter(Boolean)
        : [];

      openComposer({
        mode: "new",
        to,
        cc,
        bcc,
        subject: draftMsg.subject ?? "",
        bodyHtml: draftMsg.body_html ?? draftMsg.body_text ?? "",
        threadId: thread.id,
        draftId,
      });
    } catch (err) {
      console.error("Failed to open draft:", err);
    }
  }, [activeAccountId, openComposer]);

  const handleThreadClick = useCallback((thread: Thread) => {
    const searchState = useThreadStore.getState();
    if (searchState.searchActive && searchState.searchQuery.trim().length >= 2) {
      void recordSearch(searchState.searchQuery);
    }
    if (activeLabel === "drafts") {
      handleDraftClick(thread);
    } else {
      navigateToThread(thread.id);
    }
  }, [activeLabel, handleDraftClick]);

  const handleBulkDelete = async () => {
    if (!activeAccountId || multiSelectCount === 0) return;
    const isTrashView = activeLabel === "trash";
    const ids = [...selectedThreadIds];
    removeThreads(ids);
    try {
      const client = await getGmailClient(activeAccountId);
      await Promise.all(ids.map(async (id) => {
        if (isTrashView) {
          await client.deleteThread(id);
          await deleteThreadFromDb(activeAccountId, id);
        } else {
          await client.modifyThread(id, ["TRASH"], ["INBOX"]);
        }
      }));
    } catch (err) {
      console.error("Bulk delete failed:", err);
    }
  };

  const handleBulkArchive = async () => {
    if (!activeAccountId || multiSelectCount === 0) return;
    const ids = [...selectedThreadIds];
    removeThreads(ids);
    try {
      const client = await getGmailClient(activeAccountId);
      await Promise.all(ids.map((id) => client.modifyThread(id, undefined, ["INBOX"])));
    } catch (err) {
      console.error("Bulk archive failed:", err);
    }
  };

  const handleBulkSpam = async () => {
    if (!activeAccountId || multiSelectCount === 0) return;
    const ids = [...selectedThreadIds];
    const isSpamView = activeLabel === "spam";
    removeThreads(ids);
    try {
      const client = await getGmailClient(activeAccountId);
      await Promise.all(ids.map((id) =>
        isSpamView
          ? client.modifyThread(id, ["INBOX"], ["SPAM"])
          : client.modifyThread(id, ["SPAM"], ["INBOX"]),
      ));
    } catch (err) {
      console.error("Bulk spam failed:", err);
    }
  };

  // Bulk downgrade in the needs-action view: mark selected threads fyi, and
  // optionally teach auto-prioritization to remember fyi for these senders.
  const handleBulkMarkFyi = async (rememberSenders: boolean) => {
    if (!activeAccountId || multiSelectCount === 0) return;
    const ids = [...selectedThreadIds];
    try {
      await Promise.all(ids.map((id) => setThreadPriority(activeAccountId, id, "fyi", true)));
      if (rememberSenders) {
        const senders = new Set<string>();
        for (const id of ids) {
          const th = threads.find((t) => t.id === id);
          if (th?.fromAddress) senders.add(th.fromAddress);
        }
        await Promise.all(
          [...senders].map((email) => setSenderPriorityOverride(activeAccountId, email, "fyi")),
        );
      }
      ids.forEach((id) =>
        useThreadStore.getState().updateThread(id, { priority: "fyi", priorityReason: null }),
      );
      if (activeLabel === "needs-action") removeThreads(ids);
      window.dispatchEvent(new Event("velo-sync-done"));
    } catch (err) {
      console.error("Bulk mark as FYI failed:", err);
    }
  };

  const searchQuery = useThreadStore((s) => s.searchQuery);
  const searchActive = useThreadStore((s) => s.searchActive);
  const searchResults = useThreadStore((s) => s.searchResults);
  const searchLoading = useThreadStore((s) => s.searchLoading);
  const searchScope = useThreadStore((s) => s.searchScope);
  const searchSort = useThreadStore((s) => s.searchSort);

  const filteredThreads = useMemo(() => {
    let filtered = threads;
    // Apply read filter
    if (readFilter === "unread") filtered = filtered.filter((t) => !t.isRead);
    else if (readFilter === "read") filtered = filtered.filter((t) => t.isRead);
    // Category filtering is now server-side (Phase 4) — no client-side filter needed
    return filtered;
  }, [threads, readFilter]);

  // Pre-compute bundled category Set for O(1) lookups in filter
  const bundledCategorySet = useMemo(
    () => new Set(bundleRules.map((r) => r.category)),
    [bundleRules],
  );

  // Memoize visible threads (excludes bundled/held threads in "All" inbox view)
  const visibleThreads = useMemo(() => {
    if (activeLabel !== "inbox" || activeCategory !== "All") return filteredThreads;
    return filteredThreads.filter((t) => {
      const cat = categoryMap.get(t.id);
      if (cat && bundledCategorySet.has(cat)) return false;
      if (heldThreadIds.has(t.id)) return false;
      return true;
    });
  }, [filteredThreads, activeLabel, activeCategory, categoryMap, bundledCategorySet, heldThreadIds]);

  const listThreads = searchActive ? searchResults : visibleThreads;

  const highlightTerms = useMemo(() => {
    if (!searchActive) return [];
    const parsed = parseSearchQuery(searchQuery);
    return parsed.freeText
      .split(/\s+/)
      .filter((term) => term.length >= 2);
  }, [searchActive, searchQuery]);

  const mapDbThreads = useCallback(async (dbThreads: Awaited<ReturnType<typeof getThreadsForAccount>>): Promise<Thread[]> => {
    return Promise.all(
      dbThreads.map(async (t) => {
        const labelIds = await getThreadLabelIds(t.account_id, t.id);
        return {
          id: t.id,
          accountId: t.account_id,
          subject: t.subject,
          snippet: t.snippet,
          lastMessageAt: t.last_message_at ?? 0,
          messageCount: t.message_count,
          isRead: t.is_read === 1,
          isStarred: t.is_starred === 1,
          isPinned: t.is_pinned === 1,
          isMuted: t.is_muted === 1,
          hasAttachments: t.has_attachments === 1,
          labelIds,
          fromName: t.from_name,
          fromAddress: t.from_address,
          priority: isThreadPriority(t.priority) ? t.priority : null,
          priorityReason: t.priority_reason ?? null,
        };
      }),
    );
  }, []);

  const loadThreads = useCallback(async () => {
    if (!activeAccountId) {
      setThreads([]);
      return;
    }

    setLoading(true);
    setHasMore(true);
    try {
      // Smart folder query path
      if (isSmartFolder && activeSmartFolder) {
        const { sql, params } = getSmartFolderSearchQuery(
          activeSmartFolder.query,
          activeAccountId,
          PAGE_SIZE,
        );
        const db = await getDb();
        const rows = await db.select<SmartFolderRow[]>(sql, params);
        const mapped = await mapSmartFolderRows(rows);
        setThreads(mapped);
        setHasMore(false); // Smart folders load all at once
      } else {
        let dbThreads;
        if (activeLabel === "needs-action") {
          dbThreads = await getNeedsActionThreads(activeAccountId, PAGE_SIZE, 0);
        } else if (activeLabel === "inbox" && activeCategory !== "All") {
          // Server-side category filtering for inbox
          dbThreads = await getThreadsForCategory(activeAccountId, activeCategory, PAGE_SIZE, 0, emailSort);
        } else {
          const gmailLabelId = LABEL_MAP[activeLabel] ?? activeLabel;
          dbThreads = await getThreadsForAccount(
            activeAccountId,
            gmailLabelId || undefined,
            PAGE_SIZE,
            0,
            emailSort,
          );
        }

        const mapped = await mapDbThreads(dbThreads);
        setThreads(mapped);
        setHasMore(dbThreads.length === PAGE_SIZE);
      }
    } catch (err) {
      console.error("Failed to load threads:", err);
    } finally {
      setLoading(false);
    }
  }, [activeAccountId, activeLabel, activeCategory, isSmartFolder, activeSmartFolder, setThreads, setLoading, mapDbThreads, emailSort]);

  const loadMore = useCallback(async () => {
    if (!activeAccountId || loadingMore || !hasMore) return;

    setLoadingMore(true);
    try {
      const offset = threads.length;
      let dbThreads;
      if (activeLabel === "needs-action") {
        dbThreads = await getNeedsActionThreads(activeAccountId, PAGE_SIZE, offset);
      } else if (activeLabel === "inbox" && activeCategory !== "All") {
        dbThreads = await getThreadsForCategory(activeAccountId, activeCategory, PAGE_SIZE, offset, emailSort);
      } else {
        const gmailLabelId = LABEL_MAP[activeLabel] ?? activeLabel;
        dbThreads = await getThreadsForAccount(
          activeAccountId,
          gmailLabelId || undefined,
          PAGE_SIZE,
          offset,
          emailSort,
        );
      }

      const mapped = await mapDbThreads(dbThreads);
      if (mapped.length > 0) {
        setThreads([...threads, ...mapped]);
      }
      setHasMore(dbThreads.length === PAGE_SIZE);
    } catch (err) {
      console.error("Failed to load more threads:", err);
    } finally {
      setLoadingMore(false);
    }
  }, [activeAccountId, activeLabel, activeCategory, threads, loadingMore, hasMore, setThreads, mapDbThreads, emailSort]);

  useEffect(() => {
    loadThreads();
  }, [loadThreads]);

  // Clear the active search when navigating to a different account/folder/category.
  useEffect(() => {
    useThreadStore.getState().clearSearch();
  }, [activeAccountId, activeLabel, activeCategory]);

  // Thread-level full-text search, debounced. Searches every folder of the
  // current account, or every account when scope is "accounts".
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      if (useThreadStore.getState().searchActive) {
        useThreadStore.getState().setSearchActive(false);
        useThreadStore.getState().setSearchResults([], 0);
      }
      return;
    }

    useThreadStore.getState().setSearchActive(true);
    useThreadStore.getState().setSearchLoading(true);

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const { searchScope: scope, searchSort: sort } = useThreadStore.getState();
        const { threads: results, total } = await searchThreads(q, {
          accountId: scope === "accounts" ? undefined : (activeAccountId ?? undefined),
          sort,
          limit: 100,
        });
        if (!cancelled) useThreadStore.getState().setSearchResults(results, total);
      } catch (err) {
        console.error("Search failed:", err);
        if (!cancelled) useThreadStore.getState().setSearchResults([], 0);
      } finally {
        if (!cancelled) useThreadStore.getState().setSearchLoading(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, activeAccountId, searchScope, searchSort]);

  // Stable thread ID key — only changes when the actual set of thread IDs changes, not on every array reference
  const threadIdKey = useMemo(() => threads.map((t) => t.id).join(","), [threads]);

  // Load all thread metadata (categories, unread counts, follow-ups, bundles) in one coordinated effect
  useEffect(() => {
    let cancelled = false;

    if (!activeAccountId) {
      setCategoryMap(new Map());
      setCategoryUnreadCounts(new Map());
      setFollowUpThreadIds(new Set());
      setBundleRules([]);
      setHeldThreadIds(new Set());
      setBundleSummaries(new Map());
      return;
    }

    const threadIds = threadIdKey ? threadIdKey.split(",") : [];
    const isInbox = activeLabel === "inbox";
    const isAllCategory = activeCategory === "All";

    const loadMetadata = async () => {
      try {
        // Build all promises based on current view
        const promises: Promise<void>[] = [];

        // Categories (only for inbox "All" tab with threads)
        if (isInbox && isAllCategory && threadIds.length > 0) {
          promises.push(
            getCategoryDetailsForThreads(activeAccountId, threadIds).then((result) => {
              if (!cancelled) {
                const catMap = new Map<string, string>();
                result.forEach((value, key) => catMap.set(key, value.category));
                setCategoryMap(catMap);
                setCategoryDetailMap(result);
              }
            }),
          );
        } else {
          setCategoryMap(new Map());
        }

        // Unread counts (only for inbox)
        if (isInbox) {
          promises.push(
            getCategoryUnreadCounts(activeAccountId).then((result) => {
              if (!cancelled) setCategoryUnreadCounts(result);
            }),
          );
        } else {
          setCategoryUnreadCounts(new Map());
        }

        // Follow-up indicators
        if (threadIds.length > 0) {
          promises.push(
            getActiveFollowUpThreadIds(activeAccountId, threadIds).then((result) => {
              if (!cancelled) setFollowUpThreadIds(result);
            }).catch(() => {
              if (!cancelled) setFollowUpThreadIds(new Set());
            }),
          );
        } else {
          setFollowUpThreadIds(new Set());
        }

        // Bundle rules + held threads (only for inbox)
        if (isInbox) {
          promises.push(
            getBundleRules(activeAccountId).then(async (rules) => {
              if (cancelled) return;
              const bundled = rules.filter((r) => r.is_bundled);
              setBundleRules(bundled);
              // Batch-fetch all summaries in 2 queries instead of 2N
              if (bundled.length > 0) {
                const summaries = await getBundleSummaries(activeAccountId, bundled.map((r) => r.category)).catch(() => new Map());
                if (!cancelled) setBundleSummaries(summaries);
              } else {
                if (!cancelled) setBundleSummaries(new Map());
              }
            }).catch(() => {
              if (!cancelled) setBundleRules([]);
            }),
          );
          promises.push(
            getHeldThreadIds(activeAccountId).then((result) => {
              if (!cancelled) setHeldThreadIds(result);
            }).catch(() => {
              if (!cancelled) setHeldThreadIds(new Set());
            }),
          );
        } else {
          setBundleRules([]);
          setHeldThreadIds(new Set());
          setBundleSummaries(new Map());
        }

        await Promise.all(promises);
      } catch (err) {
        console.error("Failed to load thread metadata:", err);
      }
    };

    loadMetadata();
    return () => { cancelled = true; };
  }, [threadIdKey, activeLabel, activeCategory, activeAccountId]);

  // Auto-scroll selected thread into view (triggered by keyboard navigation)
  useEffect(() => {
    if (!selectedThreadId || !scrollContainerRef.current) return;
    const el = scrollContainerRef.current.querySelector(`[data-thread-id="${CSS.escape(selectedThreadId)}"]`);
    if (el) {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [selectedThreadId]);

  // Listen for sync completion to reload (debounced to avoid waterfall from multiple emitters)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const handler = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loadThreads(), 500);
    };
    window.addEventListener("velo-sync-done", handler);
    return () => {
      window.removeEventListener("velo-sync-done", handler);
      if (timer) clearTimeout(timer);
    };
  }, [loadThreads, activeAccountId, activeLabel]);

  // Infinite scroll: load more when near bottom
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const handleScroll = () => {
      const { scrollTop, scrollHeight, clientHeight } = container;
      if (scrollHeight - scrollTop - clientHeight < 200) {
        loadMore();
      }
    };

    container.addEventListener("scroll", handleScroll, { passive: true });
    return () => container.removeEventListener("scroll", handleScroll);
  }, [loadMore]);

  return (
    <div
      ref={listRef}
      className={`flex flex-col bg-bg-secondary/50 glass-panel ${
        readingPanePosition === "right"
          ? "min-w-[240px] shrink-0"
          : readingPanePosition === "bottom"
            ? "w-full border-b border-border-primary h-[40%] min-h-[200px]"
            : "w-full flex-1"
      }`}
      style={readingPanePosition === "right" && width ? { width } : undefined}
    >
      {/* Search */}
      <div className="px-3 py-2 border-b border-border-secondary">
        <SearchBar />
      </div>

      {/* Header */}
      {searchActive ? (
        <SearchResultsHeader />
      ) : (
      <div className="px-4 py-2 border-b border-border-primary flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-text-primary capitalize flex items-center gap-1.5">
            {isSmartFolder && <FolderSearch size={14} className="text-accent shrink-0" />}
            {isSmartFolder
              ? activeSmartFolder?.name ?? t("Smart Folder")
              : activeLabel === "inbox" && inboxViewMode === "split" && activeCategory !== "All"
                ? t("Inbox — {category}", { category: t(activeCategory) })
                : activeLabel === "needs-action"
                  ? t("Needs Action")
                  : LABEL_MAP[activeLabel] !== undefined
                    ? t(activeLabel)
                    : userLabels.find((l) => l.id === activeLabel)?.name ?? activeLabel}
          </h2>
          <span className="text-xs text-text-tertiary">
            {t("{count} conversations", { count: filteredThreads.length })}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <select
            value={emailSort}
            onChange={(e) => setEmailSort(e.target.value as EmailSort)}
            title={t("Sort")}
            className="text-xs bg-bg-tertiary text-text-secondary px-2 py-1 rounded border border-border-primary max-w-[7.5rem]"
          >
            <option value="date">{t("Newest first")}</option>
            <option value="priority">{t("By priority")}</option>
          </select>
          <ArrowUpDown size={13} className="text-text-tertiary shrink-0" />
          <select
            value={readFilter}
            onChange={(e) => setReadFilter(e.target.value as "all" | "read" | "unread")}
            className="text-xs bg-bg-tertiary text-text-secondary px-2 py-1 rounded border border-border-primary"
          >
            <option value="all">{t("All")}</option>
            <option value="unread">{t("Unread")}</option>
            <option value="read">{t("Read")}</option>
          </select>
        </div>
      </div>
      )}

      {/* Category tabs (inbox + split mode only) */}
      {!searchActive && activeLabel === "inbox" && inboxViewMode === "split" && (
        <CategoryTabs
          activeCategory={activeCategory}
          onCategoryChange={setActiveCategory}
          unreadCounts={Object.fromEntries(categoryUnreadCounts)}
          aiGenerated={isImapAccount}
        />
      )}

      {/* Daily digest card (needs-action view only) */}
      {!searchActive && activeLabel === "needs-action" && activeAccountId && (
        <DigestCard accountId={activeAccountId} />
      )}

      {/* Multi-select action bar */}
      <CSSTransition nodeRef={multiSelectBarRef} in={multiSelectCount > 0} timeout={150} classNames="slide-down" unmountOnExit>
        <div ref={multiSelectBarRef} className="px-3 py-2 border-b border-border-primary bg-accent/5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-text-primary">
              {t("{count} selected", { count: multiSelectCount })}
            </span>
            {multiSelectCount < listThreads.length && (
              <button
                onClick={selectAll}
                className="text-xs text-accent hover:text-accent-hover transition-colors"
              >
                {t("Select all")}
              </button>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={handleBulkArchive}
              title={t("Archive selected")}
              className="p-1.5 text-text-secondary hover:text-text-primary hover:bg-bg-hover rounded transition-colors"
            >
              <Archive size={14} />
            </button>
            <button
              onClick={handleBulkDelete}
              title={t("Delete selected")}
              className="p-1.5 text-text-secondary hover:text-error hover:bg-bg-hover rounded transition-colors"
            >
              <Trash2 size={14} />
            </button>
            <button
              onClick={handleBulkSpam}
              title={activeLabel === "spam" ? t("Not spam") : t("Report spam")}
              className="p-1.5 text-text-secondary hover:text-text-primary hover:bg-bg-hover rounded transition-colors"
            >
              <Ban size={14} />
            </button>
            {activeLabel === "needs-action" && (
              <>
                <button
                  onClick={() => handleBulkMarkFyi(false)}
                  title={t("Mark as FYI")}
                  className="p-1.5 text-text-secondary hover:text-text-primary hover:bg-bg-hover rounded transition-colors"
                >
                  <Flag size={14} />
                </button>
                <button
                  onClick={() => handleBulkMarkFyi(true)}
                  title={t("Mark as FYI and remember senders")}
                  className="p-1.5 text-text-secondary hover:text-text-primary hover:bg-bg-hover rounded transition-colors"
                >
                  <UserCog size={14} />
                </button>
              </>
            )}
            <button
              onClick={clearMultiSelect}
              title={t("Clear selection")}
              className="p-1.5 text-text-secondary hover:text-text-primary hover:bg-bg-hover rounded transition-colors"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      </CSSTransition>

      {/* Search completeness hint: results only cover synced IMAP folders */}
      <UnsyncedFoldersBanner accountId={activeAccountId} />

      {/* Thread list */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto">
        {(isLoading && !searchActive && threads.length === 0) ||
        (searchActive && searchLoading && searchResults.length === 0) ? (
          <EmailListSkeleton />
        ) : listThreads.length === 0 && (searchActive || bundleRules.length === 0) ? (
          <EmptyStateForContext
            searchQuery={searchActive ? searchQuery : null}
            activeAccountId={activeAccountId}
            activeLabel={activeLabel}
            readFilter={readFilter}
            activeCategory={activeCategory}
          />
        ) : (
          <>
            {/* Bundle rows for "All" inbox view */}
            {!searchActive && activeLabel === "inbox" && activeCategory === "All" && bundleRules.map((rule) => {
              const summary = bundleSummaries.get(rule.category);
              if (!summary || summary.count === 0) return null;
              const isExpanded = expandedBundles.has(rule.category);
              const bundledThreads = isExpanded
                ? filteredThreads.filter((t) => categoryMap.get(t.id) === rule.category)
                : [];
              return (
                <div key={`bundle-${rule.category}`}>
                  <button
                    onClick={() => {
                      setExpandedBundles((prev) => {
                        const next = new Set(prev);
                        if (next.has(rule.category)) next.delete(rule.category);
                        else next.add(rule.category);
                        return next;
                      });
                    }}
                    className="w-full text-left px-4 py-3 border-b border-border-secondary hover:bg-bg-hover transition-colors flex items-center gap-3"
                  >
                    <div className="w-9 h-9 rounded-full bg-accent/15 flex items-center justify-center shrink-0">
                      <Package size={16} className="text-accent" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-text-primary">
                          {rule.category}
                        </span>
                        <span className="text-xs bg-accent/15 text-accent px-1.5 rounded-full">
                          {summary.count}
                        </span>
                      </div>
                      <span className="text-xs text-text-tertiary truncate block mt-0.5">
                        {summary.latestSender && `${summary.latestSender}: `}{summary.latestSubject ?? ""}
                      </span>
                    </div>
                    <ChevronRight
                      size={14}
                      className={`text-text-tertiary transition-transform shrink-0 ${isExpanded ? "rotate-90" : ""}`}
                    />
                  </button>
                  {isExpanded && bundledThreads.map((thread) => (
                    <div key={thread.id} className="pl-4">
                      <ThreadCard
                        thread={thread}
                        isSelected={thread.id === selectedThreadId}
                        onClick={handleThreadClick}
                        onContextMenu={handleThreadContextMenu}
                        category={rule.category}
                        hasFollowUp={followUpThreadIds.has(thread.id)}
                      />
                    </div>
                  ))}
                </div>
              );
            })}
            {listThreads.map((thread, idx) => {
              const prevThread = idx > 0 ? listThreads[idx - 1] : undefined;
              const showDivider = !searchActive && prevThread?.isPinned && !thread.isPinned;
              return (
                <div
                  key={thread.id}
                  data-thread-id={thread.id}
                  className={idx < 15 ? "stagger-in" : undefined}
                  style={idx < 15 ? { animationDelay: `${idx * 30}ms` } : undefined}
                >
                  {showDivider && (
                    <div className="px-4 py-1.5 text-xs font-medium text-text-tertiary uppercase tracking-wider bg-bg-tertiary/50 border-b border-border-secondary">
                      {t("Other emails")}
                    </div>
                  )}
                  <ThreadCard
                    thread={thread}
                    isSelected={thread.id === selectedThreadId}
                    onClick={handleThreadClick}
                    onContextMenu={handleThreadContextMenu}
                    category={categoryMap.get(thread.id)}
                    categorySource={categoryDetailMap.get(thread.id)?.source ?? null}
                    showCategoryBadge={!searchActive && activeLabel === "inbox" && activeCategory === "All"}
                    hasFollowUp={followUpThreadIds.has(thread.id)}
                    showPriorityReason={activeLabel === "needs-action"}
                    highlightTerms={searchActive ? highlightTerms : undefined}
                  />
                </div>
              );
            })}
            {!searchActive && loadingMore && (
              <div className="px-4 py-3 text-center text-xs text-text-tertiary">
                {t("Loading more...")}
              </div>
            )}
            {!searchActive && !hasMore && threads.length > PAGE_SIZE && (
              <div className="px-4 py-3 text-center text-xs text-text-tertiary">
                {t("All conversations loaded")}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function EmptyStateForContext({
  searchQuery,
  activeAccountId,
  activeLabel,
  readFilter,
  activeCategory,
}: {
  searchQuery: string | null;
  activeAccountId: string | null;
  activeLabel: string;
  readFilter: string;
  activeCategory: string;
}) {
  const t = useT();
  if (searchQuery) {
    return <EmptyState illustration={NoSearchResultsIllustration} title={t("No results found")} subtitle={t("Try a different search term")} />;
  }
  if (readFilter !== "all") {
    const filterName = readFilter === "unread" ? t("Unread") : t("Read");
    return <EmptyState icon={Filter} title={t("No {filter} emails", { filter: filterName })} subtitle={t("Try changing the filter")} />;
  }
  if (!activeAccountId) {
    return <EmptyState illustration={NoAccountIllustration} title={t("No account connected")} subtitle={t("Add an email account to get started")} />;
  }

  switch (activeLabel) {
    case "inbox":
      if (activeCategory !== "All") {
        const categoryMessages: Record<string, { title: string; subtitle: string }> = {
          Primary: { title: t("Primary is clear"), subtitle: t("No important conversations") },
          Updates: { title: t("No updates"), subtitle: t("Notifications and transactional emails appear here") },
          Promotions: { title: t("No promotions"), subtitle: t("Marketing and promotional emails appear here") },
          Social: { title: t("No social emails"), subtitle: t("Social network notifications appear here") },
          Newsletters: { title: t("No newsletters"), subtitle: t("Newsletters and subscriptions appear here") },
        };
        const msg = categoryMessages[activeCategory];
        if (msg) return <EmptyState illustration={InboxClearIllustration} title={msg.title} subtitle={msg.subtitle} />;
      }
      return <EmptyState illustration={InboxClearIllustration} title={t("You're all caught up")} subtitle={t("No new conversations")} />;
    case "starred":
      return <EmptyState illustration={GenericEmptyIllustration} title={t("No starred conversations")} subtitle={t("Star emails to find them here")} />;
    case "snoozed":
      return <EmptyState illustration={GenericEmptyIllustration} title={t("No snoozed emails")} subtitle={t("Snoozed emails will appear here")} />;
    case "sent":
      return <EmptyState illustration={GenericEmptyIllustration} title={t("No sent messages")} />;
    case "drafts":
      return <EmptyState illustration={GenericEmptyIllustration} title={t("No drafts")} />;
    case "trash":
      return <EmptyState illustration={GenericEmptyIllustration} title={t("Trash is empty")} />;
    case "spam":
      return <EmptyState illustration={GenericEmptyIllustration} title={t("No spam")} subtitle={t("Looking good!")} />;
    case "all":
      return <EmptyState illustration={GenericEmptyIllustration} title={t("No emails yet")} />;
    case "needs-action":
      return <EmptyState illustration={InboxClearIllustration} title={t("Nothing needs your attention")} subtitle={t("Emails marked urgent or needing action will appear here")} />;
    default:
      if (activeLabel.startsWith("smart-folder:")) {
        return <EmptyState icon={FolderSearch} title={t("No matching emails")} subtitle={t("Try adjusting the smart folder query")} />;
      }
      return <EmptyState illustration={GenericEmptyIllustration} title={t("Nothing here")} subtitle={t("No conversations with this label")} />;
  }
}
