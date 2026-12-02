import { getCategoriesForThreads } from "@/services/db/threadCategories";
import { getVipSenders } from "@/services/db/notificationVips";
import { getSenderPriorityOverrides } from "@/services/db/senderPriorityOverrides";
import { getSenderReplyStatsBatch } from "@/services/db/senderReplyStats";
import { getAllContacts } from "@/services/db/contacts";
import {
  getRecentInboxThreadsForRuleTest,
  getThreadRuleContext,
  setThreadPrioritiesBatch,
  type ThreadPriority,
} from "@/services/db/threadPriorities";
import { evaluateRuleGraph } from "./graphEvaluator";
import type { RuleGraph } from "./graphTypes";

const FREQUENT_CONTACT_COUNT = 20;

export interface RuleTestSample {
  threadId: string;
  subject: string;
  fromAddress: string;
  isRead: boolean;
  predicted: ThreadPriority | null;
  reason: string;
  path: string[];
  changed: boolean;
  viaSenderRule: boolean;
  isManual: boolean;
}

export interface RuleTestResult {
  total: number;
  /** Count per predicted priority, plus "ai" for threads deferred to the AI. */
  counts: Record<ThreadPriority | "ai", number>;
  samples: RuleTestSample[];
  ruleHits: { nodeId: string; label: string; count: number }[];
}

interface Predicted {
  sample: RuleTestSample;
  predicted: ThreadPriority | null;
  matchedNodeId?: string;
}

async function predictAll(
  graph: RuleGraph,
  accountId: string,
  limit: number,
): Promise<{ threads: Awaited<ReturnType<typeof getRecentInboxThreadsForRuleTest>>; predicted: Predicted[] }> {
  const threads = await getRecentInboxThreadsForRuleTest(accountId, limit);
  if (threads.length === 0) return { threads, predicted: [] };

  const [vipSenders, contacts, categories, overrides, replyStats] = await Promise.all([
    getVipSenders(accountId).catch(() => new Set<string>()),
    getAllContacts(FREQUENT_CONTACT_COUNT).catch(() => []),
    getCategoriesForThreads(accountId, threads.map((t) => t.id)).catch(() => new Map<string, string>()),
    getSenderPriorityOverrides(accountId).catch(() => new Map<string, ThreadPriority>()),
    getSenderReplyStatsBatch(accountId, threads.map((t) => t.fromAddress ?? "")).catch(() => new Map()),
  ]);
  const frequentEmails = new Set(contacts.map((c) => c.email.toLowerCase().trim()));

  const predicted: Predicted[] = threads.map((thread) => {
    const from = (thread.fromAddress ?? "").toLowerCase().trim();
    const override = from ? overrides.get(from) : undefined;
    const stats = from ? replyStats.get(from) : undefined;

    let priority: ThreadPriority | null;
    let reason: string;
    let path: string[] = [];
    let matchedNodeId: string | undefined;
    let viaSenderRule = false;

    if (override) {
      priority = override;
      reason = "Sender rule";
      viaSenderRule = true;
    } else {
      const outcome = evaluateRuleGraph(graph, {
        subject: thread.subject ?? null,
        fromAddress: thread.fromAddress,
        category: categories.get(thread.id) ?? null,
        isVipSender: from ? vipSenders.has(from) : false,
        isFrequentContact: from ? frequentEmails.has(from) : false,
        hasRepliedToSender: stats ? stats.replied > 0 : undefined,
        senderEmailCount: stats?.received,
        hasAttachment: thread.hasAttachment,
      });
      priority = outcome.priority;
      reason = outcome.reason;
      path = outcome.path;
      matchedNodeId = outcome.matchedNodeId;
    }

    const changed = priority !== thread.currentPriority;

    return {
      predicted: priority,
      matchedNodeId,
      sample: {
        threadId: thread.id,
        subject: thread.subject ?? "",
        fromAddress: thread.fromAddress ?? "",
        isRead: thread.isRead,
        predicted: priority,
        reason,
        path,
        changed,
        viaSenderRule,
        isManual: thread.isManual,
      },
    };
  });

  return { threads, predicted };
}

/** Dry run over the most recent INBOX threads; never writes anything. */
export async function runRuleGraphTest(
  graph: RuleGraph,
  accountId: string,
  limit = 120,
): Promise<RuleTestResult> {
  const { predicted } = await predictAll(graph, accountId, limit);

  const counts: Record<ThreadPriority | "ai", number> = {
    urgent: 0,
    action: 0,
    fyi: 0,
    low: 0,
    ai: 0,
  };
  const hitMap = new Map<string, number>();

  for (const p of predicted) {
    if (p.predicted) counts[p.predicted] += 1;
    else counts.ai += 1;
    if (p.matchedNodeId) hitMap.set(p.matchedNodeId, (hitMap.get(p.matchedNodeId) ?? 0) + 1);
  }

  const labelById = new Map(graph.nodes.map((n) => [n.id, n.label ?? n.id]));
  const ruleHits = Array.from(hitMap.entries())
    .map(([nodeId, count]) => ({ nodeId, label: labelById.get(nodeId) ?? nodeId, count }))
    .sort((a, b) => b.count - a.count);

  return {
    total: predicted.length,
    counts,
    samples: predicted.map((p) => p.sample),
    ruleHits,
  };
}

/** Recompute priorities for recent INBOX threads and write them (manual rows kept). */
export async function applyRuleGraphToInbox(
  graph: RuleGraph,
  accountId: string,
  limit = 500,
): Promise<{ updated: number; skippedManual: number }> {
  const { predicted } = await predictAll(graph, accountId, limit);
  const write = new Map<string, { priority: ThreadPriority; reason?: string | null }>();
  let skippedManual = 0;
  for (const p of predicted) {
    if (!p.predicted) continue;
    if (p.sample.isManual) {
      skippedManual += 1;
      continue;
    }
    write.set(p.sample.threadId, { priority: p.predicted, reason: p.sample.reason });
  }
  await setThreadPrioritiesBatch(accountId, write);
  return { updated: write.size, skippedManual };
}

export interface ThreadRuleExplanation {
  threadId: string;
  subject: string;
  fromAddress: string;
  category: string | null;
  isVipSender: boolean;
  isFrequentContact: boolean;
  hasRepliedToSender?: boolean;
  senderEmailCount?: number;
  hasAttachment: boolean;
  currentPriority: ThreadPriority | null;
  currentReason: string | null;
  isManual: boolean;
  predicted: ThreadPriority | null;
  reason: string;
  path: string[];
  viaSenderRule: boolean;
}

/** Explain how one thread would be graded by the graph, with the decision path. */
export async function explainThreadRule(
  graph: RuleGraph,
  accountId: string,
  threadId: string,
): Promise<ThreadRuleExplanation | null> {
  const thread = await getThreadRuleContext(accountId, threadId);
  if (!thread) return null;

  const from = (thread.fromAddress ?? "").toLowerCase().trim();
  const [vipSenders, contacts, categories, overrides, replyStats] = await Promise.all([
    getVipSenders(accountId).catch(() => new Set<string>()),
    getAllContacts(FREQUENT_CONTACT_COUNT).catch(() => []),
    getCategoriesForThreads(accountId, [threadId]).catch(() => new Map<string, string>()),
    getSenderPriorityOverrides(accountId).catch(() => new Map<string, ThreadPriority>()),
    getSenderReplyStatsBatch(accountId, from ? [from] : []).catch(() => new Map()),
  ]);
  const frequentEmails = new Set(contacts.map((c) => c.email.toLowerCase().trim()));
  const override = from ? overrides.get(from) : undefined;
  const stats = from ? replyStats.get(from) : undefined;
  const category = categories.get(threadId) ?? null;
  const isVipSender = from ? vipSenders.has(from) : false;
  const isFrequentContact = from ? frequentEmails.has(from) : false;

  if (override) {
    return {
      threadId,
      subject: thread.subject ?? "",
      fromAddress: thread.fromAddress ?? "",
      category,
      isVipSender,
      isFrequentContact,
      hasRepliedToSender: stats ? stats.replied > 0 : undefined,
      senderEmailCount: stats?.received,
      hasAttachment: thread.hasAttachment,
      currentPriority: thread.currentPriority,
      currentReason: thread.currentReason,
      isManual: thread.isManual,
      predicted: override,
      reason: "Sender rule",
      path: ["Sender rule"],
      viaSenderRule: true,
    };
  }

  const outcome = evaluateRuleGraph(graph, {
    subject: thread.subject ?? null,
    fromAddress: thread.fromAddress,
    category,
    isVipSender,
    isFrequentContact,
    hasRepliedToSender: stats ? stats.replied > 0 : undefined,
    senderEmailCount: stats?.received,
    hasAttachment: thread.hasAttachment,
  });

  return {
    threadId,
    subject: thread.subject ?? "",
    fromAddress: thread.fromAddress ?? "",
    category,
    isVipSender,
    isFrequentContact,
    hasRepliedToSender: stats ? stats.replied > 0 : undefined,
    senderEmailCount: stats?.received,
    hasAttachment: thread.hasAttachment,
    currentPriority: thread.currentPriority,
    currentReason: thread.currentReason,
    isManual: thread.isManual,
    predicted: outcome.priority,
    reason: outcome.reason,
    path: outcome.path,
    viaSenderRule: false,
  };
}
