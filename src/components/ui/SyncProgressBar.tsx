import { useT } from "@/i18n";
import { formatSyncError } from "@/utils/networkErrors";
import type { AggregateSync } from "@/utils/syncProgress";

/**
 * Bottom sync status bar with a progress track.
 *
 * Shows the current phase, message counts and an overall percentage while a
 * sync is running, a flowing indeterminate bar when no total is known yet,
 * a success message when complete, or an error message on failure.
 */
export function SyncProgressBar({ status }: { status: AggregateSync }) {
  const t = useT();
  const { tone, percent, accountCount, current, total, phase, error } = status;

  const isError = tone === "error";
  const isDone = tone === "done";
  const indeterminate = !isError && !isDone && percent === null;

  const n = (value: number) => value.toLocaleString();

  let label: string;
  if (isError) {
    label = error ? t("Sync failed: {error}", { error: formatSyncError(error) }) : t("Sync failed");
  } else if (isDone) {
    label = t("Sync complete");
  } else if (accountCount > 1) {
    label =
      total > 0
        ? t("Syncing {count} accounts · {current}/{total}", {
            count: String(accountCount),
            current: n(current),
            total: n(total),
          })
        : t("Syncing {count} accounts", { count: String(accountCount) });
  } else if (phase === "messages") {
    label =
      total > 0
        ? t("Syncing: {current}/{total} messages", { current: n(current), total: n(total) })
        : t("Syncing messages...");
  } else if (phase === "threads") {
    label =
      total > 0
        ? t("Building threads... ({current}/{total})", { current: n(current), total: n(total) })
        : t("Building threads...");
  } else if (phase === "folders") {
    label =
      total > 0
        ? t("Syncing folders ({current}/{total})", { current: n(current), total: n(total) })
        : t("Syncing folders...");
  } else if (phase === "labels") {
    label = t("Syncing labels...");
  } else if (phase === "checking") {
    label = t("Checking for new mail...");
  } else {
    label = t("Syncing...");
  }

  const pct = percent ?? 0;

  return (
    <div
      className={`fixed bottom-0 left-0 right-0 glass-panel text-white text-xs z-40 animate-[slideUp_200ms_ease-out,fadeIn_200ms_ease-out] ${
        isError ? "bg-danger/90" : isDone ? "bg-success/90" : "bg-accent/90"
      }`}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center justify-center gap-2 px-4 py-1.5">
        {!isDone && !isError && (
          <span
            className="inline-block h-3 w-3 shrink-0 rounded-full border-2 border-white/40 border-t-white animate-spin"
            aria-hidden="true"
          />
        )}
        <span className="truncate">{label}</span>
        {!isError && !isDone && percent !== null && (
          <span className="shrink-0 tabular-nums font-medium">{pct}%</span>
        )}
      </div>
      {!isError && !isDone && (
        <div
          className="h-0.5 w-full overflow-hidden bg-white/25"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent ?? undefined}
        >
          {indeterminate ? (
            <div className="sync-indeterminate h-full w-1/3 bg-white/80" />
          ) : (
            <div
              className="h-full bg-white transition-[width] duration-300 ease-out"
              style={{ width: `${pct}%` }}
            />
          )}
        </div>
      )}
    </div>
  );
}
