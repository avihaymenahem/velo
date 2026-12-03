import { useCallback, useEffect, useState } from "react";
import { Sparkles, RefreshCw, ChevronDown, ChevronRight, Inbox } from "lucide-react";
import { useT } from "@/i18n";
import { getDailyDigest, regenerateDailyDigest } from "@/services/priority/prioritizeManager";
import { getTodayDigestThreads } from "@/services/db/threadPriorities";

interface DigestItem {
  id: string;
  subject: string | null;
  snippet: string | null;
  fromAddress: string | null;
}

export function DigestCard({ accountId }: { accountId: string }) {
  const t = useT();
  const [digest, setDigest] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  const [items, setItems] = useState<DigestItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  const load = useCallback(async () => {
    try {
      const [result, threads] = await Promise.all([
        getDailyDigest(accountId),
        getTodayDigestThreads(accountId),
      ]);
      setDigest(result?.digest ?? null);
      setCount(result?.count ?? threads.length);
      setItems(threads.map((th) => ({ id: th.id, subject: th.subject, snippet: th.snippet, fromAddress: th.fromAddress })));
    } catch {
      setDigest(null);
      setCount(0);
    }
  }, [accountId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleGenerate = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await regenerateDailyDigest(accountId);
      if (result) {
        setDigest(result.digest);
        setCount(result.count);
      } else {
        setDigest(null);
        setCount(0);
      }
    } catch {
      setError(t("Failed to generate digest. Is AI configured?"));
    } finally {
      setLoading(false);
    }
  }, [accountId, t]);

  if (count === 0 && !digest) return null;

  return (
    <div className="px-3 py-2.5 border-b border-border-secondary bg-bg-tertiary/40">
      <div className="flex items-center gap-2">
        <Inbox size={13} className="text-text-tertiary shrink-0" />
        <span className="text-xs font-medium text-text-primary truncate">
          {t("Today's low-priority emails")}
        </span>
        <span className="text-xs bg-accent/15 text-accent px-1.5 rounded-full shrink-0">
          {count}
        </span>
        <button
          onClick={handleGenerate}
          disabled={loading}
          title={digest ? t("Regenerate summary") : t("Summarize with AI")}
          className="ml-auto flex items-center gap-1 text-xs text-accent hover:text-accent-hover transition-colors shrink-0 disabled:opacity-50"
        >
          {loading ? (
            <RefreshCw size={12} className="animate-spin" />
          ) : (
            <Sparkles size={12} />
          )}
          {digest ? t("Regenerate") : t("Summarize")}
        </button>
      </div>

      {digest && (
        <p className="text-xs text-text-secondary leading-relaxed mt-1.5">
          {digest}
        </p>
      )}
      {error && <p className="text-xs text-warning mt-1.5">{error}</p>}

      {items.length > 0 && (
        <>
          <button
            onClick={() => setExpanded((prev) => !prev)}
            className="flex items-center gap-1 text-xs text-text-tertiary hover:text-text-secondary transition-colors mt-1.5"
          >
            {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {expanded ? t("Hide list") : t("Show all")}
          </button>
          {expanded && (
            <ul className="mt-1.5 space-y-1 max-h-56 overflow-y-auto">
              {items.map((item) => (
                <li key={item.id} className="text-xs text-text-tertiary truncate">
                  <span className="text-text-secondary">{item.fromAddress?.split("@")[0] ?? t("Unknown")}</span>
                  {" — "}
                  {item.subject ?? t("(No subject)")}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
