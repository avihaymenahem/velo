import { useEffect, useRef, useState } from "react";
import { ThreadView } from "../email/ThreadView";
import { useThreadStore, type Thread } from "@/stores/threadStore";
import { useSelectedThreadId } from "@/hooks/useRouteNavigation";
import { useAccountStore } from "@/stores/accountStore";
import {
  getThreadById,
  getThreadByIdGlobal,
  getThreadLabelIds,
  type DbThread,
} from "@/services/db/threads";
import { EmptyState } from "../ui/EmptyState";
import { ReadingPaneIllustration } from "../ui/illustrations";
import { MessageSkeleton } from "../ui/Skeleton";
import { isThreadPriority } from "@/services/db/threadPriorities";
import { useT } from "@/i18n";

function mapDbThread(dbThread: DbThread, labelIds: string[]): Thread {
  return {
    id: dbThread.id,
    accountId: dbThread.account_id,
    subject: dbThread.subject,
    snippet: dbThread.snippet,
    lastMessageAt: dbThread.last_message_at ?? 0,
    messageCount: dbThread.message_count,
    isRead: dbThread.is_read === 1,
    isStarred: dbThread.is_starred === 1,
    isPinned: dbThread.is_pinned === 1,
    isMuted: dbThread.is_muted === 1,
    hasAttachments: dbThread.has_attachments === 1,
    labelIds,
    fromName: dbThread.from_name,
    fromAddress: dbThread.from_address,
    priority: isThreadPriority(dbThread.priority) ? dbThread.priority : null,
    priorityReason: dbThread.priority_reason ?? null,
  };
}

export function ReadingPane() {
  const t = useT();
  const selectedThreadId = useSelectedThreadId();
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const selectedThread = useThreadStore((s) => selectedThreadId ? s.threadMap.get(selectedThreadId) ?? null : null);
  const cacheThread = useThreadStore((s) => s.cacheThread);
  // Tracks the last thread id we tried to load, so we don't retry in a loop for
  // a thread that genuinely does not exist.
  const inFlightRef = useRef<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  // The reading pane must not depend on the currently loaded list: a thread can
  // be absent from `threadMap` because it was recategorized out of the active
  // view by a background sync, opened from search results, or reached via a
  // deep link. Resolve it from the DB so clicking it always opens.
  useEffect(() => {
    if (!selectedThreadId || selectedThread) return;
    if (inFlightRef.current === selectedThreadId) return;

    inFlightRef.current = selectedThreadId;
    setNotFound(false);
    let cancelled = false;

    (async () => {
      try {
        const dbThread =
          (activeAccountId
            ? await getThreadById(activeAccountId, selectedThreadId)
            : undefined) ?? (await getThreadByIdGlobal(selectedThreadId));
        if (cancelled) return;
        if (!dbThread) {
          setNotFound(true);
          return;
        }
        const labelIds = await getThreadLabelIds(dbThread.account_id, selectedThreadId);
        if (cancelled) return;
        cacheThread(mapDbThread(dbThread, labelIds));
      } catch (err) {
        console.error("Failed to load thread for reading pane:", err);
        if (!cancelled) setNotFound(true);
      } finally {
        if (inFlightRef.current === selectedThreadId) inFlightRef.current = null;
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedThreadId, selectedThread, activeAccountId, cacheThread]);

  if (!selectedThread) {
    // A thread is selected but not yet in the map — resolve it from the DB
    // rather than showing the empty state.
    if (selectedThreadId && !notFound) {
      return (
        <div className="flex-1 flex flex-col bg-bg-primary/50 glass-panel overflow-hidden">
          <MessageSkeleton />
          <MessageSkeleton />
          <MessageSkeleton />
        </div>
      );
    }
    return (
      <div className="flex-1 flex flex-col bg-bg-primary/50 glass-panel">
        <EmptyState illustration={ReadingPaneIllustration} title="Velo" subtitle={t("Select an email to read")} />
      </div>
    );
  }

  return (
    <div className="flex-1 bg-bg-primary/50 overflow-hidden glass-panel">
      <ThreadView thread={selectedThread} />
    </div>
  );
}
