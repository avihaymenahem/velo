import { useState, useEffect, useCallback, type ReactNode } from "react";
import { ChevronDown, ChevronRight, RefreshCw, Trash2, CheckCircle2, XCircle } from "lucide-react";
import { getSetting, setSetting } from "@/services/db/settings";
import { getRecentAuditEntries, clearAuditLog, type AiAuditLogEntry } from "@/services/db/aiAudit";
import { FEATURE_DEFAULT_LEVELS, type AiFeature, type DataLevel } from "@/services/ai/llmGateway";
import { Button } from "@/components/ui/Button";
import { useT } from "@/i18n";

/**
 * AI data-privacy panel for the AI settings tab. Three blocks:
 * 1. Data level — global default + per-feature overrides for how much
 *    email content leaves the machine (L0/L1/L2).
 * 2. Local redaction — detector toggles + custom sensitive terms applied
 *    at L1 before the body is sent.
 * 3. AI request log — local audit of every outbound AI call.
 *
 * Self-contained on purpose: renders its own Section/ToggleRow markup
 * (SettingsPage's helpers are not exported).
 */

const FEATURES = Object.keys(FEATURE_DEFAULT_LEVELS) as AiFeature[];

/** Display label per feature, used as the i18n key. */
const FEATURE_LABELS: Record<AiFeature, string> = {
  summary: "Thread summaries",
  smart_replies: "Quick reply suggestions",
  reply: "Reply drafting",
  compose: "AI compose",
  transform: "Text transform",
  ask_inbox: "Ask Inbox",
  task_extract: "Task extraction",
  writing_style: "Writing style analysis",
  auto_draft: "Auto-draft replies",
  auto_categorize: "Auto-categorize inbox",
  auto_prioritize: "Auto-prioritize inbox",
  daily_digest: "Daily digest",
  smart_label: "Smart label matching",
  calendar_parse: "Calendar quick add",
};

const LEVEL_LABELS: Record<DataLevel, string> = {
  L0: "L0 · Metadata only",
  L1: "L1 · Redacted body",
  L2: "L2 · Full body",
};

const REDACT_TOGGLES: { key: string; label: string; description: string }[] = [
  {
    key: "ai_redact_api_keys",
    label: "Redact API keys and tokens",
    description: "API keys (ghp_…, sk-…, AKIA…), JWTs and Bearer tokens",
  },
  {
    key: "ai_redact_otp",
    label: "Redact verification codes",
    description: "One-time verification and authorization codes",
  },
  {
    key: "ai_redact_id_cards",
    label: "Redact ID card numbers",
    description: "18-digit resident ID numbers",
  },
  {
    key: "ai_redact_bank_cards",
    label: "Redact bank card numbers",
    description: "Card numbers passing the Luhn checksum",
  },
  {
    key: "ai_redact_phones",
    label: "Redact phone numbers",
    description: "Mobile numbers with or without the +86 prefix",
  },
  {
    key: "ai_redact_entropy",
    label: "Redact high-entropy secrets",
    description: "Long random-looking strings such as generated passwords",
  },
];

function isDataLevel(value: string | null): value is DataLevel {
  return value === "L0" || value === "L1" || value === "L2";
}

export function AiPrivacySettings() {
  const t = useT();
  // "" = follow per-feature defaults (the recommended mode).
  const [globalLevel, setGlobalLevel] = useState<DataLevel | "">("");
  const [featureLevels, setFeatureLevels] = useState<Partial<Record<AiFeature, DataLevel>>>({});
  const [showFeatures, setShowFeatures] = useState(false);
  const [redactions, setRedactions] = useState<Record<string, boolean>>(
    () => Object.fromEntries(REDACT_TOGGLES.map((r) => [r.key, true])),
  );
  const [customTerms, setCustomTerms] = useState("");
  const [termsSaved, setTermsSaved] = useState(false);
  const [log, setLog] = useState<AiAuditLogEntry[] | null>(null);
  const [logLoading, setLogLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [global, terms, ...redactValues] = await Promise.all([
        getSetting("ai_data_level"),
        getSetting("ai_redact_custom_terms"),
        ...REDACT_TOGGLES.map((r) => getSetting(r.key)),
      ]);
      const featureValues = await Promise.all(
        FEATURES.map(async (f) => [f, await getSetting(`ai_feature_level_${f}`)] as const),
      );
      if (cancelled) return;
      setGlobalLevel(isDataLevel(global) ? global : "");
      setCustomTerms(terms ?? "");
      setRedactions(Object.fromEntries(REDACT_TOGGLES.map((r, i) => [r.key, redactValues[i] !== "false"])));
      const overrides: Partial<Record<AiFeature, DataLevel>> = {};
      for (const [feature, value] of featureValues) {
        if (isDataLevel(value)) overrides[feature] = value;
      }
      setFeatureLevels(overrides);
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const loadLog = useCallback(async () => {
    setLogLoading(true);
    try {
      setLog(await getRecentAuditEntries(50));
    } catch {
      setLog([]);
    } finally {
      setLogLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLog();
  }, [loadLog]);

  const effectiveLevel = useCallback(
    (feature: AiFeature): DataLevel =>
      featureLevels[feature] ?? (globalLevel === "" ? FEATURE_DEFAULT_LEVELS[feature] : globalLevel),
    [featureLevels, globalLevel],
  );

  const customizedCount = FEATURES.filter((f) => featureLevels[f] !== undefined).length;

  const changeGlobalLevel = async (value: string) => {
    const level = isDataLevel(value) ? value : "";
    setGlobalLevel(level);
    await setSetting("ai_data_level", level);
  };

  const changeFeatureLevel = async (feature: AiFeature, value: string) => {
    const level = isDataLevel(value) ? value : "";
    setFeatureLevels((prev) => {
      const next = { ...prev };
      if (level === "") delete next[feature];
      else next[feature] = level;
      return next;
    });
    await setSetting(`ai_feature_level_${feature}`, level);
  };

  const toggleRedaction = async (key: string) => {
    const next = !(redactions[key] ?? true);
    setRedactions((prev) => ({ ...prev, [key]: next }));
    await setSetting(key, next ? "true" : "false");
  };

  const saveTerms = async () => {
    await setSetting("ai_redact_custom_terms", customTerms.trim());
    setTermsSaved(true);
    setTimeout(() => setTermsSaved(false), 2000);
  };

  const handleClearLog = async () => {
    await clearAuditLog();
    setLog([]);
  };

  return (
    <div className="space-y-6">
      <Section title={t("AI Data Privacy")}>
        <div className="flex items-center justify-between">
          <label className="text-sm text-text-secondary">{t("Data Level")}</label>
          <select
            value={globalLevel}
            onChange={(e) => void changeGlobalLevel(e.target.value)}
            className="w-48 bg-bg-tertiary text-text-primary text-sm px-3 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
          >
            <option value="">{t("Per-feature defaults (recommended)")}</option>
            <option value="L0">{t(LEVEL_LABELS.L0)}</option>
            <option value="L1">{t(LEVEL_LABELS.L1)}</option>
            <option value="L2">{t(LEVEL_LABELS.L2)}</option>
          </select>
        </div>
        <p className="text-xs text-text-tertiary">
          {t("Controls how much email content is sent to the AI provider. Lower levels share less.")}
        </p>
        <div>
          <button
            onClick={() => setShowFeatures(!showFeatures)}
            className="flex items-center gap-1.5 text-sm text-text-secondary hover:text-text-primary transition-colors"
          >
            {showFeatures ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            {t("Per-Feature Levels")}
            {customizedCount > 0 && (
              <span className="text-xs text-accent">
                ({t("{count} customized", { count: customizedCount })})
              </span>
            )}
          </button>
          {showFeatures && (
            <div className="mt-2 ml-1 pl-3 border-l border-border-primary space-y-2">
              {FEATURES.map((feature) => (
                <div key={feature} className="flex items-center justify-between">
                  <span className="text-sm text-text-secondary">{t(FEATURE_LABELS[feature])}</span>
                  <select
                    value={featureLevels[feature] ?? ""}
                    onChange={(e) => void changeFeatureLevel(feature, e.target.value)}
                    className="w-48 bg-bg-tertiary text-text-primary text-sm px-3 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
                  >
                    <option value="">
                      {t("Default: {level}", { level: t(LEVEL_LABELS[effectiveLevel(feature)]) })}
                    </option>
                    <option value="L0">{t(LEVEL_LABELS.L0)}</option>
                    <option value="L1">{t(LEVEL_LABELS.L1)}</option>
                    <option value="L2">{t(LEVEL_LABELS.L2)}</option>
                  </select>
                </div>
              ))}
            </div>
          )}
        </div>
      </Section>

      <Section title={t("Local Redaction")}>
        <p className="text-xs text-text-tertiary">
          {t("Redaction only applies at L1 — sensitive values are masked before the body leaves this machine.")}
        </p>
        {REDACT_TOGGLES.map((r) => (
          <ToggleRow
            key={r.key}
            label={t(r.label)}
            description={t(r.description)}
            checked={redactions[r.key] ?? true}
            onToggle={() => void toggleRedaction(r.key)}
          />
        ))}
        <div>
          <div className="flex items-center justify-between">
            <label className="text-sm text-text-secondary">{t("Custom sensitive terms")}</label>
            <Button
              variant="secondary"
              size="xs"
              onClick={() => void saveTerms()}
              className="bg-bg-tertiary text-text-primary border border-border-primary"
            >
              {termsSaved ? t("Terms saved") : t("Save")}
            </Button>
          </div>
          <input
            value={customTerms}
            onChange={(e) => {
              setCustomTerms(e.target.value);
              setTermsSaved(false);
            }}
            placeholder={t("e.g. project-codename, client-name")}
            className="w-full mt-2 bg-bg-tertiary text-text-primary text-sm px-3 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
          />
          <p className="text-xs text-text-tertiary mt-1.5">
            {t("Comma-separated. Every occurrence is replaced before sending.")}
          </p>
        </div>
      </Section>

      <Section title={t("AI Request Log")}>
        <div className="flex items-center justify-end gap-2">
          <Button
            variant="secondary"
            size="xs"
            onClick={() => void loadLog()}
            disabled={logLoading}
            icon={<RefreshCw size={12} className={logLoading ? "animate-spin" : ""} />}
            className="bg-bg-tertiary text-text-primary border border-border-primary"
          >
            {t("Refresh")}
          </Button>
          <Button
            variant="secondary"
            size="xs"
            onClick={() => void handleClearLog()}
            disabled={!log || log.length === 0}
            icon={<Trash2 size={12} />}
            className="bg-bg-tertiary text-text-primary border border-border-primary"
          >
            {t("Clear Log")}
          </Button>
        </div>
        {!log || log.length === 0 ? (
          <p className="text-xs text-text-tertiary">{t("No requests yet.")}</p>
        ) : (
          <div className="space-y-2">
            {log.map((entry) => (
              <div key={entry.id} className="py-2 px-3 bg-bg-tertiary rounded-md text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="px-1.5 py-0.5 rounded-full bg-accent/10 text-accent border border-accent/20 shrink-0">
                      {entry.data_level}
                    </span>
                    <span className="text-text-secondary truncate">
                      {t(FEATURE_LABELS[entry.feature as AiFeature] ?? entry.feature)}
                    </span>
                    {entry.redaction_count > 0 && (
                      <span className="text-text-tertiary shrink-0">
                        {t("Redacted {count} items", { count: entry.redaction_count })}
                      </span>
                    )}
                  </div>
                  <span className="text-text-tertiary shrink-0">
                    {entry.is_local ? t("Local") : entry.destination}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-text-tertiary truncate">
                    {new Date(entry.created_at * 1000).toLocaleString()} ·{" "}
                    {t("{chars} chars", { chars: entry.chars_sent })}
                  </span>
                  {entry.success ? (
                    <CheckCircle2 size={12} className="text-success shrink-0" />
                  ) : (
                    <span className="flex items-center gap-1 text-danger shrink-0" title={entry.error ?? undefined}>
                      <XCircle size={12} />
                      {entry.error}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-text-tertiary mb-3">
        {title}
      </h3>
      <div className="space-y-3">{children}</div>
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onToggle,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between">
      <div>
        <span className="text-sm text-text-secondary">{label}</span>
        {description && (
          <p className="text-xs text-text-tertiary mt-0.5">{description}</p>
        )}
      </div>
      <button
        onClick={onToggle}
        className={`w-10 h-5 rounded-full transition-colors relative shrink-0 ml-4 ${
          checked ? "bg-accent" : "bg-bg-tertiary"
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full transition-transform shadow ${
            checked ? "translate-x-5" : ""
          }`}
        />
      </button>
    </div>
  );
}
