import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
  registerActionTypes,
  onAction,
} from "@tauri-apps/plugin-notification";
import { getSetting } from "../db/settings";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { useComposerStore } from "../../stores/composerStore";
import { navigateToLabel } from "../../router/navigate";
import { normalizeEmail } from "@/utils/emailUtils";
import { t } from "@/i18n";

let initialized = false;
let notificationsEnabled = true;

interface NotificationContext {
  threadId?: string;
  accountId?: string;
  fromAddress?: string;
  subject?: string;
}

let lastNotificationContext: NotificationContext | null = null;
const recentContexts = new Map<string, NotificationContext>();

async function showAndFocusMainWindow(): Promise<void> {
  const mainWindow = await WebviewWindow.getByLabel("main");
  if (mainWindow) {
    await mainWindow.show();
    await mainWindow.setFocus();
  }
}

/**
 * Initialize notification permissions and action types.
 */
export async function initNotifications(): Promise<void> {
  if (initialized) return;
  initialized = true;

  const setting = await getSetting("notifications_enabled");
  notificationsEnabled = setting !== "false";

  if (!notificationsEnabled) return;

  let granted = await isPermissionGranted();
  if (!granted) {
    const permission = await requestPermission();
    granted = permission === "granted";
  }

  if (!granted) {
    notificationsEnabled = false;
    return;
  }

  // Register action types and handlers (not available on all platforms)
  try {
    await registerActionTypes([
      {
        id: "default",
        actions: [],
      },
      {
        id: "email",
        actions: [
          { id: "reply", title: t("Reply") },
          { id: "archive", title: t("Archive") },
        ],
      },
    ]);

    await onAction(async (event) => {
      const actionId = event.actionTypeId;
      const ctx = lastNotificationContext;

      if (actionId === "reply" && ctx?.threadId && ctx?.accountId) {
        await showAndFocusMainWindow();
        useComposerStore.getState().openComposer({
          mode: "reply",
          to: ctx.fromAddress ? [ctx.fromAddress] : [],
          subject: ctx.subject ? `Re: ${ctx.subject}` : "",
          threadId: ctx.threadId,
        });
      } else if (actionId === "archive" && ctx?.threadId && ctx?.accountId) {
        try {
          const { archiveThread } = await import("../emailActions");
          await archiveThread(ctx.accountId, ctx.threadId, []);
        } catch (err) {
          console.error("Failed to archive from notification:", err);
        }
      } else {
        await showAndFocusMainWindow();
        if (ctx?.threadId) {
          navigateToLabel("inbox", { threadId: ctx.threadId });
        }
      }
    });
  } catch {
    // registerActionTypes/onAction not available on this platform (e.g. Windows)
  }
}

/**
 * Show a notification for new emails.
 * Batches notifications to avoid spam during sync.
 */
let pendingCount = 0;
let notifyTimer: ReturnType<typeof setTimeout> | null = null;

export function queueNewEmailNotification(
  from: string,
  subject: string,
  threadId?: string,
  accountId?: string,
  fromAddress?: string,
): void {
  if (!notificationsEnabled) return;

  pendingCount++;

  // Store context for action handling
  const ctx = { threadId, accountId, fromAddress, subject };
  lastNotificationContext = ctx;
  if (threadId) recentContexts.set(threadId, ctx);

  // Debounce: wait 2s before showing, to batch during sync
  if (notifyTimer) clearTimeout(notifyTimer);
  notifyTimer = setTimeout(() => {
    if (pendingCount === 1) {
      sendNotification({
        title: from,
        body: subject || t("(No subject)"),
        actionTypeId: "email",
      });
    } else if (pendingCount > 1) {
      sendNotification({
        title: "Velo",
        body: t("{count} new emails", { count: pendingCount }),
        actionTypeId: "email",
      });
    }
    pendingCount = 0;
    notifyTimer = null;
  }, 2000);
}

/**
 * Determine if a new email should trigger a notification based on smart notification settings.
 * Pure function — no I/O, all config is passed in from the sync cycle.
 * Low-priority/FYI threads are suppressed so notifications only surface work.
 */
export function shouldNotifyForMessage(
  smartEnabled: boolean,
  allowedCategories: Set<string>,
  vipSenders: Set<string>,
  threadCategory: string | null,
  fromAddress?: string,
  threadPriority?: string | null,
): boolean {
  // Priority gate: only urgent/action-needed emails deserve an interruption
  if (threadPriority === "urgent" || threadPriority === "action") return true;
  if (threadPriority === "fyi" || threadPriority === "low") return false;
  if (!smartEnabled) return true; // Smart notifications off → notify everything
  if (fromAddress && vipSenders.has(normalizeEmail(fromAddress))) return true; // VIP always notifies
  const category = threadCategory ?? "Primary"; // uncategorized defaults to Primary
  return allowedCategories.has(category);
}

export interface NewMessageNotificationInput {
  accountId: string;
  threadId: string;
  fromAddress?: string;
  fromName?: string;
  subject?: string;
  snippet?: string;
  threadCategory?: string | null;
  threadPriority?: string | null;
  smartEnabled: boolean;
  allowedCategories: Set<string>;
  vipSenders: Set<string>;
  /** When false (or Jet unavailable), the pure rules decide. */
  useJet: boolean;
}

/**
 * Decide whether a freshly synced inbox message should notify.
 *
 * Policy (in order):
 *  1. Notifications disabled globally → never.
 *  2. VIP sender → always (beats priority/category, matching the UI promise).
 *  3. Smart notifications off → always.
 *  4. Category outside the allowed set → never (hard gate).
 *  5. Inside the allowed set → Jet decides notify/silent.
 *  6. Jet unavailable or low confidence → the pure legacy rules decide.
 *
 * Jet is asked for the category and the notify decision in one call, so a
 * just-synced thread without a stored category is still classified correctly.
 */
export async function shouldNotifyForNewMessage(
  input: NewMessageNotificationInput,
): Promise<boolean> {
  if (!notificationsEnabled) return false;

  if (input.fromAddress && input.vipSenders.has(normalizeEmail(input.fromAddress))) {
    return true;
  }

  if (!input.smartEnabled) return true;

  let category: string | null = input.threadCategory ?? null;
  let jetNotify: "notify" | "silent" | null = null;

  if (input.useJet) {
    try {
      const { decideNotification } = await import("../ai/aiService");
      const decision = await decideNotification({
        id: input.threadId,
        subject: input.subject ?? "",
        snippet: input.snippet ?? "",
        fromAddress: input.fromAddress ?? "",
      });
      if (decision) {
        category = decision.category;
        jetNotify = decision.notify;
      }
    } catch {
      // Jet is best-effort; fall back to the pure rules below.
    }
  }

  // Hard category gate — uses Jet's prediction when it was confident enough,
  // otherwise the category already stored for the thread.
  if (!input.allowedCategories.has(category ?? "Primary")) return false;

  if (jetNotify) return jetNotify === "notify";

  return shouldNotifyForMessage(
    true,
    input.allowedCategories,
    input.vipSenders,
    category,
    input.fromAddress,
    input.threadPriority,
  );
}

/**
 * Show a notification for a follow-up reminder that fired.
 */
export function notifyFollowUpDue(
  subject: string,
  threadId?: string,
  accountId?: string,
): void {
  if (!notificationsEnabled) return;
  const ctx = { threadId, accountId, subject };
  lastNotificationContext = ctx;
  if (threadId) recentContexts.set(threadId, ctx);
  sendNotification({
    title: t("Follow up needed"),
    body: subject || t("(No subject)"),
    actionTypeId: "email",
  });
}

/**
 * Show a notification for a snoozed email returning.
 */
export function notifySnoozeReturn(subject: string): void {
  if (!notificationsEnabled) return;
  sendNotification({
    title: t("Snoozed email returned"),
    body: subject || t("(No subject)"),
    actionTypeId: "default",
  });
}

/**
 * Show a notification for an upcoming calendar event.
 */
export function notifyEventReminder(summary: string, timeLabel: string): void {
  if (!notificationsEnabled) return;
  sendNotification({
    title: t("Event reminder"),
    body: `${summary} · ${timeLabel}`,
    actionTypeId: "default",
  });
}
