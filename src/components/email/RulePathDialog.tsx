import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { useT } from "@/i18n";
import { PRIORITY_LABELS } from "@/services/db/threadPriorities";
import { getRuleGraph } from "@/services/db/priorityGraph";
import { explainThreadRule, type ThreadRuleExplanation } from "@/services/priority/graphTestRun";

interface RulePathDialogProps {
  isOpen?: boolean;
  accountId: string;
  threadId: string;
  onClose: () => void;
}

export function RulePathDialog({ isOpen = true, accountId, threadId, onClose }: RulePathDialogProps) {
  const t = useT();
  const [explanation, setExplanation] = useState<ThreadRuleExplanation | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    (async () => {
      try {
        const graph = await getRuleGraph();
        const exp = await explainThreadRule(graph, accountId, threadId);
        if (alive) setExplanation(exp);
      } catch (err) {
        console.error("Failed to explain thread priority:", err);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [accountId, threadId]);

  const priorityText = (p: ThreadRuleExplanation["predicted"]) =>
    p ? t(PRIORITY_LABELS[p]) : t("AI decides");

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t("Why this email is here")} width="w-[520px]">
      <div className="p-4 space-y-4 text-sm max-h-[70vh] overflow-y-auto">
        {loading && <p className="text-xs text-text-tertiary">{t("Loading…")}</p>}

        {!loading && !explanation && <p className="text-xs text-text-tertiary">{t("Could not read this thread's rule context.")}</p>}

        {!loading && explanation && (
          <>
            {explanation.subject && (
              <p className="text-xs text-text-tertiary truncate" title={explanation.subject}>
                {explanation.subject}
              </p>
            )}

            <div className="flex items-center gap-2">
              <span className="text-xs text-text-tertiary">{t("Result")}</span>
              <span className="rounded bg-bg-tertiary px-2 py-0.5 text-xs font-medium text-text-primary">
                {priorityText(explanation.predicted)}
              </span>
              {explanation.reason && <span className="text-xs text-text-tertiary">{t(explanation.reason)}</span>}
            </div>

            {explanation.isManual && (
              <p className="rounded border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                {t("You set this thread's priority by hand, so the rules never overwrite it.")}
              </p>
            )}

            {!explanation.isManual && explanation.currentPriority !== explanation.predicted && (
              <p className="text-xs text-text-secondary">
                {t("Current: {current} → would become {next}", {
                  current: priorityText(explanation.currentPriority),
                  next: priorityText(explanation.predicted),
                })}
              </p>
            )}

            <div>
              <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-text-tertiary">
                {t("Decision path")}
              </h4>
              {explanation.path.length === 0 ? (
                <p className="text-xs text-text-tertiary">{t("No matching path")}</p>
              ) : (
                <ol className="space-y-1">
                  {explanation.path.map((step, i) => (
                    <li key={i} className="flex items-start gap-2 text-xs text-text-secondary">
                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-bg-tertiary text-[10px] text-text-tertiary">
                        {i + 1}
                      </span>
                      <span>{t(step)}</span>
                    </li>
                  ))}
                  <li className="flex items-start gap-2 text-xs text-text-primary">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-accent/15 text-[10px] text-accent">
                      →
                    </span>
                    <span>
                      {priorityText(explanation.predicted)}
                      {explanation.reason ? ` · ${t(explanation.reason)}` : ""}
                    </span>
                  </li>
                </ol>
              )}
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-border-primary pt-3 text-xs">
              <Fact label={t("Category")} value={explanation.category ?? t("None")} />
              <Fact label={t("VIP sender")} value={explanation.isVipSender ? t("Yes") : t("No")} />
              <Fact label={t("Frequent contact")} value={explanation.isFrequentContact ? t("Yes") : t("No")} />
              <Fact
                label={t("Replied before")}
                value={explanation.hasRepliedToSender === undefined ? t("Unknown") : explanation.hasRepliedToSender ? t("Yes") : t("No")}
              />
              <Fact label={t("Emails received")} value={String(explanation.senderEmailCount ?? 0)} />
              <Fact label={t("Has attachment")} value={explanation.hasAttachment ? t("Yes") : t("No")} />
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-text-tertiary">{label}</span>
      <span className="text-text-secondary truncate" title={value}>
        {value}
      </span>
    </div>
  );
}
