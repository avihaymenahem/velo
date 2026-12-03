import type { SyncProgress } from "../services/gmail/sync";

/** Per-account sync state tracked by the App's status listener. */
export interface AccountSyncState {
  status: "syncing" | "done" | "error";
  progress?: SyncProgress;
  error?: string;
}

/** Aggregated view of one or more accounts' sync progress, for the status bar. */
export interface AggregateSync {
  tone: "syncing" | "done" | "error";
  /** 0–100, or null when overall progress cannot be determined. */
  percent: number | null;
  /** Number of accounts currently syncing. */
  accountCount: number;
  /** Summed message counts across syncing accounts (0 when unknown). */
  current: number;
  total: number;
  /** The furthest-along phase among syncing accounts. */
  phase?: SyncProgress["phase"];
  error?: string;
}

// Weighting of each phase within one sync job. `labels`/`folders` are quick
// metadata passes; fetching messages is the bulk of the work. `PHASE_BEFORE`
// is the cumulative weight of every phase that runs earlier.
const PHASE_WEIGHT: Record<string, number> = {
  labels: 0.05,
  folders: 0.05,
  threads: 0.15,
  messages: 0.8,
};
const PHASE_BEFORE: Record<string, number> = {
  labels: 0,
  folders: 0,
  threads: 0.05,
  messages: 0.2,
};
const PHASE_ORDER: Record<string, number> = {
  labels: 0,
  folders: 0,
  threads: 1,
  messages: 2,
};

function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

/**
 * Fraction (0–1) of a single account's sync progress, or null when the
 * current phase has no usable total (indeterminate / flowing bar).
 */
export function progressFraction(progress?: SyncProgress): number | null {
  if (!progress) return null;
  const { phase } = progress;
  if (phase === "done") return 1;
  if (phase === "checking") return null;
  // Drivers that know the true phase ordering/costs (e.g. IMAP) report an
  // explicit fraction; trust it over the generic phase weighting.
  if (typeof progress.fraction === "number") return clamp01(progress.fraction);

  const before = PHASE_BEFORE[phase];
  const weight = PHASE_WEIGHT[phase];
  if (before === undefined || weight === undefined) return null;

  if (!progress.total || progress.total <= 0) return null;
  const within = clamp01(progress.current / progress.total);
  return clamp01(before + weight * within);
}

/** Phase of the furthest-along account. */
function dominantPhase(states: AccountSyncState[]): SyncProgress["phase"] | undefined {
  let best: SyncProgress["phase"] | undefined;
  let bestOrder = -1;
  for (const state of states) {
    const phase = state.progress?.phase;
    if (!phase) continue;
    const order = PHASE_ORDER[phase] ?? 99;
    if (order > bestOrder) {
      bestOrder = order;
      best = phase;
    }
  }
  return best;
}

/**
 * Aggregate many accounts' sync states into a single display model.
 * Returns null when there is nothing to show.
 */
export function aggregateSync(states: Map<string, AccountSyncState>): AggregateSync | null {
  const entries = [...states.values()];
  if (entries.length === 0) return null;

  const syncing = entries.filter((e) => e.status === "syncing");
  if (syncing.length > 0) {
    const fractions = syncing
      .map((e) => progressFraction(e.progress))
      .filter((f): f is number => f !== null);
    const percent =
      fractions.length > 0
        ? Math.round((fractions.reduce((a, b) => a + b, 0) / fractions.length) * 100)
        : null;

    let current = 0;
    let total = 0;
    let hasTotals = true;
    for (const entry of syncing) {
      const p = entry.progress;
      if (p && p.total > 0) {
        current += p.current;
        total += p.total;
      } else {
        hasTotals = false;
      }
    }

    const errorEntry = entries.find((e) => e.status === "error");
    return {
      tone: "syncing",
      percent,
      accountCount: syncing.length,
      current: hasTotals ? current : 0,
      total: hasTotals ? total : 0,
      phase: dominantPhase(syncing),
      error: errorEntry?.error,
    };
  }

  const errorEntry = entries.find((e) => e.status === "error");
  if (errorEntry) {
    return {
      tone: "error",
      percent: null,
      accountCount: 0,
      current: 0,
      total: 0,
      error: errorEntry.error,
    };
  }

  return { tone: "done", percent: 100, accountCount: 0, current: 0, total: 0 };
}
