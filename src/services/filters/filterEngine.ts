import type { FilterCriteria, FilterActions } from "../db/filters";
import type { ParsedMessage } from "../gmail/messageParser";
import { addThreadLabel, removeThreadLabel, markThreadRead, starThread } from "../emailActions";
import { getRules } from "../db/rules";
import { evaluateUnifiedRules } from "../rules/engine";
import type { RuleAction } from "../rules/types";
import type { ClassifyInput } from "../classifier/types";

/**
 * Check if a parsed message matches the given filter criteria.
 * All set criteria must match (AND logic). Matching is case-insensitive substring.
 */
export function messageMatchesFilter(
  message: ParsedMessage,
  criteria: FilterCriteria,
): boolean {
  if (criteria.from) {
    const fromStr = `${message.fromName ?? ""} ${message.fromAddress ?? ""}`.toLowerCase();
    if (!fromStr.includes(criteria.from.toLowerCase())) return false;
  }

  if (criteria.to) {
    const toStr = (message.toAddresses ?? "").toLowerCase();
    if (!toStr.includes(criteria.to.toLowerCase())) return false;
  }

  if (criteria.subject) {
    const subjectStr = (message.subject ?? "").toLowerCase();
    if (!subjectStr.includes(criteria.subject.toLowerCase())) return false;
  }

  if (criteria.body) {
    const bodyStr = `${message.bodyText ?? ""} ${message.bodyHtml ?? ""}`.toLowerCase();
    if (!bodyStr.includes(criteria.body.toLowerCase())) return false;
  }

  if (criteria.hasAttachment) {
    if (!message.hasAttachments) return false;
  }

  return true;
}

export interface FilterResult {
  addLabelIds: string[];
  removeLabelIds: string[];
  markRead: boolean;
  star: boolean;
}

/**
 * Compute the aggregate label/flag changes from a set of filter actions.
 */
export function computeFilterActions(actions: FilterActions): FilterResult {
  const addLabelIds: string[] = [];
  const removeLabelIds: string[] = [];

  if (actions.applyLabel) {
    addLabelIds.push(actions.applyLabel);
  }

  if (actions.archive) {
    removeLabelIds.push("INBOX");
  }

  if (actions.trash) {
    addLabelIds.push("TRASH");
    removeLabelIds.push("INBOX");
  }

  if (actions.star) {
    addLabelIds.push("STARRED");
  }

  return {
    addLabelIds,
    removeLabelIds,
    markRead: actions.markRead ?? false,
    star: actions.star ?? false,
  };
}

/**
 * Translate a list of unified RuleActions into additive filter results.
 */
function actionsToFilterResult(actions: RuleAction[]): FilterResult {
  const addLabelIds: string[] = [];
  const removeLabelIds: string[] = [];
  let markRead = false;
  let star = false;

  for (const action of actions) {
    switch (action.type) {
      case "label":
        if (action.remove) removeLabelIds.push(action.labelId);
        else addLabelIds.push(action.labelId);
        break;
      case "archive":
        removeLabelIds.push("INBOX");
        break;
      case "trash":
        addLabelIds.push("TRASH");
        removeLabelIds.push("INBOX");
        break;
      case "star":
        addLabelIds.push("STARRED");
        star = true;
        break;
      case "markRead":
        markRead = true;
        break;
      // setCategory / notify / smartLabel are handled elsewhere
      default:
        break;
    }
  }

  return { addLabelIds, removeLabelIds, markRead, star };
}

/**
 * Apply all enabled filter rules to a set of new messages for the given account.
 * Reads filter-origin rules from the unified `rules` table and evaluates them with
 * the shared rule engine, then modifies threads via the provider and local DB.
 */
export async function applyFiltersToMessages(
  accountId: string,
  messages: ParsedMessage[],
): Promise<void> {
  const allRules = await getRules(accountId);
  const filterRules = allRules.filter((rule) => (rule.origin === "filter" || rule.origin === "user") && rule.enabled);
  if (filterRules.length === 0) return;

  // Group actions by threadId so we can batch modifications
  const threadActions = new Map<string, FilterResult>();

  for (const msg of messages) {
    const input: ClassifyInput = {
      threadId: msg.threadId,
      labelIds: [],
      fromAddress: msg.fromAddress ?? null,
      listUnsubscribe: null,
      subject: msg.subject ?? undefined,
      snippet: msg.bodyText ?? undefined,
      to: msg.toAddresses ?? null,
      body: `${msg.bodyText ?? ""} ${msg.bodyHtml ?? ""}`,
      hasAttachment: Boolean(msg.hasAttachments),
    };

    const { actions } = evaluateUnifiedRules(filterRules, input);
    if (actions.length === 0) continue;

    const result = actionsToFilterResult(actions);
    const existing = threadActions.get(msg.threadId);
    if (existing) {
      existing.addLabelIds.push(...result.addLabelIds);
      existing.removeLabelIds.push(...result.removeLabelIds);
      existing.markRead = existing.markRead || result.markRead;
      existing.star = existing.star || result.star;
    } else {
      threadActions.set(msg.threadId, result);
    }
  }

  // Apply combined actions per thread in parallel
  await Promise.allSettled(
    [...threadActions].map(async ([threadId, result]) => {
      const addLabels = [...new Set(result.addLabelIds)];
      const removeLabels = [...new Set(result.removeLabelIds)];

      try {
        // Apply label changes via provider
        for (const labelId of addLabels) {
          await addThreadLabel(accountId, threadId, labelId);
        }
        for (const labelId of removeLabels) {
          await removeThreadLabel(accountId, threadId, labelId);
        }

        // Mark as read via provider
        if (result.markRead) {
          await markThreadRead(accountId, threadId, [], true);
        }

        // Star via provider
        if (result.star) {
          await starThread(accountId, threadId, [], true);
        }
      } catch (err) {
        console.error(`Failed to apply filter actions to thread ${threadId}:`, err);
      }
    }),
  );
}
