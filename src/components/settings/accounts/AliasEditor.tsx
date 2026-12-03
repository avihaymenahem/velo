import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  Loader2,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/i18n";
import {
  addManualAlias,
  getAliasesForAccount,
  removeManualAlias,
  setAliasVerified,
  setDefaultAlias,
  updateAlias,
  type DbSendAsAlias,
} from "@/services/db/sendAsAliases";
import { fetchSendAsAliases } from "@/services/gmail/sendAs";
import { getGmailClient } from "@/services/gmail/tokenManager";
import { verifySendAsAlias } from "@/services/email/aliasVerification";
import type { DbAccount } from "@/services/db/accounts";

interface AliasEditorProps {
  account: DbAccount;
  onChanged?: () => void;
}

type Busy = "sync" | "add" | `verify:${string}` | `default:${string}` | `remove:${string}`;

function statusBadge(
  alias: DbSendAsAlias,
  t: ReturnType<typeof useT>,
): { label: string; className: string } | null {
  if (alias.verification_status === "verified") {
    return { label: t("Verified"), className: "bg-success/10 text-success" };
  }
  if (alias.verification_status === "failed") {
    return { label: t("Verification failed"), className: "bg-danger/10 text-danger" };
  }
  if (alias.verification_status === "unverified") {
    return { label: t("Not verified"), className: "bg-warning/10 text-warning" };
  }
  if (alias.is_primary === 1) {
    return { label: t("Primary"), className: "bg-bg-tertiary text-text-tertiary" };
  }
  return null;
}

export function AliasEditor({ account, onChanged }: AliasEditorProps) {
  const t = useT();
  const [aliases, setAliases] = useState<DbSendAsAlias[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editReplyTo, setEditReplyTo] = useState("");

  const isGmail = account.provider === "gmail_api";

  const reload = useCallback(async () => {
    const rows = await getAliasesForAccount(account.id);
    setAliases(rows);
  }, [account.id]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getAliasesForAccount(account.id)
      .then((rows) => {
        if (!cancelled) setAliases(rows);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [account.id]);

  const flashNotice = (message: string) => {
    setNotice(message);
    setError(null);
    setTimeout(() => setNotice((current) => (current === message ? null : current)), 4000);
  };

  const handleSyncFromGmail = async () => {
    setBusy("sync");
    setError(null);
    try {
      const client = await getGmailClient(account.id);
      await fetchSendAsAliases(client, account.id);
      await reload();
      onChanged?.();
      flashNotice(t("Aliases reloaded from Gmail"));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleAdd = async () => {
    const email = newEmail.trim();
    if (!email || !email.includes("@")) {
      setError(t("Enter a valid email address"));
      return;
    }
    setBusy("add");
    setError(null);
    try {
      await addManualAlias(account.id, { email, displayName: newName.trim() || null });
      setAdding(false);
      setNewEmail("");
      setNewName("");
      await reload();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleSetDefault = async (alias: DbSendAsAlias) => {
    setBusy(`default:${alias.id}`);
    setError(null);
    try {
      await setDefaultAlias(account.id, alias.id);
      await reload();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleVerify = async (alias: DbSendAsAlias) => {
    setBusy(`verify:${alias.id}`);
    setError(null);
    try {
      await verifySendAsAlias(account.id, alias.email);
      await setAliasVerified(alias.id, "verified");
      await reload();
      flashNotice(t("Test message sent to {email}", { email: alias.email }));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await setAliasVerified(alias.id, "failed", message);
      await reload();
    } finally {
      setBusy(null);
    }
  };

  const handleRemove = async (alias: DbSendAsAlias) => {
    if (!window.confirm(t("Remove {email}? Mail sent from it will no longer be possible.", { email: alias.email }))) {
      return;
    }
    setBusy(`remove:${alias.id}`);
    setError(null);
    try {
      await removeManualAlias(alias.id);
      await reload();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const startEdit = (alias: DbSendAsAlias) => {
    setEditingId(alias.id);
    setEditName(alias.display_name ?? "");
    setEditReplyTo(alias.reply_to_address ?? "");
  };

  const saveEdit = async () => {
    if (!editingId) return;
    setBusy(`default:${editingId}`);
    setError(null);
    try {
      await updateAlias(editingId, {
        displayName: editName.trim() || null,
        replyToAddress: editReplyTo.trim() || null,
      });
      setEditingId(null);
      await reload();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs text-text-tertiary max-w-prose">
          {isGmail
            ? t("These aliases are synced from your Gmail settings. You can select which alias to use as the default sender.")
            : t("IMAP accounts have no alias API: add the addresses your server lets you send as. Velo verifies one by sending it a test message.")}
        </p>
        <div className="flex items-center gap-2 shrink-0">
          {isGmail && (
            <Button
              variant="secondary"
              size="xs"
              icon={busy === "sync" ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
              onClick={handleSyncFromGmail}
              disabled={busy !== null}
            >
              {t("Sync from Gmail")}
            </Button>
          )}
          <Button
            variant="secondary"
            size="xs"
            icon={<Plus size={13} />}
            onClick={() => setAdding((v) => !v)}
            disabled={busy !== null}
          >
            {t("Add identity")}
          </Button>
        </div>
      </div>

      {adding && (
        <div className="rounded-lg border border-border-primary bg-bg-secondary p-3 space-y-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              autoFocus
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder={t("name@yourdomain.com")}
              className="w-full px-3 py-1.5 text-sm bg-bg-tertiary border border-border-primary rounded text-text-primary outline-none focus:border-accent"
            />
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={t("Display name (optional)")}
              className="w-full px-3 py-1.5 text-sm bg-bg-tertiary border border-border-primary rounded text-text-primary outline-none focus:border-accent"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button variant="primary" size="xs" onClick={handleAdd} disabled={busy === "add"}>
              {busy === "add" ? t("Saving...") : t("Add")}
            </Button>
            <Button variant="ghost" size="xs" onClick={() => { setAdding(false); setError(null); }}>
              {t("Cancel")}
            </Button>
            <span className="text-xs text-text-tertiary">
              {t("Whether the address can send is decided by the server when you verify it.")}
            </span>
          </div>
        </div>
      )}

      {loading ? (
        <p className="text-sm text-text-tertiary">{t("Loading aliases...")}</p>
      ) : aliases.length === 0 ? (
        <p className="text-sm text-text-tertiary">
          {isGmail
            ? t("No aliases found. Aliases are fetched from Gmail on startup.")
            : t("No send-as identities yet.")}
        </p>
      ) : (
        <div className="space-y-1.5">
          {aliases.map((alias) => {
            const badge = statusBadge(alias, t);
            const isDefault = alias.is_default === 1;
            return (
              <div key={alias.id} className="rounded-lg bg-bg-secondary border border-border-primary">
                <div className="flex items-center gap-2 px-3 py-2">
                  <Mail size={14} className="text-text-tertiary shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm text-text-primary truncate">
                      {alias.display_name ? `${alias.display_name} · ` : ""}
                      {alias.email}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                      {badge && (
                        <span className={`text-[0.6rem] font-medium px-1.5 py-0.5 rounded-full ${badge.className}`}>
                          {badge.label}
                        </span>
                      )}
                      {isDefault && (
                        <span className="text-[0.6rem] font-medium px-1.5 py-0.5 rounded-full bg-accent/10 text-accent inline-flex items-center gap-0.5">
                          <Check size={9} /> {t("Default")}
                        </span>
                      )}
                      <span className="text-[0.6rem] text-text-tertiary">
                        {alias.source === "manual" ? t("Added here") : t("From Gmail")}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!isDefault && (
                      <Button
                        variant="ghost"
                        size="xs"
                        icon={<Star size={12} />}
                        onClick={() => handleSetDefault(alias)}
                        disabled={busy !== null}
                        title={t("Set as default")}
                      />
                    )}
                    <Button
                      variant="ghost"
                      size="xs"
                      icon={
                        busy === `verify:${alias.id}` ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <Send size={12} />
                        )
                      }
                      onClick={() => handleVerify(alias)}
                      disabled={busy !== null}
                      title={t("Send a test message from this address")}
                    />
                    <Button
                      variant="ghost"
                      size="xs"
                      icon={<Pencil size={12} />}
                      onClick={() => (editingId === alias.id ? setEditingId(null) : startEdit(alias))}
                      disabled={busy !== null}
                      title={t("Edit")}
                    />
                    {alias.source === "manual" && (
                      <Button
                        variant="ghost"
                        size="xs"
                        icon={
                          busy === `remove:${alias.id}` ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Trash2 size={12} />
                          )
                        }
                        onClick={() => handleRemove(alias)}
                        disabled={busy !== null}
                        title={t("Remove")}
                      />
                    )}
                  </div>
                </div>

                {editingId === alias.id && (
                  <div className="border-t border-border-primary px-3 py-2 space-y-2">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder={t("Display name")}
                        className="w-full px-2.5 py-1.5 text-xs bg-bg-tertiary border border-border-primary rounded text-text-primary outline-none focus:border-accent"
                      />
                      <input
                        type="email"
                        value={editReplyTo}
                        onChange={(e) => setEditReplyTo(e.target.value)}
                        placeholder={t("Reply-to address (optional)")}
                        className="w-full px-2.5 py-1.5 text-xs bg-bg-tertiary border border-border-primary rounded text-text-primary outline-none focus:border-accent"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <Button variant="primary" size="xs" onClick={saveEdit} disabled={busy !== null}>
                        {t("Save")}
                      </Button>
                      <Button variant="ghost" size="xs" icon={<X size={12} />} onClick={() => setEditingId(null)}>
                        {t("Cancel")}
                      </Button>
                    </div>
                  </div>
                )}

                {alias.verification_status === "failed" && alias.verification_error && (
                  <p className="px-3 pb-2 text-xs text-danger break-words">{alias.verification_error}</p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {notice && (
        <p className="text-xs text-success flex items-center gap-1">
          <Check size={12} /> {notice}
        </p>
      )}
      {error && (
        <p className="text-xs text-danger flex items-items-start gap-1 break-words">
          <AlertCircle size={12} className="mt-0.5 shrink-0" /> {error}
        </p>
      )}
    </div>
  );
}