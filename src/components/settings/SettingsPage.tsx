import { useState, useEffect, useCallback, useRef } from "react";
import { useParams } from "@tanstack/react-router";
import { useUIStore } from "@/stores/uiStore";
import { useI18nStore, useT, changeLanguage, LANGUAGES } from "@/i18n";
import { navigateToLabel, navigateToSettings } from "@/router/navigate";
import { useAccountStore } from "@/stores/accountStore";
import { getSetting, setSetting, getSecureSetting, setSecureSetting } from "@/services/db/settings";
import { PROVIDER_MODELS } from "@/services/ai/types";
import { deleteAccount } from "@/services/db/accounts";
import { removeClient, reauthorizeAccount } from "@/services/gmail/tokenManager";
import { triggerSync, forceFullSync, resyncAccount } from "@/services/gmail/syncManager";
import {
  registerComposeShortcut,
  getCurrentShortcut,
  DEFAULT_SHORTCUT,
} from "@/services/globalShortcut";
import {
  ArrowLeft,
  RefreshCw,
  Settings,
  PenLine,
  Bell,
  Filter,
  Users,
  UserCircle,
  Keyboard,
  Sparkles,
  Check,
  Mail,
  Info,
  ExternalLink,
  Github,
  Scale,
  Globe,
  Download,
  ChevronUp,
  ChevronDown,
  RotateCcw,
  type LucideIcon,
} from "lucide-react";
import { SignatureEditor } from "./SignatureEditor";
import { TemplateEditor } from "./TemplateEditor";
import { FilterEditor } from "./FilterEditor";
import { LabelEditor } from "./LabelEditor";
import { ContactEditor } from "./ContactEditor";
import { SubscriptionManager } from "./SubscriptionManager";
import { SmartFolderEditor } from "./SmartFolderEditor";
import { QuickStepEditor } from "./QuickStepEditor";
import { SmartLabelEditor } from "./SmartLabelEditor";
import { AiPrivacySettings } from "./AiPrivacySettings";
import { SHORTCUTS, getDefaultKeyMap } from "@/constants/shortcuts";
import { useShortcutStore } from "@/stores/shortcutStore";
import { COLOR_THEMES } from "@/constants/themes";
import {
  getAliasesForAccount,
  setDefaultAlias,
  mapDbAlias,
  type SendAsAlias,
} from "@/services/db/sendAsAliases";
import { ALL_NAV_ITEMS } from "@/components/layout/Sidebar";
import type { SidebarNavItem } from "@/stores/uiStore";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import appIcon from "@/assets/icon.png";

type SettingsTab = "general" | "notifications" | "composing" | "mail-rules" | "people" | "accounts" | "shortcuts" | "ai" | "about";

const tabs: { id: SettingsTab; label: string; icon: LucideIcon }[] = [
  { id: "general", label: "General", icon: Settings },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "composing", label: "Composing", icon: PenLine },
  { id: "mail-rules", label: "Mail Rules", icon: Filter },
  { id: "people", label: "People", icon: Users },
  { id: "accounts", label: "Accounts", icon: UserCircle },
  { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
  { id: "ai", label: "AI", icon: Sparkles },
  { id: "about", label: "About", icon: Info },
];

export function SettingsPage() {
  const theme = useUIStore((s) => s.theme);
  const setTheme = useUIStore((s) => s.setTheme);
  const t = useT();
  const language = useI18nStore((s) => s.language);
  const readingPanePosition = useUIStore((s) => s.readingPanePosition);
  const setReadingPanePosition = useUIStore((s) => s.setReadingPanePosition);
  const emailDensity = useUIStore((s) => s.emailDensity);
  const setEmailDensity = useUIStore((s) => s.setEmailDensity);
  const fontScale = useUIStore((s) => s.fontScale);
  const setFontScale = useUIStore((s) => s.setFontScale);
  const colorTheme = useUIStore((s) => s.colorTheme);
  const setColorTheme = useUIStore((s) => s.setColorTheme);
  const defaultReplyMode = useUIStore((s) => s.defaultReplyMode);
  const setDefaultReplyMode = useUIStore((s) => s.setDefaultReplyMode);
  const markAsReadBehavior = useUIStore((s) => s.markAsReadBehavior);
  const setMarkAsReadBehavior = useUIStore((s) => s.setMarkAsReadBehavior);
  const sendAndArchive = useUIStore((s) => s.sendAndArchive);
  const setSendAndArchive = useUIStore((s) => s.setSendAndArchive);
  const inboxViewMode = useUIStore((s) => s.inboxViewMode);
  const setInboxViewMode = useUIStore((s) => s.setInboxViewMode);
  const reduceMotion = useUIStore((s) => s.reduceMotion);
  const setReduceMotion = useUIStore((s) => s.setReduceMotion);
  const accounts = useAccountStore((s) => s.accounts);
  const isImapActiveAccount =
    accounts.find((a) => a.isActive)?.provider === "imap";
  const removeAccountFromStore = useAccountStore((s) => s.removeAccount);
  const { tab } = useParams({ strict: false }) as { tab?: string };
  const activeTab = (tab && tabs.some((t) => t.id === tab) ? tab : "general") as SettingsTab;
  const setActiveTab = (t: SettingsTab) => navigateToSettings(t);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [undoSendDelay, setUndoSendDelay] = useState("5");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [apiSettingsSaved, setApiSettingsSaved] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncPeriodDays, setSyncPeriodDays] = useState("90");
  const [blockRemoteImages, setBlockRemoteImages] = useState(true);
  const [phishingDetectionEnabled, setPhishingDetectionEnabled] = useState(true);
  const [phishingSensitivity, setPhishingSensitivity] = useState<"low" | "default" | "high">("default");
  const [autostartEnabled, setAutostartEnabled] = useState(false);
  const [aiProvider, setAiProvider] = useState<"claude" | "openai" | "gemini" | "ollama" | "copilot" | "custom">("claude");
  const [claudeApiKey, setClaudeApiKey] = useState("");
  const [openaiApiKey, setOpenaiApiKey] = useState("");
  const [geminiApiKey, setGeminiApiKey] = useState("");
  const [copilotApiKey, setCopilotApiKey] = useState("");
  const [customBaseUrl, setCustomBaseUrl] = useState("");
  const [customApiKey, setCustomApiKey] = useState("");
  const [customModel, setCustomModel] = useState("");
  const [customModels, setCustomModels] = useState<string[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelListError, setModelListError] = useState(false);
  const [ollamaServerUrl, setOllamaServerUrl] = useState("http://localhost:11434");
  const [ollamaModel, setOllamaModel] = useState("llama3.2");
  const [claudeModel, setClaudeModel] = useState("claude-haiku-4-5-20251001");
  const [openaiModel, setOpenaiModel] = useState("gpt-4o-mini");
  const [geminiModel, setGeminiModel] = useState("gemini-2.5-flash-preview-05-20");
  const [copilotModel, setCopilotModel] = useState("openai/gpt-4o-mini");
  const [aiEnabled, setAiEnabled] = useState(true);
  const [aiAutoCategorize, setAiAutoCategorize] = useState(true);
  const [aiAutoPrioritize, setAiAutoPrioritize] = useState(true);
  const [aiAutoSummarize, setAiAutoSummarize] = useState(true);
  const [aiKeySaved, setAiKeySaved] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<"success" | "fail" | null>(null);
  const [aiAutoDraftEnabled, setAiAutoDraftEnabled] = useState(true);
  const [aiWritingStyleEnabled, setAiWritingStyleEnabled] = useState(true);
  const [jetEnabled, setJetEnabled] = useState(false);
  const [jetBaseUrl, setJetBaseUrl] = useState("http://127.0.0.1:10000");
  const [jetModel, setJetModel] = useState("jet-0.6b");
  const [jetApiKey, setJetApiKey] = useState("");
  const [jetKeySaved, setJetKeySaved] = useState(false);
  const [jetTesting, setJetTesting] = useState(false);
  const [jetTestResult, setJetTestResult] = useState<"success" | "fail" | null>(null);
  const [jetCategoryConfidence, setJetCategoryConfidence] = useState("0.50");
  const [jetPriorityConfidence, setJetPriorityConfidence] = useState("0.45");
  const [jetSmartLabelThreshold, setJetSmartLabelThreshold] = useState("0.50");
  const [styleAnalyzing, setStyleAnalyzing] = useState(false);
  const [styleAnalyzeDone, setStyleAnalyzeDone] = useState(false);
  const [cacheMaxMb, setCacheMaxMb] = useState("500");
  const [cacheSizeMb, setCacheSizeMb] = useState<number | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [proxyMode, setProxyMode] = useState<"auto" | "off" | "custom">("auto");
  const [proxyUrl, setProxyUrl] = useState("");
  const [proxyTesting, setProxyTesting] = useState(false);
  const [proxyTestResult, setProxyTestResult] = useState<{ ok: boolean; latencyMs?: number; error?: string } | null>(null);
  const [reauthStatus, setReauthStatus] = useState<Record<string, "idle" | "authorizing" | "done" | "error">>({});
  const [resyncStatus, setResyncStatus] = useState<Record<string, "idle" | "syncing" | "done" | "error">>({});
  const [autoArchiveCategories, setAutoArchiveCategories] = useState<Set<string>>(() => new Set());
  const [smartNotifications, setSmartNotifications] = useState(true);
  const [notifyCategories, setNotifyCategories] = useState<Set<string>>(() => new Set(["Primary"]));
  const [vipSenders, setVipSenders] = useState<{ email_address: string; display_name: string | null }[]>([]);
  const [newVipEmail, setNewVipEmail] = useState("");

  // Fetch the model catalog from a custom OpenAI-compatible endpoint's /models
  // route (e.g. the magpie gateway at 127.0.0.1:3425).
  const fetchModelList = async (url: string, key: string) => {
    setFetchingModels(true);
    setModelListError(false);
    try {
      const { listCustomModels } = await import("@/services/ai/providers/customProvider");
      const models = await listCustomModels(url, key);
      setCustomModels(models);
    } catch (err) {
      console.error("Failed to fetch model list:", err);
      setCustomModels([]);
      setModelListError(true);
    } finally {
      setFetchingModels(false);
    }
  };

  // Persist the custom OpenAI-compatible provider config right away. Saving only
  // on the 保存 button meant a picked model chip (or edited field) was lost on a
  // webview reload / app restart, which looked like the setting "reverting" to
  // whatever had been saved last time.
  const persistCustomConfig = useCallback(
    async (overrides?: { baseUrl?: string; model?: string; apiKey?: string }) => {
      const baseUrl = (overrides?.baseUrl ?? customBaseUrl).trim();
      const model = (overrides?.model ?? customModel).trim();
      const apiKey = (overrides?.apiKey ?? customApiKey).trim();
      if (baseUrl) await setSetting("custom_base_url", baseUrl);
      if (model) await setSetting("custom_model", model);
      if (apiKey) await setSecureSetting("custom_api_key", apiKey);
      const { clearProviderClients } = await import("@/services/ai/providerManager");
      clearProviderClients();
      setAiTestResult(null);
      setAiKeySaved(true);
      setTimeout(() => setAiKeySaved(false), 2000);
    },
    [customBaseUrl, customModel, customApiKey],
  );

  // Test the values currently in the form (not the last saved ones). The shared
  // testConnection() helper reads the DB, so testing right after editing a model
  // used to exercise the previous config and look like the edit had no effect.
  const testCustomConnection = useCallback(async () => {
    setAiTesting(true);
    setAiTestResult(null);
    try {
      const { createCustomProvider } = await import("@/services/ai/providers/customProvider");
      const client = createCustomProvider(customBaseUrl.trim(), customApiKey.trim(), customModel.trim());
      setAiTestResult((await client.testConnection()) ? "success" : "fail");
    } catch {
      setAiTestResult("fail");
    } finally {
      setAiTesting(false);
    }
  }, [customBaseUrl, customApiKey, customModel]);

  // Global proxy for AI provider requests and update checks (mail traffic
  // is never proxied). Mode/url changes invalidate the proxyManager cache so
  // the next request picks up the new setting without an app restart.
  const handleProxyModeChange = async (mode: "auto" | "off" | "custom") => {
    if (mode === proxyMode) return;
    setProxyMode(mode);
    setProxyTestResult(null);
    await setSetting("proxy_mode", mode);
    const { clearProxyConfigCache } = await import("@/services/network/proxyManager");
    clearProxyConfigCache();
  };

  const handleProxyTest = async () => {
    setProxyTesting(true);
    setProxyTestResult(null);
    try {
      if (proxyMode === "custom") {
        await setSetting("proxy_url", proxyUrl.trim());
      }
      const { testProxy, clearProxyConfigCache } = await import("@/services/network/proxyManager");
      clearProxyConfigCache();
      setProxyTestResult(await testProxy());
    } finally {
      setProxyTesting(false);
    }
  };


  // Load settings from DB
  useEffect(() => {
    async function load() {
      const notif = await getSetting("notifications_enabled");
      setNotificationsEnabled(notif !== "false");
      const delay = await getSetting("undo_send_delay_seconds");
      setUndoSendDelay(delay ?? "5");
      const id = await getSetting("google_client_id");
      setClientId(id ?? "");
      const secret = await getSecureSetting("google_client_secret");
      setClientSecret(secret ?? "");
      const blockImg = await getSetting("block_remote_images");
      setBlockRemoteImages(blockImg !== "false");
      const phishingEnabled = await getSetting("phishing_detection_enabled");
      setPhishingDetectionEnabled(phishingEnabled !== "false");
      const phishingSens = await getSetting("phishing_sensitivity");
      if (phishingSens === "low" || phishingSens === "high") setPhishingSensitivity(phishingSens);
      const syncDays = await getSetting("sync_period_days");
      setSyncPeriodDays(syncDays ?? "90");

      // Load autostart state
      try {
        const { isEnabled } = await import("@tauri-apps/plugin-autostart");
        setAutostartEnabled(await isEnabled());
      } catch {
        // autostart plugin may not be available in dev
      }

      // Load AI settings
      const provider = await getSetting("ai_provider");
      if (provider === "openai" || provider === "gemini" || provider === "ollama" || provider === "copilot" || provider === "custom") setAiProvider(provider);
      const customUrlVal = await getSetting("custom_base_url");
      if (customUrlVal) setCustomBaseUrl(customUrlVal);
      const customModelVal = await getSetting("custom_model");
      if (customModelVal) setCustomModel(customModelVal);
      const customKeyVal = await getSecureSetting("custom_api_key");
      setCustomApiKey(customKeyVal ?? "");
      const ollamaUrl = await getSetting("ollama_server_url");
      if (ollamaUrl) setOllamaServerUrl(ollamaUrl);
      const ollamaModelVal = await getSetting("ollama_model");
      if (ollamaModelVal) setOllamaModel(ollamaModelVal);
      const claudeModelVal = await getSetting("claude_model");
      if (claudeModelVal) setClaudeModel(claudeModelVal);
      const openaiModelVal = await getSetting("openai_model");
      if (openaiModelVal) setOpenaiModel(openaiModelVal);
      const geminiModelVal = await getSetting("gemini_model");
      if (geminiModelVal) setGeminiModel(geminiModelVal);
      const aiKey = await getSecureSetting("claude_api_key");
      setClaudeApiKey(aiKey ?? "");
      const oaiKey = await getSecureSetting("openai_api_key");
      setOpenaiApiKey(oaiKey ?? "");
      const gemKey = await getSecureSetting("gemini_api_key");
      setGeminiApiKey(gemKey ?? "");
      const copKey = await getSecureSetting("copilot_api_key");
      setCopilotApiKey(copKey ?? "");
      const copilotModelVal = await getSetting("copilot_model");
      if (copilotModelVal) setCopilotModel(copilotModelVal);
      const aiEn = await getSetting("ai_enabled");
      setAiEnabled(aiEn !== "false");
      const aiCat = await getSetting("ai_auto_categorize");
      setAiAutoCategorize(aiCat !== "false");
      const aiPrio = await getSetting("ai_auto_prioritize");
      setAiAutoPrioritize(aiPrio !== "false");
      const aiSum = await getSetting("ai_auto_summarize");
      setAiAutoSummarize(aiSum !== "false");
      const aiDraft = await getSetting("ai_auto_draft_enabled");
      setAiAutoDraftEnabled(aiDraft !== "false");
      const aiStyle = await getSetting("ai_writing_style_enabled");
      setAiWritingStyleEnabled(aiStyle !== "false");

      // Load local decision model (Jet) settings
      const decisionProvider = await getSetting("ai_decision_provider");
      setJetEnabled(decisionProvider === "jet");
      const jetUrlVal = await getSetting("jet_base_url");
      if (jetUrlVal) setJetBaseUrl(jetUrlVal);
      const jetModelVal = await getSetting("jet_model");
      if (jetModelVal) setJetModel(jetModelVal);
      setJetApiKey((await getSecureSetting("jet_api_key")) ?? "");
      const jetCatVal = await getSetting("jet_category_confidence");
      if (jetCatVal) setJetCategoryConfidence(jetCatVal);
      const jetPriVal = await getSetting("jet_priority_confidence");
      if (jetPriVal) setJetPriorityConfidence(jetPriVal);
      const jetLabelVal = await getSetting("jet_smart_label_threshold");
      if (jetLabelVal) setJetSmartLabelThreshold(jetLabelVal);

      // Load auto-archive categories
      const autoArchive = await getSetting("auto_archive_categories");
      if (autoArchive) {
        setAutoArchiveCategories(new Set(autoArchive.split(",").map((s) => s.trim()).filter(Boolean)));
      }

      // Load smart notification settings
      const smartNotif = await getSetting("smart_notifications");
      setSmartNotifications(smartNotif !== "false");
      const notifCats = await getSetting("notify_categories");
      if (notifCats) {
        setNotifyCategories(new Set(notifCats.split(",").map((s) => s.trim()).filter(Boolean)));
      }
      try {
        const { getAllVipSenders } = await import("@/services/db/notificationVips");
        const activeId = accounts.find((a) => a.isActive)?.id;
        if (activeId) {
          const vips = await getAllVipSenders(activeId);
          setVipSenders(vips.map((v) => ({ email_address: v.email_address, display_name: v.display_name })));
        }
      } catch {
        // VIP table may not exist yet
      }

      // Load cache settings
      const cacheMax = await getSetting("attachment_cache_max_mb");
      setCacheMaxMb(cacheMax ?? "500");

      // Load proxy settings
      const pMode = await getSetting("proxy_mode");
      if (pMode === "off" || pMode === "custom") setProxyMode(pMode);
      const pUrl = await getSetting("proxy_url");
      if (pUrl) setProxyUrl(pUrl);
      try {
        const { getCacheSize } = await import("@/services/attachments/cacheManager");
        const size = await getCacheSize();
        setCacheSizeMb(Math.round(size / (1024 * 1024) * 10) / 10);
      } catch {
        // cache manager may not be available
      }
    }
    load();
  }, []);

  const handleNotificationsToggle = useCallback(async () => {
    const newVal = !notificationsEnabled;
    setNotificationsEnabled(newVal);
    await setSetting("notifications_enabled", newVal ? "true" : "false");
  }, [notificationsEnabled]);

  const handleUndoDelayChange = useCallback(async (value: string) => {
    setUndoSendDelay(value);
    await setSetting("undo_send_delay_seconds", value);
  }, []);

  const handleSaveApiSettings = useCallback(async () => {
    const trimmedId = clientId.trim();
    if (trimmedId) {
      await setSetting("google_client_id", trimmedId);
    }
    const trimmedSecret = clientSecret.trim();
    if (trimmedSecret) {
      await setSecureSetting("google_client_secret", trimmedSecret);
    }
    setApiSettingsSaved(true);
    setTimeout(() => setApiSettingsSaved(false), 2000);
  }, [clientId, clientSecret]);

  const handleManualSync = useCallback(async () => {
    const activeIds = accounts.filter((a) => a.isActive).map((a) => a.id);
    if (activeIds.length === 0) return;
    setIsSyncing(true);
    try {
      await triggerSync(activeIds);
    } finally {
      setIsSyncing(false);
    }
  }, [accounts]);

  const handleForceFullSync = useCallback(async () => {
    const activeIds = accounts.filter((a) => a.isActive).map((a) => a.id);
    if (activeIds.length === 0) return;
    setIsSyncing(true);
    try {
      await forceFullSync(activeIds);
    } finally {
      setIsSyncing(false);
    }
  }, [accounts]);

  const handleAutostartToggle = useCallback(async () => {
    try {
      const { enable, disable } = await import("@tauri-apps/plugin-autostart");
      if (autostartEnabled) {
        await disable();
      } else {
        await enable();
      }
      setAutostartEnabled(!autostartEnabled);
    } catch (err) {
      console.error("Failed to toggle autostart:", err);
    }
  }, [autostartEnabled]);

  const handleRemoveAccount = useCallback(
    async (accountId: string) => {
      removeClient(accountId);
      await deleteAccount(accountId);
      removeAccountFromStore(accountId);
    },
    [removeAccountFromStore],
  );

  const handleReauthorizeAccount = useCallback(
    async (accountId: string, email: string) => {
      setReauthStatus((prev) => ({ ...prev, [accountId]: "authorizing" }));
      try {
        await reauthorizeAccount(accountId, email);
        setReauthStatus((prev) => ({ ...prev, [accountId]: "done" }));
        setTimeout(() => {
          setReauthStatus((prev) => ({ ...prev, [accountId]: "idle" }));
        }, 3000);
      } catch (err) {
        console.error("Re-authorization failed:", err);
        setReauthStatus((prev) => ({ ...prev, [accountId]: "error" }));
        setTimeout(() => {
          setReauthStatus((prev) => ({ ...prev, [accountId]: "idle" }));
        }, 3000);
      }
    },
    [],
  );

  const handleResyncAccount = useCallback(
    async (accountId: string) => {
      setResyncStatus((prev) => ({ ...prev, [accountId]: "syncing" }));
      try {
        await resyncAccount(accountId);
        setResyncStatus((prev) => ({ ...prev, [accountId]: "done" }));
        setTimeout(() => {
          setResyncStatus((prev) => ({ ...prev, [accountId]: "idle" }));
        }, 3000);
      } catch (err) {
        console.error("Resync failed:", err);
        setResyncStatus((prev) => ({ ...prev, [accountId]: "error" }));
        setTimeout(() => {
          setResyncStatus((prev) => ({ ...prev, [accountId]: "idle" }));
        }, 3000);
      }
    },
    [],
  );

  const activeTabDef = tabs.find((t) => t.id === activeTab);

  return (
    <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-bg-primary/50">
      {/* Header */}
      <div className="flex items-center gap-3 px-5 py-3 border-b border-border-primary shrink-0 bg-bg-primary/60 backdrop-blur-sm">
        <button
          onClick={() => navigateToLabel("inbox")}
          className="p-1.5 -ml-1 rounded-md text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors"
          title={t("Back to Inbox")}
        >
          <ArrowLeft size={18} />
        </button>
        <h1 className="text-base font-semibold text-text-primary">{t("Settings")}</h1>
      </div>

      {/* Body: sidebar nav + content */}
      <div className="flex flex-1 min-h-0">
        {/* Vertical tab sidebar */}
        <nav className="w-48 border-r border-border-primary py-2 overflow-y-auto shrink-0 bg-bg-primary/30">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2.5 w-full px-4 py-2 text-[0.8125rem] transition-colors ${
                  isActive
                    ? "bg-bg-selected text-accent font-medium"
                    : "text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                }`}
              >
                <Icon size={15} className="shrink-0" />
                {t(tab.label)}
              </button>
            );
          })}
        </nav>

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto">
          <div className="max-w-2xl px-8 py-6">
            {/* Tab title */}
            {activeTabDef && (
              <div className="mb-6">
                <h2 className="text-lg font-semibold text-text-primary">
                  {t(activeTabDef.label)}
                </h2>
              </div>
            )}

            <div className="space-y-8">
              {activeTab === "general" && (
                <>
                  <Section title={t("Appearance")}>
                    <SettingRow label={t("Language")}>
                      <select
                        value={language}
                        onChange={(e) => {
                          void changeLanguage(e.target.value as "en" | "zh-CN");
                        }}
                        className="w-48 bg-bg-tertiary text-text-primary text-sm px-3 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
                      >
                        {LANGUAGES.map((lang) => (
                          <option key={lang.value} value={lang.value}>
                            {lang.nativeLabel}
                          </option>
                        ))}
                      </select>
                    </SettingRow>
                    <SettingRow label={t("Theme")}>
                      <select
                        value={theme}
                        onChange={(e) => {
                          const val = e.target.value as "light" | "dark" | "system";
                          setTheme(val);
                          setSetting("theme", val);
                        }}
                        className="w-48 bg-bg-tertiary text-text-primary text-sm px-3 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
                      >
                        <option value="system">{t("System")}</option>
                        <option value="light">{t("Light")}</option>
                        <option value="dark">{t("Dark")}</option>
                      </select>
                    </SettingRow>
                    <SettingRow label={t("Reading pane")}>
                      <select
                        value={readingPanePosition}
                        onChange={(e) => {
                          setReadingPanePosition(e.target.value as "right" | "bottom" | "hidden");
                        }}
                        className="w-48 bg-bg-tertiary text-text-primary text-sm px-3 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
                      >
                        <option value="right">{t("Right")}</option>
                        <option value="bottom">{t("Bottom")}</option>
                        <option value="hidden">{t("Off")}</option>
                      </select>
                    </SettingRow>
                    <SettingRow label={t("Email density")}>
                      <select
                        value={emailDensity}
                        onChange={(e) => {
                          setEmailDensity(e.target.value as "compact" | "default" | "spacious");
                        }}
                        className="w-48 bg-bg-tertiary text-text-primary text-sm px-3 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
                      >
                        <option value="compact">{t("Compact")}</option>
                        <option value="default">{t("Default")}</option>
                        <option value="spacious">{t("Spacious")}</option>
                      </select>
                    </SettingRow>
                    <SettingRow label={t("Font size")}>
                      <select
                        value={fontScale}
                        onChange={(e) => {
                          setFontScale(e.target.value as "small" | "default" | "large" | "xlarge");
                        }}
                        className="w-48 bg-bg-tertiary text-text-primary text-sm px-3 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
                      >
                        <option value="small">{t("Small")}</option>
                        <option value="default">{t("Default")}</option>
                        <option value="large">{t("Large")}</option>
                        <option value="xlarge">{t("Extra Large")}</option>
                      </select>
                    </SettingRow>
                    <SettingRow label={t("Accent color")}>
                      <div className="flex items-center gap-2">
                        {COLOR_THEMES.map((themeOption) => {
                          const isSelected = colorTheme === themeOption.id;
                          return (
                            <button
                              key={themeOption.id}
                              onClick={() => setColorTheme(themeOption.id)}
                              title={t(themeOption.name)}
                              className={`relative w-7 h-7 rounded-full transition-all ${
                                isSelected
                                  ? "ring-2 ring-offset-2 ring-offset-bg-primary scale-110"
                                  : "hover:scale-105"
                              }`}
                              style={{
                                backgroundColor: themeOption.swatch,
                                boxShadow: isSelected
                                  ? `0 0 0 2px var(--color-bg-primary), 0 0 0 4px ${themeOption.swatch}`
                                  : undefined,
                              }}
                            >
                              {isSelected && (
                                <Check size={14} className="absolute inset-0 m-auto text-white drop-shadow-sm" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </SettingRow>
                    <SettingRow label={t("Inbox view mode")}>
                      <select
                        value={inboxViewMode}
                        onChange={(e) => {
                          setInboxViewMode(e.target.value as "unified" | "split");
                        }}
                        className="w-48 bg-bg-tertiary text-text-primary text-sm px-3 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
                      >
                        <option value="unified">{t("Unified")}</option>
                        <option value="split">{t("Split (Categories)")}</option>
                      </select>
                    </SettingRow>
                    <ToggleRow
                      label={t("Reduce motion")}
                      description={t("Disable animated background effects (fixes flickering on some GPUs)")}
                      checked={reduceMotion}
                      onToggle={() => setReduceMotion(!reduceMotion)}
                    />
                  </Section>

                  <SidebarNavEditor />

                  <Section title={t("Startup")}>
                    <ToggleRow
                      label={t("Launch at login")}
                      description={t("Start Velo automatically when you log in (minimized to tray)")}
                      checked={autostartEnabled}
                      onToggle={handleAutostartToggle}
                    />
                  </Section>

                  <Section title={t("Privacy & Security")}>
                    <ToggleRow
                      label={t("Block remote images")}
                      description={t("Hides tracking pixels and remote images until you choose to load them")}
                      checked={blockRemoteImages}
                      onToggle={async () => {
                        const newVal = !blockRemoteImages;
                        setBlockRemoteImages(newVal);
                        await setSetting("block_remote_images", newVal ? "true" : "false");
                      }}
                    />
                    <ToggleRow
                      label={t("Phishing link detection")}
                      description={t("Scan message links for phishing indicators and show warnings")}
                      checked={phishingDetectionEnabled}
                      onToggle={async () => {
                        const newVal = !phishingDetectionEnabled;
                        setPhishingDetectionEnabled(newVal);
                        await setSetting("phishing_detection_enabled", newVal ? "true" : "false");
                      }}
                    />
                    {phishingDetectionEnabled && (
                      <SettingRow label={t("Detection sensitivity")}>
                        <select
                          value={phishingSensitivity}
                          onChange={async (e) => {
                            const val = e.target.value as "low" | "default" | "high";
                            setPhishingSensitivity(val);
                            await setSetting("phishing_sensitivity", val);
                          }}
                          className="w-48 bg-bg-tertiary text-text-primary text-sm px-3 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
                        >
                          <option value="low">{t("Low (fewer warnings)")}</option>
                          <option value="default">{t("Default")}</option>
                          <option value="high">{t("High (more warnings)")}</option>
                        </select>
                      </SettingRow>
                    )}
                  </Section>

                  <Section title={t("Storage")}>
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-sm text-text-secondary">{t("Attachment cache")}</span>
                        <p className="text-xs text-text-tertiary mt-0.5">
                          {cacheSizeMb !== null ? t("{size} MB used", { size: cacheSizeMb }) : t("Calculating...")}
                        </p>
                      </div>
                      <Button
                        variant="secondary"
                        onClick={async () => {
                          setClearingCache(true);
                          try {
                            const { clearAllCache } = await import("@/services/attachments/cacheManager");
                            await clearAllCache();
                            setCacheSizeMb(0);
                          } catch (err) {
                            console.error("Failed to clear cache:", err);
                          } finally {
                            setClearingCache(false);
                          }
                        }}
                        disabled={clearingCache}
                        className="bg-bg-tertiary text-text-primary border border-border-primary"
                      >
                        {clearingCache ? t("Clearing...") : t("Clear Cache")}
                      </Button>
                    </div>
                    <SettingRow label={t("Max cache size")}>
                      <select
                        value={cacheMaxMb}
                        onChange={async (e) => {
                          const val = e.target.value;
                          setCacheMaxMb(val);
                          await setSetting("attachment_cache_max_mb", val);
                        }}
                        className="w-48 bg-bg-tertiary text-text-primary text-sm px-3 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
                      >
                        <option value="100">{t("100 MB")}</option>
                        <option value="250">{t("250 MB")}</option>
                        <option value="500">{t("500 MB")}</option>
                        <option value="1000">{t("1 GB")}</option>
                        <option value="2000">{t("2 GB")}</option>
                      </select>
                    </SettingRow>
                  </Section>

                  <Section title={t("Network")}>
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <span className="text-sm text-text-secondary">{t("Proxy")}</span>
                        <p className="text-xs text-text-tertiary mt-0.5 max-w-md">
                          {proxyMode === "custom"
                            ? t("Custom: provider requests and update checks go through the proxy below")
                            : proxyMode === "off"
                              ? t("Off: provider requests and update checks go direct")
                              : t("Auto: follow system proxy settings; direct when none is configured")}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-2 shrink-0">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={handleProxyTest}
                          disabled={
                            proxyTesting ||
                            (proxyMode === "custom" && !/^https?:\/\/.+/.test(proxyUrl.trim()))
                          }
                          className="bg-bg-tertiary text-text-primary border border-border-primary"
                        >
                          {proxyTesting ? t("Testing...") : t("Test")}
                        </Button>
                        <div className="inline-flex items-center bg-bg-tertiary rounded-md p-0.5 gap-0.5 border border-border-primary">
                          {(["auto", "off", "custom"] as const).map((mode) => (
                            <button
                              key={mode}
                              onClick={() => handleProxyModeChange(mode)}
                              className={`px-3 py-1 text-xs rounded-[5px] border transition-colors ${
                                proxyMode === mode
                                  ? "bg-bg-primary text-text-primary border-border-primary shadow-sm"
                                  : "text-text-tertiary border-transparent hover:text-text-primary"
                              }`}
                            >
                              {t(mode === "auto" ? "Auto" : mode === "off" ? "Off" : "Custom")}
                            </button>
                          ))}
                        </div>
                        {proxyTestResult && (
                          <span
                            className={`text-xs ${proxyTestResult.ok ? "text-success" : "text-danger"}`}
                          >
                            {proxyTestResult.ok
                              ? t(
                                  proxyMode === "custom"
                                    ? "Proxy available · {ms}ms"
                                    : "Connected · {ms}ms",
                                  { ms: proxyTestResult.latencyMs ?? 0 },
                                )
                              : t(proxyMode === "custom" ? "Proxy unavailable" : "Connection failed")}
                          </span>
                        )}
                      </div>
                    </div>
                    {proxyMode === "custom" && (
                      <div>
                        <TextField
                          label={t("Proxy address")}
                          size="md"
                          value={proxyUrl}
                          onChange={(e) => setProxyUrl(e.target.value)}
                          onBlur={async () => {
                            await setSetting("proxy_url", proxyUrl.trim());
                            const { clearProxyConfigCache } = await import(
                              "@/services/network/proxyManager"
                            );
                            clearProxyConfigCache();
                          }}
                          placeholder="http://127.0.0.1:7890"
                        />
                        <p className="text-xs text-text-tertiary mt-1.5">
                          {t("Supports http:// and https:// proxy addresses")}
                        </p>
                      </div>
                    )}
                    <p className="text-xs text-text-tertiary">
                      {t(
                        "Applies to AI provider requests and app update checks. Mail traffic (Gmail / IMAP) is not proxied.",
                      )}
                    </p>
                  </Section>
                </>
              )}

              {activeTab === "notifications" && (
                <>
                  <Section title={t("Notifications")}>
                    <ToggleRow
                      label={t("Enable notifications")}
                      checked={notificationsEnabled}
                      onToggle={handleNotificationsToggle}
                    />
                    <ToggleRow
                      label={t("Smart notifications")}
                      description={t("Only notify for selected categories and VIP senders")}
                      checked={smartNotifications}
                      onToggle={async () => {
                        const newVal = !smartNotifications;
                        setSmartNotifications(newVal);
                        await setSetting("smart_notifications", newVal ? "true" : "false");
                      }}
                    />
                  </Section>

                  {smartNotifications && (
                    <>
                      <Section title={t("Category Filters")}>
                        <div>
                          <span className="text-sm text-text-secondary">{t("Notify for categories")}</span>
                          <div className="flex flex-wrap gap-2 mt-2">
                            {(["Primary", "Updates", "Promotions", "Social", "Newsletters"] as const).map((cat) => (
                              <button
                                key={cat}
                                onClick={async () => {
                                  const next = new Set(notifyCategories);
                                  if (next.has(cat)) next.delete(cat);
                                  else next.add(cat);
                                  setNotifyCategories(next);
                                  await setSetting("notify_categories", [...next].join(","));
                                }}
                                className={`px-2.5 py-1 text-xs rounded-full transition-colors border ${
                                  notifyCategories.has(cat)
                                    ? "bg-accent/15 text-accent border-accent/30"
                                    : "bg-bg-tertiary text-text-tertiary border-border-primary hover:text-text-primary"
                                }`}
                              >
                                {t(cat)}
                              </button>
                            ))}
                          </div>
                        </div>
                      </Section>

                      <Section title={t("VIP Senders")}>
                        <p className="text-xs text-text-tertiary mb-2">
                          {t("These senders always trigger notifications regardless of category")}
                        </p>
                        <div className="space-y-1.5">
                          {vipSenders.map((vip) => (
                            <div key={vip.email_address} className="flex items-center justify-between py-1.5 px-3 bg-bg-secondary rounded-md">
                              <span className="text-xs text-text-primary truncate">
                                {vip.display_name ? `${vip.display_name} (${vip.email_address})` : vip.email_address}
                              </span>
                              <button
                                onClick={async () => {
                                  const activeId = accounts.find((a) => a.isActive)?.id;
                                  if (!activeId) return;
                                  const { removeVipSender } = await import("@/services/db/notificationVips");
                                  await removeVipSender(activeId, vip.email_address);
                                  setVipSenders((prev) => prev.filter((v) => v.email_address !== vip.email_address));
                                }}
                                className="text-xs text-danger hover:text-danger/80 ml-2 shrink-0"
                              >
                                {t("Remove")}
                              </button>
                            </div>
                          ))}
                        </div>
                        <div className="flex gap-2 mt-2">
                          <input
                            type="email"
                            value={newVipEmail}
                            onChange={(e) => setNewVipEmail(e.target.value)}
                            placeholder="email@example.com"
                            className="flex-1 px-3 py-1.5 bg-bg-tertiary border border-border-primary rounded-md text-xs text-text-primary outline-none focus:border-accent"
                            onKeyDown={async (e) => {
                              if (e.key !== "Enter" || !newVipEmail.trim()) return;
                              const activeId = accounts.find((a) => a.isActive)?.id;
                              if (!activeId) return;
                              const { addVipSender } = await import("@/services/db/notificationVips");
                              await addVipSender(activeId, newVipEmail.trim());
                              setVipSenders((prev) => [...prev, { email_address: newVipEmail.trim().toLowerCase(), display_name: null }]);
                              setNewVipEmail("");
                            }}
                          />
                          <Button
                            variant="primary"
                            onClick={async () => {
                              if (!newVipEmail.trim()) return;
                              const activeId = accounts.find((a) => a.isActive)?.id;
                              if (!activeId) return;
                              const { addVipSender } = await import("@/services/db/notificationVips");
                              await addVipSender(activeId, newVipEmail.trim());
                              setVipSenders((prev) => [...prev, { email_address: newVipEmail.trim().toLowerCase(), display_name: null }]);
                              setNewVipEmail("");
                            }}
                            disabled={!newVipEmail.trim()}
                          >
                            {t("Add")}
                          </Button>
                        </div>
                      </Section>
                    </>
                  )}
                </>
              )}

              {activeTab === "composing" && (
                <>
                  <Section title={t("Sending")}>
                    <SettingRow label={t("Undo send delay")}>
                      <select
                        value={undoSendDelay}
                        onChange={(e) => handleUndoDelayChange(e.target.value)}
                        className="w-48 bg-bg-tertiary text-text-primary text-sm px-3 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
                      >
                        <option value="5">{t("5 seconds")}</option>
                        <option value="10">{t("10 seconds")}</option>
                        <option value="30">{t("30 seconds")}</option>
                      </select>
                    </SettingRow>
                    <ToggleRow
                      label={t("Send and archive")}
                      description={t("Automatically archive threads after sending a reply")}
                      checked={sendAndArchive}
                      onToggle={() => setSendAndArchive(!sendAndArchive)}
                    />
                  </Section>

                  <Section title={t("Behavior")}>
                    <SettingRow label={t("Default reply action")}>
                      <select
                        value={defaultReplyMode}
                        onChange={(e) => {
                          setDefaultReplyMode(e.target.value as "reply" | "replyAll");
                        }}
                        className="w-48 bg-bg-tertiary text-text-primary text-sm px-3 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
                      >
                        <option value="reply">{t("Reply")}</option>
                        <option value="replyAll">{t("Reply All")}</option>
                      </select>
                    </SettingRow>
                    <SettingRow label={t("Mark as read")}>
                      <select
                        value={markAsReadBehavior}
                        onChange={(e) => {
                          setMarkAsReadBehavior(e.target.value as "instant" | "2s" | "manual");
                        }}
                        className="w-48 bg-bg-tertiary text-text-primary text-sm px-3 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
                      >
                        <option value="instant">{t("Instantly")}</option>
                        <option value="2s">{t("After 2 seconds")}</option>
                        <option value="manual">{t("Manually")}</option>
                      </select>
                    </SettingRow>
                  </Section>

                  <Section title={t("Signatures")}>
                    <SignatureEditor />
                  </Section>

                  <Section title={t("Templates")}>
                    <TemplateEditor />
                  </Section>
                </>
              )}

              {activeTab === "mail-rules" && (
                <>
                  {isImapActiveAccount ? (
                    <Section title={t("Labels")}>
                      <p className="text-xs text-text-tertiary mb-3">
                        {t("IMAP accounts organize mail with server folders. Create, rename, or delete folders directly on your mail server — in the app, drag threads onto a folder in the sidebar to move them.")}
                      </p>
                    </Section>
                  ) : (
                    <Section title={t("Labels")}>
                      <p className="text-xs text-text-tertiary mb-3">
                        {t("Create, rename, recolor, delete, or reorder your Gmail labels.")}
                      </p>
                      <LabelEditor />
                    </Section>
                  )}

                  <Section title={t("Filters")}>
                    <p className="text-xs text-text-tertiary mb-3">
                      {t("Filters automatically apply actions to new incoming emails during sync.")}
                    </p>
                    <FilterEditor />
                  </Section>

                  <Section title={t("Smart Labels")}>
                    <p className="text-xs text-text-tertiary mb-3">
                      {t("Describe what emails should get a label using plain English. AI automatically labels matching emails during sync.")}
                    </p>
                    <SmartLabelEditor />
                  </Section>

                  <Section title={t("Smart Folders")}>
                    <p className="text-xs text-text-tertiary mb-3">
                      {t("Smart folders are saved searches that automatically show matching emails. Use search operators like")} <code className="bg-bg-tertiary px-1 rounded">is:unread</code>, <code className="bg-bg-tertiary px-1 rounded">from:</code>, <code className="bg-bg-tertiary px-1 rounded">has:attachment</code>, <code className="bg-bg-tertiary px-1 rounded">after:</code>.
                    </p>
                    <SmartFolderEditor />
                  </Section>

                  <Section title={t("Quick Steps")}>
                    <p className="text-xs text-text-tertiary mb-3">
                      {t("Quick steps let you chain multiple actions together into a single click. Apply them from the right-click menu on any thread.")}
                    </p>
                    <QuickStepEditor />
                  </Section>
                </>
              )}

              {activeTab === "people" && (
                <>
                  <Section title={t("Contacts")}>
                    <p className="text-xs text-text-tertiary mb-3">
                      {t("Contacts are automatically added when you send or receive emails. Edit display names or remove contacts below.")}
                    </p>
                    <ContactEditor />
                  </Section>

                  <Section title={t("Subscriptions")}>
                    <p className="text-xs text-text-tertiary mb-3">
                      {t("View all detected newsletter and promotional senders. Unsubscribe using RFC 8058 one-click POST, mailto, or browser fallback.")}
                    </p>
                    <SubscriptionManager />
                  </Section>
                </>
              )}

              {activeTab === "accounts" && (
                <>
                  <Section title={t("Mail Accounts")}>
                    {accounts.filter((a) => a.provider !== "caldav").length === 0 ? (
                      <p className="text-sm text-text-tertiary">
                        {t("No mail accounts connected")}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {accounts.filter((a) => a.provider !== "caldav").map((account) => {
                          const providerLabel = account.provider === "imap" ? "IMAP" : "Gmail";
                          return (
                            <div
                              key={account.id}
                              className="flex items-center justify-between py-2.5 px-4 bg-bg-secondary rounded-lg"
                            >
                              <div>
                                <div className="text-sm font-medium text-text-primary flex items-center gap-2">
                                  {account.displayName ?? account.email}
                                  <span className="text-[0.6rem] font-medium px-1.5 py-0.5 rounded-full bg-bg-tertiary text-text-tertiary">
                                    {providerLabel}
                                  </span>
                                </div>
                                <div className="text-xs text-text-tertiary">
                                  {account.email}
                                </div>
                              </div>
                              <div className="flex items-center gap-3">
                                <button
                                  onClick={() => handleReauthorizeAccount(account.id, account.email)}
                                  disabled={reauthStatus[account.id] === "authorizing"}
                                  className="text-xs text-accent hover:text-accent-hover transition-colors disabled:opacity-50"
                                >
                                  {reauthStatus[account.id] === "authorizing" && t("Waiting...")}
                                  {reauthStatus[account.id] === "done" && t("Done!")}
                                  {reauthStatus[account.id] === "error" && t("Failed")}
                                  {(!reauthStatus[account.id] || reauthStatus[account.id] === "idle") && t("Re-authorize")}
                                </button>
                                <button
                                  onClick={() => handleResyncAccount(account.id)}
                                  disabled={resyncStatus[account.id] === "syncing"}
                                  className="text-xs text-accent hover:text-accent-hover transition-colors disabled:opacity-50"
                                >
                                  {resyncStatus[account.id] === "syncing" && t("Resyncing...")}
                                  {resyncStatus[account.id] === "done" && t("Done!")}
                                  {resyncStatus[account.id] === "error" && t("Failed")}
                                  {(!resyncStatus[account.id] || resyncStatus[account.id] === "idle") && t("Resync")}
                                </button>
                                <button
                                  onClick={() => handleRemoveAccount(account.id)}
                                  className="text-xs text-danger hover:text-danger/80 transition-colors"
                                >
                                  {t("Remove")}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </Section>

                  {accounts.some((a) => a.provider === "caldav") && (
                    <Section title={t("Calendar Accounts")}>
                      <div className="space-y-2">
                        {accounts.filter((a) => a.provider === "caldav").map((account) => (
                          <div
                            key={account.id}
                            className="flex items-center justify-between py-2.5 px-4 bg-bg-secondary rounded-lg"
                          >
                            <div>
                              <div className="text-sm font-medium text-text-primary flex items-center gap-2">
                                {account.displayName ?? account.email}
                                <span className="text-[0.6rem] font-medium px-1.5 py-0.5 rounded-full bg-accent/10 text-accent">
                                  CalDAV
                                </span>
                              </div>
                              <div className="text-xs text-text-tertiary">
                                {account.email}
                              </div>
                            </div>
                            <button
                              onClick={() => handleRemoveAccount(account.id)}
                              className="text-xs text-danger hover:text-danger/80 transition-colors"
                            >
                              {t("Remove")}
                            </button>
                          </div>
                        ))}
                      </div>
                    </Section>
                  )}

                  <SendAsAliasesSection />

                  <ImapCalDavSection />

                  <Section title={t("Google API")}>
                    <div className="space-y-3">
                      <TextField
                        label={t("Client ID")}
                        size="md"
                        type="text"
                        value={clientId}
                        onChange={(e) => setClientId(e.target.value)}
                        placeholder={t("Google OAuth Client ID")}
                      />
                      <TextField
                        label={t("Client Secret")}
                        size="md"
                        type="password"
                        value={clientSecret}
                        onChange={(e) => setClientSecret(e.target.value)}
                        placeholder={t("Google OAuth Client Secret")}
                      />
                      <Button
                        variant="primary"
                        size="md"
                        onClick={handleSaveApiSettings}
                        disabled={!clientId.trim()}
                      >
                        {apiSettingsSaved ? t("Saved!") : t("Save")}
                      </Button>
                    </div>
                  </Section>

                  <Section title={t("Sync")}>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-text-secondary">
                        {t("Check for new mail")}
                      </span>
                      <Button
                        variant="primary"
                        size="md"
                        icon={<RefreshCw size={14} className={isSyncing ? "animate-spin" : ""} />}
                        onClick={handleManualSync}
                        disabled={isSyncing || accounts.length === 0}
                      >
                        {isSyncing ? t("Syncing...") : t("Sync now")}
                      </Button>
                    </div>
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-sm text-text-secondary">
                          {t("Full resync")}
                        </span>
                        <p className="text-xs text-text-tertiary mt-0.5">
                          {t("Re-download all emails from scratch")}
                        </p>
                      </div>
                      <Button
                        variant="secondary"
                        size="md"
                        icon={<RefreshCw size={14} className={isSyncing ? "animate-spin" : ""} />}
                        onClick={handleForceFullSync}
                        disabled={isSyncing || accounts.length === 0}
                        className="bg-bg-tertiary text-text-primary border border-border-primary"
                      >
                        {isSyncing ? t("Syncing...") : t("Full resync")}
                      </Button>
                    </div>
                  </Section>

                  <Section title={t("Sync Period")}>
                    <SettingRow label={t("Sync emails from")}>
                      <select
                        value={syncPeriodDays}
                        onChange={async (e) => {
                          const val = e.target.value;
                          setSyncPeriodDays(val);
                          await setSetting("sync_period_days", val);
                        }}
                        className="w-48 bg-bg-tertiary text-text-primary text-sm px-3 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
                      >
                        <option value="30">{t("Last 30 days")}</option>
                        <option value="90">{t("Last 90 days")}</option>
                        <option value="180">{t("Last 180 days")}</option>
                        <option value="365">{t("Last 1 year")}</option>
                      </select>
                    </SettingRow>
                    <p className="text-xs text-text-tertiary">
                      {t("Only this time range is fetched on the first sync; later syncs only fetch new mail. Changes apply on the next full resync.")}
                    </p>
                  </Section>

                  <SyncOfflineSection />
                </>
              )}

              {activeTab === "shortcuts" && (
                <ShortcutsTab />
              )}

              {activeTab === "ai" && (
                <>
                  <Section title={t("Provider")}>
                    <p className="text-xs text-text-tertiary mb-3">
                      {t("Choose which AI provider to use for summarization, compose assistance, and smart categorization.")}
                    </p>
                    <SettingRow label={t("AI Provider")}>
                      <select
                        value={aiProvider}
                        onChange={async (e) => {
                          const val = e.target.value as "claude" | "openai" | "gemini" | "ollama" | "copilot" | "custom";
                          setAiProvider(val);
                          setAiTestResult(null);
                          await setSetting("ai_provider", val);
                          const { clearProviderClients } = await import("@/services/ai/providerManager");
                          clearProviderClients();
                        }}
                        className="w-48 bg-bg-tertiary text-text-primary text-sm px-3 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
                      >
                        <option value="claude">{t("Claude (Anthropic)")}</option>
                        <option value="openai">{t("OpenAI")}</option>
                        <option value="gemini">{t("Gemini (Google)")}</option>
                        <option value="ollama">{t("Local AI (Ollama / LMStudio)")}</option>
                        <option value="copilot">{t("GitHub Copilot")}</option>
                        <option value="custom">{t("Custom (OpenAI-compatible)")}</option>
                      </select>
                    </SettingRow>
                    <p className="text-xs text-text-tertiary">
                      {aiProvider === "claude" && t("Uses {model}.", { model: PROVIDER_MODELS.claude.find((m) => m.id === claudeModel)?.label ?? claudeModel })}
                      {aiProvider === "openai" && t("Uses {model}.", { model: PROVIDER_MODELS.openai.find((m) => m.id === openaiModel)?.label ?? openaiModel })}
                      {aiProvider === "gemini" && t("Uses {model}.", { model: PROVIDER_MODELS.gemini.find((m) => m.id === geminiModel)?.label ?? geminiModel })}
                      {aiProvider === "ollama" && t("Connect to a local Ollama or LMStudio server. No API key required.")}
                      {aiProvider === "copilot" && t("Uses {model}. Requires a GitHub PAT with models:read permission.", { model: PROVIDER_MODELS.copilot.find((m) => m.id === copilotModel)?.label ?? copilotModel })}
                      {aiProvider === "custom" && t("Any OpenAI-compatible API or gateway: DeepSeek, Zhipu (GLM), Kimi, Qwen, magpie and more. Enter a base URL, API key and model name.")}
                    </p>
                  </Section>

                  {aiProvider === "ollama" ? (
                    <Section title={t("Local Server")}>
                      <div className="space-y-3">
                        <TextField
                          label={t("Server URL")}
                          size="md"
                          value={ollamaServerUrl}
                          onChange={(e) => setOllamaServerUrl(e.target.value)}
                          placeholder="http://localhost:11434"
                        />
                        <TextField
                          label={t("Model Name")}
                          size="md"
                          value={ollamaModel}
                          onChange={(e) => setOllamaModel(e.target.value)}
                          placeholder="llama3.2"
                        />
                        <div className="flex items-center gap-2">
                          <Button
                            variant="primary"
                            size="md"
                            onClick={async () => {
                              await setSetting("ollama_server_url", ollamaServerUrl.trim());
                              await setSetting("ollama_model", ollamaModel.trim());
                              const { clearProviderClients } = await import("@/services/ai/providerManager");
                              clearProviderClients();
                              setAiKeySaved(true);
                              setTimeout(() => setAiKeySaved(false), 2000);
                            }}
                            disabled={!ollamaServerUrl.trim() || !ollamaModel.trim()}
                          >
                            {aiKeySaved ? t("Saved!") : t("Save")}
                          </Button>
                          <Button
                            variant="secondary"
                            size="md"
                            onClick={async () => {
                              setAiTesting(true);
                              setAiTestResult(null);
                              try {
                                const { testConnection } = await import("@/services/ai/aiService");
                                const ok = await testConnection();
                                setAiTestResult(ok ? "success" : "fail");
                              } catch {
                                setAiTestResult("fail");
                              } finally {
                                setAiTesting(false);
                              }
                            }}
                            disabled={!ollamaServerUrl.trim() || !ollamaModel.trim() || aiTesting}
                            className="bg-bg-tertiary text-text-primary border border-border-primary"
                          >
                            {aiTesting ? t("Testing...") : t("Test Connection")}
                          </Button>
                          {aiTestResult === "success" && (
                            <span className="text-xs text-success">{t("Connected!")}</span>
                          )}
                          {aiTestResult === "fail" && (
                            <span className="text-xs text-danger">{t("Connection failed")}</span>
                          )}
                        </div>
                      </div>
                    </Section>
                  ) : aiProvider === "custom" ? (
                    <Section title={t("Custom OpenAI-Compatible API")}>
                      <div className="space-y-3">
                        <TextField
                          label={t("Base URL")}
                          size="md"
                          value={customBaseUrl}
                          onChange={(e) => setCustomBaseUrl(e.target.value)}
                          onBlur={() => void persistCustomConfig()}
                          placeholder="https://api.deepseek.com/v1"
                        />
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs text-text-tertiary">{t("Common presets:")}</span>
                          {([
                            { label: "智谱 GLM", url: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4.6" },
                            { label: "DeepSeek", url: "https://api.deepseek.com/v1", model: "deepseek-chat" },
                            { label: "Kimi", url: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k" },
                            { label: "Qwen", url: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus" },
                            {
                              label: "magpie",
                              url: "http://127.0.0.1:3425/v1",
                              model: "",
                              apiKey: "magpie",
                              fetchModels: true,
                            },
                          ] as { label: string; url: string; model: string; apiKey?: string; fetchModels?: boolean }[]).map(
                            (p) => (
                              <button
                                key={p.label}
                                type="button"
                                title={p.fetchModels ? t("Local model gateway — fills the URL, key and model list automatically") : undefined}
                                onClick={() => {
                                  setCustomBaseUrl(p.url);
                                  setCustomModel(p.model);
                                  // Don't clobber a real token the user already typed
                                  // with the preset's placeholder key.
                                  if (p.apiKey !== undefined && !customApiKey.trim()) setCustomApiKey(p.apiKey);
                                  setCustomModels([]);
                                  setModelListError(false);
                                  if (p.fetchModels) void fetchModelList(p.url, customApiKey.trim() || (p.apiKey ?? ""));
                                }}
                                className="px-2 py-1 text-xs rounded-md border border-border-primary bg-bg-tertiary text-text-secondary hover:text-text-primary hover:border-accent transition-colors"
                              >
                                {p.label}
                              </button>
                            ),
                          )}
                        </div>
                        <TextField
                          label={t("API Key (optional for local servers)")}
                          size="md"
                          type="password"
                          value={customApiKey}
                          onChange={(e) => setCustomApiKey(e.target.value)}
                          onBlur={() => void persistCustomConfig()}
                          placeholder="sk-..."
                        />
                        <TextField
                          label={t("Model Name")}
                          size="md"
                          value={customModel}
                          onChange={(e) => setCustomModel(e.target.value)}
                          onBlur={() => void persistCustomConfig()}
                          placeholder="glm-4.6"
                        />
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => void fetchModelList(customBaseUrl.trim(), customApiKey.trim())}
                            disabled={!customBaseUrl.trim() || fetchingModels}
                            className="px-2 py-1 text-xs rounded-md border border-border-primary bg-bg-tertiary text-text-secondary hover:text-text-primary hover:border-accent transition-colors disabled:opacity-50"
                          >
                            {fetchingModels ? t("Fetching models...") : t("Fetch model list")}
                          </button>
                          <span className="text-xs text-text-tertiary">
                            {t("Fetches /v1/models — works with magpie and other OpenAI-compatible gateways")}
                          </span>
                        </div>
                        {modelListError && (
                          <span className="text-xs text-danger">
                            {t("Could not fetch the model list. Check the base URL and that the gateway is running.")}
                          </span>
                        )}
                        {customModels.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                            {customModels.map((m) => (
                              <button
                                key={m}
                                type="button"
                                onClick={() => {
                                  setCustomModel(m);
                                  void persistCustomConfig({ model: m });
                                }}
                                className={
                                  m === customModel
                                    ? "px-2 py-1 text-xs rounded-md border border-accent bg-accent/10 text-accent"
                                    : "px-2 py-1 text-xs rounded-md border border-border-primary bg-bg-tertiary text-text-secondary hover:text-text-primary hover:border-accent transition-colors"
                                }
                              >
                                {m}
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="flex items-center gap-2">
                          <Button
                            variant="primary"
                            size="md"
                            onClick={async () => {
                              await persistCustomConfig();
                            }}
                            disabled={!customBaseUrl.trim() || !customModel.trim()}
                          >
                            {aiKeySaved ? t("Saved!") : t("Save")}
                          </Button>
                          <Button
                            variant="secondary"
                            size="md"
                            onClick={() => void testCustomConnection()}
                            disabled={!customBaseUrl.trim() || !customModel.trim() || aiTesting}
                            className="bg-bg-tertiary text-text-primary border border-border-primary"
                          >
                            {aiTesting ? t("Testing...") : t("Test Connection")}
                          </Button>
                          {aiTestResult === "success" && (
                            <span className="text-xs text-success">{t("Connected!")}</span>
                          )}
                          {aiTestResult === "fail" && (
                            <span className="text-xs text-danger">{t("Connection failed")}</span>
                          )}
                        </div>
                      </div>
                    </Section>
                  ) : (
                    <Section title={t("API Key")}>
                      <div className="space-y-3">
                        <TextField
                          label={
                            aiProvider === "claude" ? t("Anthropic API Key")
                            : aiProvider === "openai" ? t("OpenAI API Key")
                            : aiProvider === "copilot" ? t("GitHub Personal Access Token")
                            : t("Google AI API Key")
                          }
                          size="md"
                          type="password"
                          value={
                            aiProvider === "claude" ? claudeApiKey
                            : aiProvider === "openai" ? openaiApiKey
                            : aiProvider === "copilot" ? copilotApiKey
                            : geminiApiKey
                          }
                          onChange={(e) => {
                            if (aiProvider === "claude") setClaudeApiKey(e.target.value);
                            else if (aiProvider === "openai") setOpenaiApiKey(e.target.value);
                            else if (aiProvider === "copilot") setCopilotApiKey(e.target.value);
                            else setGeminiApiKey(e.target.value);
                          }}
                          placeholder={
                            aiProvider === "claude" ? "sk-ant-..."
                            : aiProvider === "openai" ? "sk-..."
                            : aiProvider === "copilot" ? "ghp_..."
                            : "AI..."
                          }
                        />
                        <SettingRow label={t("Model")}>
                          <select
                            value={
                              aiProvider === "claude" ? claudeModel
                              : aiProvider === "openai" ? openaiModel
                              : aiProvider === "copilot" ? copilotModel
                              : geminiModel
                            }
                            onChange={async (e) => {
                              const val = e.target.value;
                              const modelSettingMap = {
                                claude: "claude_model",
                                openai: "openai_model",
                                gemini: "gemini_model",
                                copilot: "copilot_model",
                              } as const;
                              if (aiProvider === "claude") setClaudeModel(val);
                              else if (aiProvider === "openai") setOpenaiModel(val);
                              else if (aiProvider === "copilot") setCopilotModel(val);
                              else setGeminiModel(val);
                              await setSetting(modelSettingMap[aiProvider], val);
                              const { clearProviderClients } = await import("@/services/ai/providerManager");
                              clearProviderClients();
                            }}
                            className="w-48 bg-bg-tertiary text-text-primary text-sm px-3 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
                          >
                            {PROVIDER_MODELS[aiProvider].map((m) => (
                              <option key={m.id} value={m.id}>{m.label}</option>
                            ))}
                          </select>
                        </SettingRow>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="primary"
                            size="md"
                            onClick={async () => {
                              const keySettingMap = {
                                claude: "claude_api_key",
                                openai: "openai_api_key",
                                gemini: "gemini_api_key",
                                copilot: "copilot_api_key",
                              } as const;
                              const keyValue =
                                aiProvider === "claude" ? claudeApiKey.trim()
                                : aiProvider === "openai" ? openaiApiKey.trim()
                                : aiProvider === "copilot" ? copilotApiKey.trim()
                                : geminiApiKey.trim();
                              if (keyValue) {
                                await setSecureSetting(keySettingMap[aiProvider], keyValue);
                                const { clearProviderClients } = await import("@/services/ai/providerManager");
                                clearProviderClients();
                              }
                              setAiKeySaved(true);
                              setTimeout(() => setAiKeySaved(false), 2000);
                            }}
                            disabled={
                              !(aiProvider === "claude" ? claudeApiKey.trim()
                              : aiProvider === "openai" ? openaiApiKey.trim()
                              : aiProvider === "copilot" ? copilotApiKey.trim()
                              : geminiApiKey.trim())
                            }
                          >
                            {aiKeySaved ? t("Saved!") : t("Save Key")}
                          </Button>
                          <Button
                            variant="secondary"
                            size="md"
                            onClick={async () => {
                              setAiTesting(true);
                              setAiTestResult(null);
                              try {
                                const { testConnection } = await import("@/services/ai/aiService");
                                const ok = await testConnection();
                                setAiTestResult(ok ? "success" : "fail");
                              } catch {
                                setAiTestResult("fail");
                              } finally {
                                setAiTesting(false);
                              }
                            }}
                            disabled={
                              !(aiProvider === "claude" ? claudeApiKey.trim()
                              : aiProvider === "openai" ? openaiApiKey.trim()
                              : aiProvider === "copilot" ? copilotApiKey.trim()
                              : geminiApiKey.trim()) || aiTesting
                            }
                            className="bg-bg-tertiary text-text-primary border border-border-primary"
                          >
                            {aiTesting ? t("Testing...") : t("Test Connection")}
                          </Button>
                          {aiTestResult === "success" && (
                            <span className="text-xs text-success">{t("Connected!")}</span>
                          )}
                          {aiTestResult === "fail" && (
                            <span className="text-xs text-danger">{t("Connection failed")}</span>
                          )}
                        </div>
                      </div>
                    </Section>
                  )}

                  <Section title={t("Local Decision Model (Jet)")}>
                    <p className="text-xs text-text-tertiary mb-3">
                      {t("Use a small local model to categorize, prioritize and label incoming mail. It is much faster and cheaper than a cloud model; low-confidence results fall back to the AI provider above.")}
                    </p>
                    <ToggleRow
                      label={t("Use local decision model")}
                      description={t("Classify emails on this machine through the local Jet server")}
                      checked={jetEnabled}
                      onToggle={async () => {
                        const next = !jetEnabled;
                        setJetEnabled(next);
                        setJetTestResult(null);
                        await setSetting("ai_decision_provider", next ? "jet" : "none");
                        const { clearProviderClients } = await import("@/services/ai/providerManager");
                        clearProviderClients();
                      }}
                    />
                    {jetEnabled && (
                      <div className="space-y-3 mt-3">
                        <TextField
                          label={t("Server URL")}
                          size="md"
                          value={jetBaseUrl}
                          onChange={(e) => setJetBaseUrl(e.target.value)}
                          placeholder="http://127.0.0.1:10000"
                        />
                        <TextField
                          label={t("API Key (optional for local servers)")}
                          size="md"
                          type="password"
                          value={jetApiKey}
                          onChange={(e) => setJetApiKey(e.target.value)}
                          placeholder="(not required)"
                        />
                        <TextField
                          label={t("Model Name")}
                          size="md"
                          value={jetModel}
                          onChange={(e) => setJetModel(e.target.value)}
                          placeholder="jet-0.6b"
                        />
                        <div className="grid grid-cols-3 gap-2">
                          <TextField
                            label={t("Category confidence")}
                            size="md"
                            type="number"
                            value={jetCategoryConfidence}
                            onChange={(e) => setJetCategoryConfidence(e.target.value)}
                            placeholder="0.50"
                          />
                          <TextField
                            label={t("Priority confidence")}
                            size="md"
                            type="number"
                            value={jetPriorityConfidence}
                            onChange={(e) => setJetPriorityConfidence(e.target.value)}
                            placeholder="0.45"
                          />
                          <TextField
                            label={t("Label threshold")}
                            size="md"
                            type="number"
                            value={jetSmartLabelThreshold}
                            onChange={(e) => setJetSmartLabelThreshold(e.target.value)}
                            placeholder="0.50"
                          />
                        </div>
                        <p className="text-xs text-text-tertiary">
                          {t("Results below these confidence scores fall back to the AI provider. Lower values trust the local model more; higher values fall back more often.")}
                        </p>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="primary"
                            size="md"
                            onClick={async () => {
                              await setSetting("jet_base_url", jetBaseUrl.trim());
                              await setSetting("jet_model", jetModel.trim());
                              const clampThreshold = (value: string, fallback: number): number => {
                                const parsed = Number.parseFloat(value);
                                return Number.isFinite(parsed)
                                  ? Math.min(1, Math.max(0, parsed))
                                  : fallback;
                              };
                              await setSetting(
                                "jet_category_confidence",
                                String(clampThreshold(jetCategoryConfidence, 0.5)),
                              );
                              await setSetting(
                                "jet_priority_confidence",
                                String(clampThreshold(jetPriorityConfidence, 0.45)),
                              );
                              await setSetting(
                                "jet_smart_label_threshold",
                                String(clampThreshold(jetSmartLabelThreshold, 0.5)),
                              );
                              const trimmedKey = jetApiKey.trim();
                              if (trimmedKey) {
                                await setSecureSetting("jet_api_key", trimmedKey);
                              }
                              const { clearProviderClients } = await import("@/services/ai/providerManager");
                              clearProviderClients();
                              setJetKeySaved(true);
                              setTimeout(() => setJetKeySaved(false), 2000);
                            }}
                            disabled={!jetBaseUrl.trim() || !jetModel.trim()}
                          >
                            {jetKeySaved ? t("Saved!") : t("Save")}
                          </Button>
                          <Button
                            variant="secondary"
                            size="md"
                            onClick={async () => {
                              setJetTesting(true);
                              setJetTestResult(null);
                              try {
                                const { createJetProvider } = await import("@/services/ai/providers/jetProvider");
                                const ok = await createJetProvider(
                                  jetBaseUrl.trim(),
                                  jetApiKey.trim(),
                                  jetModel.trim(),
                                ).testConnection();
                                setJetTestResult(ok ? "success" : "fail");
                              } catch {
                                setJetTestResult("fail");
                              } finally {
                                setJetTesting(false);
                              }
                            }}
                            disabled={!jetBaseUrl.trim() || jetTesting}
                            className="bg-bg-tertiary text-text-primary border border-border-primary"
                          >
                            {jetTesting ? t("Testing...") : t("Test Connection")}
                          </Button>
                          {jetTestResult === "success" && (
                            <span className="text-xs text-success">{t("Connected!")}</span>
                          )}
                          {jetTestResult === "fail" && (
                            <span className="text-xs text-danger">{t("Connection failed")}</span>
                          )}
                        </div>
                        <p className="text-xs text-text-tertiary">
                          {t("The server must be running locally (python -m app.main in the jev-style-mlx directory).")}
                        </p>
                      </div>
                    )}
                  </Section>

                  <Section title={t("Features")}>
                    <ToggleRow
                      label={t("Enable AI features")}
                      description={t("Master toggle for all AI functionality")}
                      checked={aiEnabled}
                      onToggle={async () => {
                        const newVal = !aiEnabled;
                        setAiEnabled(newVal);
                        await setSetting("ai_enabled", newVal ? "true" : "false");
                      }}
                    />
                    <ToggleRow
                      label={t("Auto-categorize inbox")}
                      description={t("Use AI to refine rule-based categorization")}
                      checked={aiAutoCategorize}
                      onToggle={async () => {
                        const newVal = !aiAutoCategorize;
                        setAiAutoCategorize(newVal);
                        await setSetting("ai_auto_categorize", newVal ? "true" : "false");
                      }}
                    />
                    <ToggleRow
                      label={t("Auto-prioritize inbox")}
                      description={t("Flag urgent and action-needed emails so you can triage at a glance")}
                      checked={aiAutoPrioritize}
                      onToggle={async () => {
                        const newVal = !aiAutoPrioritize;
                        setAiAutoPrioritize(newVal);
                        await setSetting("ai_auto_prioritize", newVal ? "true" : "false");
                      }}
                    />
                    <ToggleRow
                      label={t("Auto-summarize threads")}
                      description={t("Show AI summaries on multi-message threads")}
                      checked={aiAutoSummarize}
                      onToggle={async () => {
                        const newVal = !aiAutoSummarize;
                        setAiAutoSummarize(newVal);
                        await setSetting("ai_auto_summarize", newVal ? "true" : "false");
                      }}
                    />
                  </Section>

                  <AiPrivacySettings />

                  <Section title={t("Auto-Draft Replies")}>
                    <ToggleRow
                      label={t("Auto-draft replies")}
                      description={t("Pre-populate the reply editor with an AI-generated draft")}
                      checked={aiAutoDraftEnabled}
                      onToggle={async () => {
                        const newVal = !aiAutoDraftEnabled;
                        setAiAutoDraftEnabled(newVal);
                        await setSetting("ai_auto_draft_enabled", newVal ? "true" : "false");
                      }}
                    />
                    <ToggleRow
                      label={t("Learn writing style")}
                      description={t("Analyze your sent emails to match your tone and voice")}
                      checked={aiWritingStyleEnabled}
                      onToggle={async () => {
                        const newVal = !aiWritingStyleEnabled;
                        setAiWritingStyleEnabled(newVal);
                        await setSetting("ai_writing_style_enabled", newVal ? "true" : "false");
                      }}
                    />
                    {aiWritingStyleEnabled && (
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-sm text-text-secondary">{t("Writing style profile")}</span>
                          <p className="text-xs text-text-tertiary mt-0.5">
                            {t("Reanalyze your writing style from recent sent emails")}
                          </p>
                        </div>
                        <Button
                          variant="secondary"
                          size="md"
                          onClick={async () => {
                            setStyleAnalyzing(true);
                            setStyleAnalyzeDone(false);
                            try {
                              const activeId = accounts.find((a) => a.isActive)?.id;
                              if (activeId) {
                                const { refreshWritingStyle } = await import("@/services/ai/writingStyleService");
                                await refreshWritingStyle(activeId);
                                setStyleAnalyzeDone(true);
                                setTimeout(() => setStyleAnalyzeDone(false), 3000);
                              }
                            } catch (err) {
                              console.error("Style analysis failed:", err);
                            } finally {
                              setStyleAnalyzing(false);
                            }
                          }}
                          disabled={styleAnalyzing}
                          className="bg-bg-tertiary text-text-primary border border-border-primary"
                        >
                          {styleAnalyzing ? t("Analyzing...") : styleAnalyzeDone ? t("Done!") : t("Reanalyze")}
                        </Button>
                      </div>
                    )}
                  </Section>

                  <Section title={t("Categories")}>
                    <p className="text-xs text-text-tertiary mb-1">
                      {t("Incoming emails are automatically sorted using rule-based heuristics (labels, sender domain, headers). When AI is enabled, it refines results for better accuracy.")}
                    </p>
                    <p className="text-xs text-text-tertiary mb-3">
                      {t("Enable auto-archive to skip the inbox for specific categories.")}
                    </p>
                    {(["Updates", "Promotions", "Social", "Newsletters"] as const).map((cat) => (
                      <ToggleRow
                        key={cat}
                        label={t("Auto-archive {category}", { category: t(cat) })}
                        description={t("Skip inbox for {category} emails", { category: t(cat) })}
                        checked={autoArchiveCategories.has(cat)}
                        onToggle={async () => {
                          const next = new Set(autoArchiveCategories);
                          if (next.has(cat)) next.delete(cat);
                          else next.add(cat);
                          setAutoArchiveCategories(next);
                          await setSetting("auto_archive_categories", [...next].join(","));
                        }}
                      />
                    ))}
                  </Section>

                  <Section title={t("Bundling & Delivery Schedules")}>
                    <p className="text-xs text-text-tertiary mb-3">
                      {t("Collapse categories into a single row in the inbox. Optionally set a delivery schedule to batch emails.")}
                    </p>
                    <BundleSettings />
                  </Section>
                </>
              )}

              {activeTab === "about" && (
                <>
                  <DeveloperTab />
                  <AboutTab />
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function SendAsAliasesSection() {
  const accounts = useAccountStore((s) => s.accounts);
  const [aliases, setAliases] = useState<SendAsAlias[]>([]);
  const t = useT();

  useEffect(() => {
    const activeAccount = accounts.find((a) => a.isActive);
    if (!activeAccount) return;
    let cancelled = false;
    getAliasesForAccount(activeAccount.id).then((dbAliases) => {
      if (cancelled) return;
      setAliases(dbAliases.map(mapDbAlias));
    });
    return () => { cancelled = true; };
  }, [accounts]);

  const activeAccount = accounts.find((a) => a.isActive);

  const handleSetDefault = async (alias: SendAsAlias) => {
    if (!activeAccount) return;
    await setDefaultAlias(activeAccount.id, alias.id);
    setAliases((prev) =>
      prev.map((a) => ({
        ...a,
        isDefault: a.id === alias.id,
      })),
    );
  };

  return (
    <Section title={t("Send-As Aliases")}>
      <p className="text-xs text-text-tertiary mb-3">
        {t("These aliases are synced from your Gmail settings. You can select which alias to use as the default sender.")}
      </p>
      {aliases.length === 0 ? (
        <p className="text-sm text-text-tertiary">
          {t("No aliases found. Aliases are fetched from Gmail on startup.")}
        </p>
      ) : (
        <div className="space-y-2">
          {aliases.map((alias) => (
            <div
              key={alias.id}
              className="flex items-center justify-between py-2.5 px-4 bg-bg-secondary rounded-lg"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Mail size={15} className="text-text-tertiary shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-text-primary truncate">
                    {alias.displayName ? `${alias.displayName} <${alias.email}>` : alias.email}
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    {alias.isPrimary && (
                      <span className="text-[0.625rem] bg-accent/15 text-accent px-1.5 py-0.5 rounded-full">
                        {t("Primary")}
                      </span>
                    )}
                    {alias.isDefault && (
                      <span className="text-[0.625rem] bg-success/15 text-success px-1.5 py-0.5 rounded-full">
                        {t("Default")}
                      </span>
                    )}
                    {alias.verificationStatus !== "accepted" && (
                      <span className="text-[0.625rem] bg-warning/15 text-warning px-1.5 py-0.5 rounded-full">
                        {alias.verificationStatus}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              {!alias.isDefault && (
                <button
                  onClick={() => handleSetDefault(alias)}
                  className="text-xs text-accent hover:text-accent-hover transition-colors shrink-0 ml-3"
                >
                  {t("Set as default")}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

function SyncOfflineSection() {
  const [pendingCount, setPendingCount] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const t = useT();

  const loadCounts = useCallback(async () => {
    const { getPendingOpsCount, getFailedOpsCount } = await import("@/services/db/pendingOperations");
    setPendingCount(await getPendingOpsCount());
    setFailedCount(await getFailedOpsCount());
  }, []);

  useEffect(() => {
    loadCounts();
  }, [loadCounts]);

  const handleRetryFailed = async () => {
    setLoading(true);
    try {
      const { retryFailedOperations } = await import("@/services/db/pendingOperations");
      await retryFailedOperations();
      await loadCounts();
    } finally {
      setLoading(false);
    }
  };

  const handleClearFailed = async () => {
    setLoading(true);
    try {
      const { clearFailedOperations } = await import("@/services/db/pendingOperations");
      await clearFailedOperations();
      await loadCounts();
    } finally {
      setLoading(false);
    }
  };

  return (
    <Section title={t("Sync & Offline")}>
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <span className="text-sm text-text-secondary">{t("Pending operations")}</span>
            <p className="text-xs text-text-tertiary mt-0.5">
              {t("Changes waiting to sync to the server")}
            </p>
          </div>
          <span className="text-sm font-mono text-text-primary">{pendingCount}</span>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <span className="text-sm text-text-secondary">{t("Failed operations")}</span>
            <p className="text-xs text-text-tertiary mt-0.5">
              {t("Changes that could not be synced after multiple retries")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-mono text-text-primary">{failedCount}</span>
            {failedCount > 0 && (
              <>
                <button
                  onClick={handleRetryFailed}
                  disabled={loading}
                  className="text-xs text-accent hover:text-accent-hover transition-colors disabled:opacity-50"
                >
                  {t("Retry")}
                </button>
                <button
                  onClick={handleClearFailed}
                  disabled={loading}
                  className="text-xs text-danger hover:opacity-80 transition-colors disabled:opacity-50"
                >
                  {t("Clear")}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </Section>
  );
}

function DeveloperTab() {
  const [appVersion, setAppVersion] = useState("");
  const [tauriVersion, setTauriVersion] = useState("");
  const [webviewVersion, setWebviewVersion] = useState("");
  const [platformLabel, setPlatformLabel] = useState("...");
  const [checkingForUpdate, setCheckingForUpdate] = useState(false);
  const [updateVersion, setUpdateVersion] = useState<string | null>(null);
  const [updateCheckDone, setUpdateCheckDone] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const t = useT();

  useEffect(() => {
    async function load() {
      const { getVersion, getTauriVersion } = await import("@tauri-apps/api/app");
      setAppVersion(await getVersion());
      setTauriVersion(await getTauriVersion());

      // Extract WebView version from user agent
      const ua = navigator.userAgent;
      const edgMatch = /Edg\/(\S+)/.exec(ua);
      const chromeMatch = /Chrome\/(\S+)/.exec(ua);
      const webkitMatch = /AppleWebKit\/(\S+)/.exec(ua);
      setWebviewVersion(edgMatch?.[1] ?? chromeMatch?.[1] ?? webkitMatch?.[1] ?? t("Unknown"));

      // Detect platform via Tauri OS plugin (reliable native arch detection)
      const { platform, arch } = await import("@tauri-apps/plugin-os");
      const p = platform();
      const a = arch();
      const archLabel = a === "aarch64" || a === "arm" ? "ARM" : a === "x86_64" ? "x64" : a;
      if (p === "macos") {
        setPlatformLabel(a === "aarch64" ? "macOS (Apple Silicon)" : `macOS (${archLabel})`);
      } else if (p === "windows") {
        setPlatformLabel(`Windows (${archLabel})`);
      } else if (p === "linux") {
        setPlatformLabel(`Linux (${archLabel})`);
      } else {
        setPlatformLabel(`${p} (${archLabel})`);
      }

      // Check if there's already a known update
      const { getAvailableUpdate } = await import("@/services/updateManager");
      const existing = getAvailableUpdate();
      if (existing) setUpdateVersion(existing.version);
    }
    load();
  }, []);

  const handleCheckForUpdate = async () => {
    setCheckingForUpdate(true);
    setUpdateCheckDone(false);
    setUpdateVersion(null);
    try {
      const { checkForUpdateNow } = await import("@/services/updateManager");
      const result = await checkForUpdateNow();
      if (result) {
        setUpdateVersion(result.version);
      } else {
        setUpdateCheckDone(true);
      }
    } catch (err) {
      console.error("Update check failed:", err);
      setUpdateCheckDone(true);
    } finally {
      setCheckingForUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    setInstallingUpdate(true);
    try {
      const { installUpdate } = await import("@/services/updateManager");
      await installUpdate();
    } catch (err) {
      console.error("Update install failed:", err);
      setInstallingUpdate(false);
    }
  };

  return (
    <>
      <Section title={t("App Info")}>
        <InfoRow label={t("App version")} value={appVersion || "..."} />
        <InfoRow label={t("Tauri version")} value={tauriVersion || "..."} />
        <InfoRow label={t("WebView version")} value={webviewVersion || "..."} />
        <InfoRow label={t("Platform")} value={platformLabel} />
      </Section>

      <Section title={t("Updates")}>
        <div className="flex items-center justify-between">
          <div>
            <span className="text-sm text-text-secondary">{t("Software updates")}</span>
            {updateVersion && (
              <p className="text-xs text-accent mt-0.5">
                {t("v{version} available", { version: updateVersion })}
              </p>
            )}
            {updateCheckDone && !updateVersion && (
              <p className="text-xs text-success mt-0.5">{t("Up to date")}</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {updateVersion ? (
              <Button
                variant="primary"
                size="md"
                icon={<Download size={14} />}
                onClick={handleInstallUpdate}
                disabled={installingUpdate}
              >
                {installingUpdate ? t("Updating...") : t("Update & Restart")}
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="md"
                icon={<RefreshCw size={14} className={checkingForUpdate ? "animate-spin" : ""} />}
                onClick={handleCheckForUpdate}
                disabled={checkingForUpdate}
                className="bg-bg-tertiary text-text-primary border border-border-primary"
              >
                {checkingForUpdate ? t("Checking...") : t("Check for Updates")}
              </Button>
            )}
          </div>
        </div>
      </Section>

      <Section title={t("Developer Tools")}>
        <div className="flex items-center justify-between">
          <div>
            <span className="text-sm text-text-secondary">{t("Open DevTools")}</span>
            <p className="text-xs text-text-tertiary mt-0.5">
              {t("Open the WebView developer tools inspector")}
            </p>
          </div>
          <Button
            variant="secondary"
            size="md"
            onClick={async () => {
              const { invoke } = await import("@tauri-apps/api/core");
              await invoke("open_devtools");
            }}
            className="bg-bg-tertiary text-text-primary border border-border-primary"
          >
            {t("Open DevTools")}
          </Button>
        </div>
      </Section>
    </>
  );
}

function AboutTab() {
  const [appVersion, setAppVersion] = useState("");
  const t = useT();

  useEffect(() => {
    import("@tauri-apps/api/app").then(({ getVersion }) =>
      getVersion().then(setAppVersion),
    );
  }, []);

  const openExternal = async (url: string) => {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  };

  return (
    <>
      <Section title={t("Velo Mail")}>
        <div className="flex items-center gap-3 mb-2">
          <img src={appIcon} alt="Velo" className="w-12 h-12 rounded-xl" />
          <div>
            <h3 className="text-base font-semibold text-text-primary">Velo</h3>
            <p className="text-sm text-text-tertiary">
              {appVersion ? t("Version {version}", { version: appVersion }) : t("Loading...")}
            </p>
          </div>
        </div>
        <p className="text-sm text-text-secondary leading-relaxed">
          {t("A fast, open-source desktop email client built with privacy in mind. Your emails stay on your machine — no cloud, no tracking.")}
        </p>
      </Section>

      <Section title={t("Links")}>
        <div className="space-y-1">
          <button
            onClick={() => openExternal("https://velomail.app")}
            className="flex items-center gap-3 w-full px-4 py-2.5 rounded-lg bg-bg-secondary hover:bg-bg-hover transition-colors text-left"
          >
            <Globe size={16} className="text-text-tertiary shrink-0" />
            <div className="min-w-0 flex-1">
              <span className="text-sm text-text-primary">{t("Website")}</span>
              <p className="text-xs text-text-tertiary">velomail.app</p>
            </div>
            <ExternalLink size={14} className="text-text-tertiary shrink-0" />
          </button>

          <button
            onClick={() => openExternal("https://github.com/avihaymenahem/velo")}
            className="flex items-center gap-3 w-full px-4 py-2.5 rounded-lg bg-bg-secondary hover:bg-bg-hover transition-colors text-left"
          >
            <Github size={16} className="text-text-tertiary shrink-0" />
            <div className="min-w-0 flex-1">
              <span className="text-sm text-text-primary">{t("GitHub Repository")}</span>
              <p className="text-xs text-text-tertiary">avihaymenahem/velo</p>
            </div>
            <ExternalLink size={14} className="text-text-tertiary shrink-0" />
          </button>

          <button
            onClick={() => openExternal("mailto:info@velomail.app")}
            className="flex items-center gap-3 w-full px-4 py-2.5 rounded-lg bg-bg-secondary hover:bg-bg-hover transition-colors text-left"
          >
            <Mail size={16} className="text-text-tertiary shrink-0" />
            <div className="min-w-0 flex-1">
              <span className="text-sm text-text-primary">{t("Contact")}</span>
              <p className="text-xs text-text-tertiary">info@velomail.app</p>
            </div>
            <ExternalLink size={14} className="text-text-tertiary shrink-0" />
          </button>
        </div>
      </Section>

      <Section title={t("License")}>
        <div className="px-4 py-3 bg-bg-secondary rounded-lg">
          <div className="flex items-center gap-2 mb-2">
            <Scale size={15} className="text-text-tertiary" />
            <span className="text-sm font-medium text-text-primary">Apache License 2.0</span>
          </div>
          <p className="text-xs text-text-secondary leading-relaxed mb-3">
            {t("Licensed under the Apache License, Version 2.0. You may obtain a copy of the License at")}{" "}
            <button
              onClick={() => openExternal("https://www.apache.org/licenses/LICENSE-2.0")}
              className="text-accent hover:text-accent-hover transition-colors"
            >
              apache.org/licenses/LICENSE-2.0
            </button>
          </p>
          <p className="text-xs text-text-tertiary leading-relaxed">
            {t("Copyright 2025 Velo Mail. You may use, distribute, and modify this software under the terms of the Apache 2.0 license. This software is distributed on an \"AS IS\" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND.")}
          </p>
        </div>
      </Section>
    </>
  );
}


function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-sm text-text-secondary">{label}</span>
      <span className="text-sm text-text-primary font-mono">{value}</span>
    </div>
  );
}

function ShortcutsTab() {
  const keyMap = useShortcutStore((s) => s.keyMap);
  const setKey = useShortcutStore((s) => s.setKey);
  const resetKey = useShortcutStore((s) => s.resetKey);
  const resetAll = useShortcutStore((s) => s.resetAll);
  const defaults = getDefaultKeyMap();
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [composeShortcut, setComposeShortcut] = useState(DEFAULT_SHORTCUT);
  const [recordingGlobal, setRecordingGlobal] = useState(false);
  const globalRecorderRef = useRef<HTMLButtonElement | null>(null);
  const t = useT();

  useEffect(() => {
    const current = getCurrentShortcut();
    if (current) setComposeShortcut(current);
  }, []);

  const handleGlobalRecord = useCallback((e: React.KeyboardEvent) => {
    if (!recordingGlobal) return;
    e.preventDefault();
    e.stopPropagation();

    const parts: string[] = [];
    if (e.ctrlKey || e.metaKey) parts.push("CmdOrCtrl");
    if (e.altKey) parts.push("Alt");
    if (e.shiftKey) parts.push("Shift");

    const key = e.key;
    if (key !== "Control" && key !== "Meta" && key !== "Shift" && key !== "Alt") {
      parts.push(key.length === 1 ? key.toUpperCase() : key);
      const shortcut = parts.join("+");
      setComposeShortcut(shortcut);
      setRecordingGlobal(false);
      registerComposeShortcut(shortcut).catch((err) => {
        console.error("Failed to register shortcut:", err);
      });
    }
  }, [recordingGlobal]);

  const handleKeyRecord = useCallback((e: React.KeyboardEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();

    const parts: string[] = [];
    if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
    if (e.altKey) parts.push("Alt");
    if (e.shiftKey) parts.push("Shift");

    const key = e.key;
    if (key === "Control" || key === "Meta" || key === "Shift" || key === "Alt") return;

    if (parts.length > 0) {
      parts.push(key.length === 1 ? key.toUpperCase() : key);
    } else {
      parts.push(key);
    }

    setKey(id, parts.join("+"));
    setRecordingId(null);
  }, [setKey]);

  const hasCustom = Object.entries(keyMap).some(([id, keys]) => defaults[id] !== keys);

  return (
    <>
      <Section title={t("Global Shortcut")}>
        <div className="flex items-center justify-between">
          <div>
            <span className="text-sm text-text-secondary">{t("Quick compose")}</span>
            <p className="text-xs text-text-tertiary mt-0.5">
              {t("Open compose window from any app")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <kbd className="text-xs bg-bg-tertiary px-2 py-1 rounded border border-border-primary font-mono">
              {composeShortcut}
            </kbd>
            <button
              ref={globalRecorderRef}
              onClick={() => setRecordingGlobal(true)}
              onKeyDown={handleGlobalRecord}
              onBlur={() => setRecordingGlobal(false)}
              className={`text-xs px-2.5 py-1 rounded-md transition-colors ${
                recordingGlobal
                  ? "bg-accent text-white"
                  : "bg-bg-tertiary text-text-secondary hover:text-text-primary border border-border-primary"
              }`}
            >
              {recordingGlobal ? t("Press keys...") : t("Change")}
            </button>
          </div>
        </div>
      </Section>

      <div className="flex items-center justify-between mb-4">
        <p className="text-sm text-text-tertiary">
          {t("Click a shortcut to rebind it. Press any key or key combination to set.")}
        </p>
        {hasCustom && (
          <button
            onClick={resetAll}
            className="text-xs text-accent hover:text-accent-hover transition-colors shrink-0 ml-4"
          >
            {t("Reset all")}
          </button>
        )}
      </div>
      {SHORTCUTS.map((section) => (
        <Section key={section.category} title={t(section.category)}>
          <div className="space-y-1">
            {section.items.map((item) => {
              const currentKey = keyMap[item.id] ?? item.keys;
              const isDefault = currentKey === defaults[item.id];
              const isRecording = recordingId === item.id;

              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between py-2 px-1"
                >
                  <span className="text-sm text-text-secondary">
                    {t(item.desc)}
                  </span>
                  <div className="flex items-center gap-2 ml-4 shrink-0">
                    <button
                      onClick={() => setRecordingId(isRecording ? null : item.id)}
                      onKeyDown={(e) => {
                        if (isRecording) handleKeyRecord(e, item.id);
                      }}
                      onBlur={() => { if (isRecording) setRecordingId(null); }}
                      className={`text-xs px-2.5 py-1 rounded-md font-mono transition-colors ${
                        isRecording
                          ? "bg-accent text-white"
                          : "bg-bg-tertiary text-text-tertiary hover:text-text-primary border border-border-primary"
                      }`}
                    >
                      {isRecording ? t("Press key...") : currentKey}
                    </button>
                    {!isDefault && (
                      <button
                        onClick={() => resetKey(item.id)}
                        className="text-xs text-text-tertiary hover:text-text-primary"
                        title={t("Reset to {key}", { key: defaults[item.id] ?? item.keys })}
                      >
                        ×
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Section>
      ))}
    </>
  );
}

function ImapCalDavSection() {
  const accounts = useAccountStore((s) => s.accounts);
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const [account, setAccount] = useState<import("@/services/db/accounts").DbAccount | null>(null);
  const t = useT();

  useEffect(() => {
    if (!activeAccountId) return;
    import("@/services/db/accounts").then(({ getAccount }) => {
      getAccount(activeAccountId).then(setAccount);
    });
  }, [activeAccountId]);

  const activeUiAccount = accounts.find((a) => a.id === activeAccountId);
  const isImap = activeUiAccount?.provider === "imap";

  if (!isImap || !account) return null;

  return (
    <Section title={t("Calendar (CalDAV)")}>
      <CalDavSettingsInline account={account} onSaved={() => {
        // Reload account
        import("@/services/db/accounts").then(({ getAccount }) => {
          getAccount(account.id).then(setAccount);
        });
      }} />
    </Section>
  );
}

function CalDavSettingsInline({ account, onSaved }: { account: import("@/services/db/accounts").DbAccount; onSaved: () => void }) {
  const [CalDav, setCalDav] = useState<typeof import("@/components/settings/CalDavSettings").CalDavSettings | null>(null);
  const t = useT();

  useEffect(() => {
    import("@/components/settings/CalDavSettings").then((m) => setCalDav(() => m.CalDavSettings));
  }, []);

  if (!CalDav) return <div className="text-xs text-text-tertiary">{t("Loading...")}</div>;

  return <CalDav account={account} onSaved={onSaved} />;
}

function SidebarNavEditor() {
  const sidebarNavConfig = useUIStore((s) => s.sidebarNavConfig);
  const setSidebarNavConfig = useUIStore((s) => s.setSidebarNavConfig);
  const t = useT();

  const items: SidebarNavItem[] = (() => {
    if (!sidebarNavConfig) return ALL_NAV_ITEMS.map((i) => ({ id: i.id, visible: true }));
    // Append any ALL_NAV_ITEMS entries missing from saved config (e.g. newly added sections)
    const savedIds = new Set(sidebarNavConfig.map((i) => i.id));
    const missing = ALL_NAV_ITEMS.filter((i) => !savedIds.has(i.id)).map((i) => ({ id: i.id, visible: true }));
    return [...sidebarNavConfig, ...missing];
  })();
  const navLookup = new Map(ALL_NAV_ITEMS.map((n) => [n.id, n]));

  const moveItem = (index: number, direction: -1 | 1) => {
    const next = [...items];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    const a = next[index];
    const b = next[target];
    if (!a || !b) return;
    next[index] = b;
    next[target] = a;
    setSidebarNavConfig(next);
  };

  const toggleItem = (index: number) => {
    const next = [...items];
    const current = next[index];
    // Inbox cannot be hidden
    if (!current || current.id === "inbox") return;
    next[index] = { ...current, visible: !current.visible };
    setSidebarNavConfig(next);
  };

  const resetToDefaults = () => {
    setSidebarNavConfig(ALL_NAV_ITEMS.map((i) => ({ id: i.id, visible: true })));
  };

  const isDefault =
    !sidebarNavConfig ||
    (items.length === ALL_NAV_ITEMS.length &&
      items.every((item, i) => item.id === ALL_NAV_ITEMS[i]?.id && item.visible));

  return (
    <Section title={t("Sidebar")}>
      <div className="space-y-1">
        {items.map((item, index) => {
          const nav = navLookup.get(item.id);
          if (!nav) return null;
          const Icon = nav.icon;
          const isInbox = item.id === "inbox";
          return (
            <div
              key={item.id}
              className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors ${
                item.visible ? "text-text-primary" : "text-text-tertiary"
              }`}
            >
              <button
                onClick={() => moveItem(index, -1)}
                disabled={index === 0}
                className="p-0.5 rounded text-text-tertiary hover:text-text-primary disabled:opacity-25 disabled:cursor-not-allowed transition-colors"
                title={t("Move up")}
              >
                <ChevronUp size={14} />
              </button>
              <button
                onClick={() => moveItem(index, 1)}
                disabled={index === items.length - 1}
                className="p-0.5 rounded text-text-tertiary hover:text-text-primary disabled:opacity-25 disabled:cursor-not-allowed transition-colors"
                title={t("Move down")}
              >
                <ChevronDown size={14} />
              </button>
              <Icon size={16} className="shrink-0 ml-1" />
              <span className="flex-1 truncate">{t(nav.label)}</span>
              <button
                onClick={() => toggleItem(index)}
                disabled={isInbox}
                className={`relative w-10 h-5 rounded-full transition-colors shrink-0 ${
                  isInbox
                    ? "bg-accent/40 cursor-not-allowed"
                    : item.visible
                      ? "bg-accent cursor-pointer"
                      : "bg-bg-tertiary cursor-pointer"
                }`}
                title={isInbox ? t("Inbox is always visible") : item.visible ? t("Hide") : t("Show")}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${
                    item.visible ? "translate-x-5" : ""
                  }`}
                />
              </button>
            </div>
          );
        })}
      </div>
      {!isDefault && (
        <button
          onClick={resetToDefaults}
          className="flex items-center gap-1.5 text-xs text-accent hover:text-accent-hover mt-2 transition-colors"
        >
          <RotateCcw size={12} />
          {t("Reset to defaults")}
        </button>
      )}
    </Section>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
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

function SettingRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between">
      <label className="text-sm text-text-secondary">{label}</label>
      {children}
    </div>
  );
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function BundleSettings() {
  const accounts = useAccountStore((s) => s.accounts);
  const activeAccountId = accounts.find((a) => a.isActive)?.id;
  const [rules, setRules] = useState<Record<string, { bundled: boolean; delivery: boolean; days: number[]; hour: number; minute: number }>>({});
  const t = useT();

  useEffect(() => {
    if (!activeAccountId) return;
    import("@/services/db/bundleRules").then(async ({ getBundleRules }) => {
      const dbRules = await getBundleRules(activeAccountId);
      const map: typeof rules = {};
      for (const r of dbRules) {
        let schedule = { days: [6], hour: 9, minute: 0 };
        try {
          if (r.delivery_schedule) schedule = JSON.parse(r.delivery_schedule);
        } catch { /* use defaults */ }
        map[r.category] = {
          bundled: r.is_bundled === 1,
          delivery: r.delivery_enabled === 1,
          days: schedule.days,
          hour: schedule.hour,
          minute: schedule.minute,
        };
      }
      setRules(map);
    });
  }, [activeAccountId]);

  const saveRule = async (category: string, update: Partial<typeof rules[string]>) => {
    if (!activeAccountId) return;
    const current = rules[category] ?? { bundled: false, delivery: false, days: [6], hour: 9, minute: 0 };
    const merged = { ...current, ...update };
    setRules((prev) => ({ ...prev, [category]: merged }));
    const { setBundleRule } = await import("@/services/db/bundleRules");
    await setBundleRule(
      activeAccountId,
      category,
      merged.bundled,
      merged.delivery,
      merged.delivery ? { days: merged.days, hour: merged.hour, minute: merged.minute } : null,
    );
  };

  return (
    <div className="space-y-4">
      {(["Newsletters", "Promotions", "Social", "Updates"] as const).map((cat) => {
        const rule = rules[cat];
        return (
          <div key={cat} className="py-3 px-4 bg-bg-secondary rounded-lg space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-text-primary">{t(cat)}</span>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5 text-xs text-text-secondary">
                  <input
                    type="checkbox"
                    checked={rule?.bundled ?? false}
                    onChange={() => saveRule(cat, { bundled: !(rule?.bundled ?? false) })}
                    className="accent-accent"
                  />
                  {t("Bundle")}
                </label>
                <label className="flex items-center gap-1.5 text-xs text-text-secondary">
                  <input
                    type="checkbox"
                    checked={rule?.delivery ?? false}
                    onChange={() => saveRule(cat, { delivery: !(rule?.delivery ?? false) })}
                    className="accent-accent"
                  />
                  {t("Schedule")}
                </label>
              </div>
            </div>
            {rule?.delivery && (
              <div className="space-y-2 pt-1">
                <div className="flex gap-1">
                  {DAY_NAMES.map((name, idx) => (
                    <button
                      key={name}
                      onClick={() => {
                        const days = rule.days.includes(idx)
                          ? rule.days.filter((d) => d !== idx)
                          : [...rule.days, idx].sort();
                        saveRule(cat, { days });
                      }}
                      className={`w-8 h-7 text-[0.625rem] rounded transition-colors ${
                        rule.days.includes(idx)
                          ? "bg-accent text-white"
                          : "bg-bg-tertiary text-text-tertiary border border-border-primary"
                      }`}
                    >
                      {t(name)}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-text-tertiary">{t("at")}</span>
                  <input
                    type="time"
                    value={`${String(rule.hour).padStart(2, "0")}:${String(rule.minute).padStart(2, "0")}`}
                    onChange={(e) => {
                      const [h, m] = e.target.value.split(":").map(Number);
                      saveRule(cat, { hour: h ?? 9, minute: m ?? 0 });
                    }}
                    className="bg-bg-tertiary text-text-primary text-xs px-2 py-1 rounded border border-border-primary"
                  />
                </div>
              </div>
            )}
          </div>
        );
      })}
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
