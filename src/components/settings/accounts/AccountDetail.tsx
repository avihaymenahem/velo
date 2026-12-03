import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Check, Loader2, Mail, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { useT } from "@/i18n";
import { useAccountStore } from "@/stores/accountStore";
import {
  deleteAccount,
  updateAccountImap,
  updateAccountProfile,
  updateAccountShared,
  updateAccountSyncRange,
  type DbAccount,
} from "@/services/db/accounts";
import { removeProvider, invalidateProviderConfig } from "@/services/email/providerFactory";
import { removeClient, reauthorizeAccount } from "@/services/gmail/tokenManager";
import { resyncAccount } from "@/services/gmail/syncManager";
import { removeCalendarProvider } from "@/services/calendar/providerFactory";
import { AliasEditor } from "./AliasEditor";
import { CalendarPanel } from "./CalendarPanel";

interface AccountDetailProps {
  account: DbAccount;
  onChanged: () => void;
  onRemoved: () => void;
}

type DetailTab = "general" | "aliases" | "calendar" | "server";

const SECURITY_OPTIONS = ["ssl", "starttls", "none"] as const;

function securityLabel(value: string, t: ReturnType<typeof useT>): string {
  if (value === "ssl") return t("SSL/TLS");
  if (value === "starttls") return t("STARTTLS");
  return t("None");
}

export function AccountDetail({ account, onChanged, onRemoved }: AccountDetailProps) {
  const t = useT();
  const removeAccountFromStore = useAccountStore((s) => s.removeAccount);

  const isGmail = account.provider === "gmail_api";
  const isImap = account.provider === "imap";
  const isCalDavOnly = account.provider === "caldav";

  const [tab, setTab] = useState<DetailTab>("general");
  const [displayName, setDisplayName] = useState(account.display_name ?? "");
  const [isShared, setIsShared] = useState(account.is_shared === 1);
  const [syncRange, setSyncRange] = useState(account.sync_period_days?.toString() ?? "global");
  const [globalSyncDays, setGlobalSyncDays] = useState("90");
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [generalSaved, setGeneralSaved] = useState(false);

  const [imapHost, setImapHost] = useState(account.imap_host ?? "");
  const [imapPort, setImapPort] = useState(account.imap_port?.toString() ?? "993");
  const [imapSecurity, setImapSecurity] = useState(account.imap_security ?? "ssl");
  const [smtpHost, setSmtpHost] = useState(account.smtp_host ?? "");
  const [smtpPort, setSmtpPort] = useState(account.smtp_port?.toString() ?? "465");
  const [smtpSecurity, setSmtpSecurity] = useState(account.smtp_security ?? "ssl");
  const [imapUsername, setImapUsername] = useState(account.imap_username ?? "");
  const [password, setPassword] = useState("");
  const [acceptInvalidCerts, setAcceptInvalidCerts] = useState(account.accept_invalid_certs === 1);
  const [savingServer, setSavingServer] = useState(false);
  const [serverSaved, setServerSaved] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const [busy, setBusy] = useState<"resync" | "reauth" | "remove" | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  // Reset the form when the selection moves to another account, and read the
  // global window that a null sync_period_days points at.
  useEffect(() => {
    setDisplayName(account.display_name ?? "");
    setIsShared(account.is_shared === 1);
    setSyncRange(account.sync_period_days?.toString() ?? "global");
    setImapHost(account.imap_host ?? "");
    setImapPort(account.imap_port?.toString() ?? "993");
    setImapSecurity(account.imap_security ?? "ssl");
    setSmtpHost(account.smtp_host ?? "");
    setSmtpPort(account.smtp_port?.toString() ?? "465");
    setSmtpSecurity(account.smtp_security ?? "ssl");
    setImapUsername(account.imap_username ?? "");
    setPassword("");
    setAcceptInvalidCerts(account.accept_invalid_certs === 1);
    setGeneralSaved(false);
    setServerSaved(false);
    setServerError(null);
    setActionMessage(null);
    setTab("general");
    if (account.provider === "caldav") setTab("calendar");
  }, [account.id, account.display_name, account.is_shared, account.sync_period_days, account.imap_host, account.imap_port, account.imap_security, account.smtp_host, account.smtp_port, account.smtp_security, account.imap_username, account.accept_invalid_certs, account.provider]);

  useEffect(() => {
    import("@/services/db/settings").then(({ getSetting }) =>
      getSetting("sync_period_days").then((value) => setGlobalSyncDays(value ?? "90")),
    );
  }, []);

  const tabs = useMemo(() => {
    const list: { id: DetailTab; label: string }[] = [{ id: "general", label: t("General") }];
    if (!isCalDavOnly) list.push({ id: "aliases", label: t("Send-As Aliases") });
    list.push({ id: "calendar", label: t("Calendar") });
    if (isImap) list.push({ id: "server", label: t("Server") });
    return list;
  }, [isCalDavOnly, isImap, t]);

  const handleSaveGeneral = async () => {
    setSavingGeneral(true);
    setGeneralSaved(false);
    try {
      await updateAccountProfile(account.id, { displayName: displayName.trim() || null });
      if (isImap) await updateAccountShared(account.id, isShared);
      await updateAccountSyncRange(
        account.id,
        syncRange === "global" ? null : Number(syncRange),
      );
      setGeneralSaved(true);
      onChanged();
      setTimeout(() => setGeneralSaved(false), 3000);
    } finally {
      setSavingGeneral(false);
    }
  };

  const handleSaveServer = async () => {
    setSavingServer(true);
    setServerError(null);
    setServerSaved(false);
    try {
      await updateAccountImap(account.id, {
        imapHost: imapHost.trim(),
        imapPort: Number(imapPort) || 993,
        imapSecurity,
        smtpHost: smtpHost.trim(),
        smtpPort: Number(smtpPort) || 465,
        smtpSecurity,
        imapUsername: imapUsername.trim() || null,
        password: password || undefined,
        acceptInvalidCerts,
      });
      invalidateProviderConfig(account.id);
      setPassword("");
      setServerSaved(true);
      onChanged();
      setTimeout(() => setServerSaved(false), 3000);
    } catch (err) {
      setServerError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingServer(false);
    }
  };

  const handleResync = async () => {
    setBusy("resync");
    setActionMessage(null);
    try {
      await resyncAccount(account.id);
      setActionMessage(t("Resync started. This can take a few minutes."));
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleReauthorize = async () => {
    setBusy("reauth");
    setActionMessage(null);
    try {
      await reauthorizeAccount(account.id, account.email);
      setActionMessage(t("Account re-authorized."));
      onChanged();
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleRemove = async () => {
    const label = account.display_name || account.email;
    if (!window.confirm(t("Remove {account}? Its cached mail, aliases and calendars are deleted from this device.", { account: label }))) {
      return;
    }
    setBusy("remove");
    try {
      removeProvider(account.id);
      removeCalendarProvider(account.id);
      removeClient(account.id);
      await deleteAccount(account.id);
      removeAccountFromStore(account.id);
      onRemoved();
    } finally {
      setBusy(null);
    }
  };

  const providerLabel = isGmail ? "Gmail" : isCalDavOnly ? "CalDAV" : "IMAP";
  const providerBadgeClass = isCalDavOnly ? "bg-accent/10 text-accent" : "bg-bg-tertiary text-text-tertiary";

  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-base font-semibold text-text-primary truncate">
              {account.display_name || account.email}
            </h3>
            <span className={`text-[0.6rem] font-medium px-1.5 py-0.5 rounded-full ${providerBadgeClass}`}>
              {providerLabel}
            </span>
            {account.is_shared === 1 && (
              <span className="text-[0.6rem] font-medium px-1.5 py-0.5 rounded-full bg-accent/10 text-accent">
                {t("Shared mailbox")}
              </span>
            )}
          </div>
          <p className="text-xs text-text-tertiary truncate">{account.email}</p>
        </div>
      </div>

      <div className="flex items-center gap-1 border-b border-border-primary mb-4">
        {tabs.map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id)}
            className={`px-3 py-1.5 text-xs -mb-px border-b-2 transition-colors ${
              tab === item.id
                ? "border-accent text-accent font-medium"
                : "border-transparent text-text-tertiary hover:text-text-primary"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "general" && (
        <div className="space-y-3">
          <TextField
            label={t("Display name")}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder={t("Shown in the sidebar and on sent mail")}
          />

          <div>
            <label className="text-sm text-text-secondary block mb-1.5">
              {t("Sync emails from")}
            </label>
            <select
              value={syncRange}
              onChange={(e) => setSyncRange(e.target.value)}
              className="w-full bg-bg-tertiary text-text-primary text-sm px-3 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
            >
              <option value="global">
                {t("Use the global setting ({days} days)", { days: globalSyncDays })}
              </option>
              <option value="30">{t("Last 30 days")}</option>
              <option value="90">{t("Last 90 days")}</option>
              <option value="180">{t("Last 180 days")}</option>
              <option value="365">{t("Last 1 year")}</option>
            </select>
            <p className="text-xs text-text-tertiary mt-1">
              {t("Applies to the next full resync of this account only.")}
            </p>
          </div>

          {isImap && (
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isShared}
                onChange={(e) => setIsShared(e.target.checked)}
                className="mt-0.5 accent-[var(--color-accent)]"
              />
              <span>
                <span className="text-sm text-text-primary block">{t("Shared mailbox")}</span>
                <span className="text-xs text-text-tertiary">
                  {t("A mailbox you use with others (e.g. support@). Grouped with the other addresses of the same server and never treated as your personal signature source.")}
                </span>
              </span>
            </label>
          )}

          <div className="flex items-center gap-2 pt-1">
            <Button variant="primary" size="sm" onClick={handleSaveGeneral} disabled={savingGeneral}>
              {savingGeneral ? t("Saving...") : t("Save")}
            </Button>
            {generalSaved && (
              <span className="text-xs text-success flex items-center gap-1">
                <Check size={12} /> {t("Saved!")}
              </span>
            )}
          </div>
        </div>
      )}

      {tab === "aliases" && (
        <AliasEditor key={account.id} account={account} onChanged={onChanged} />
      )}

      {tab === "calendar" && <CalendarPanel key={account.id} account={account} onChanged={onChanged} />}

      {tab === "server" && isImap && (
        <div className="space-y-3">
          <div className="grid grid-cols-[1fr_5rem_8rem] gap-2 items-end">
            <TextField label={t("IMAP server")} value={imapHost} onChange={(e) => setImapHost(e.target.value)} placeholder="imap.example.com" />
            <TextField label={t("Port")} value={imapPort} onChange={(e) => setImapPort(e.target.value)} />
            <div>
              <label className="text-sm text-text-secondary block mb-1.5">{t("Security")}</label>
              <select
                value={imapSecurity}
                onChange={(e) => setImapSecurity(e.target.value)}
                className="w-full bg-bg-tertiary text-text-primary text-sm px-2 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
              >
                {SECURITY_OPTIONS.map((option) => (
                  <option key={option} value={option}>{securityLabel(option, t)}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-[1fr_5rem_8rem] gap-2 items-end">
            <TextField label={t("SMTP server")} value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} placeholder="smtp.example.com" />
            <TextField label={t("Port")} value={smtpPort} onChange={(e) => setSmtpPort(e.target.value)} />
            <div>
              <label className="text-sm text-text-secondary block mb-1.5">{t("Security")}</label>
              <select
                value={smtpSecurity}
                onChange={(e) => setSmtpSecurity(e.target.value)}
                className="w-full bg-bg-tertiary text-text-primary text-sm px-2 py-1.5 rounded-md border border-border-primary focus:border-accent outline-none"
              >
                {SECURITY_OPTIONS.map((option) => (
                  <option key={option} value={option}>{securityLabel(option, t)}</option>
                ))}
              </select>
            </div>
          </div>

          <TextField
            label={t("Username")}
            value={imapUsername}
            onChange={(e) => setImapUsername(e.target.value)}
            placeholder={account.email}
          />

          <TextField
            label={t("Password / App Password")}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t("Leave blank to keep the current password")}
          />

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={acceptInvalidCerts}
              onChange={(e) => setAcceptInvalidCerts(e.target.checked)}
              className="accent-[var(--color-accent)]"
            />
            <span className="text-sm text-text-secondary">{t("Accept invalid certificates")}</span>
          </label>

          {serverError && (
            <p className="text-xs text-danger flex items-start gap-1 break-words">
              <AlertCircle size={12} className="mt-0.5 shrink-0" /> {serverError}
            </p>
          )}

          <div className="flex items-center gap-2">
            <Button variant="primary" size="sm" onClick={handleSaveServer} disabled={savingServer || !imapHost || !smtpHost}>
              {savingServer ? t("Saving...") : t("Save")}
            </Button>
            {serverSaved && (
              <span className="text-xs text-success flex items-center gap-1">
                <Check size={12} /> {t("Saved!")}
              </span>
            )}
          </div>
        </div>
      )}

      {actionMessage && <p className="text-xs text-text-tertiary mt-3">{actionMessage}</p>}

      <div className="mt-5 pt-3 border-t border-border-primary flex items-center gap-3 flex-wrap">
        {(isGmail || account.auth_method === "oauth2") && (
          <Button
            variant="ghost"
            size="xs"
            icon={busy === "reauth" ? <Loader2 size={12} className="animate-spin" /> : <Mail size={12} />}
            onClick={handleReauthorize}
            disabled={busy !== null}
          >
            {t("Re-authorize")}
          </Button>
        )}
        {!isCalDavOnly && (
          <Button
            variant="ghost"
            size="xs"
            icon={busy === "resync" ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
            onClick={handleResync}
            disabled={busy !== null}
          >
            {t("Resync")}
          </Button>
        )}
        <Button
          variant="ghost"
          size="xs"
          icon={busy === "remove" ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
          onClick={handleRemove}
          disabled={busy !== null}
          className="text-danger hover:text-danger ml-auto"
        >
          {t("Remove account")}
        </Button>
      </div>
    </div>
  );
}