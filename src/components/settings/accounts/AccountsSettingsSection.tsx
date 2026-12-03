import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Mail, Plus, CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/i18n";
import { useAccountStore } from "@/stores/accountStore";
import { getAllAccounts, type DbAccount } from "@/services/db/accounts";
import { AccountDetail } from "./AccountDetail";

interface AccountsSettingsSectionProps {
  /**
   * Called whenever an account row changed (alias, calendar, credentials…)
   * so the rest of the settings page can refresh its copy.
   */
  onAccountChanged?: () => void;
}

function AccountAvatar({ account }: { account: DbAccount }) {
  const label = (account.display_name || account.email).trim().charAt(0).toUpperCase();
  const isCalendar = account.provider === "caldav";
  return (
    <span
      className={`w-6 h-6 rounded-md flex items-center justify-center text-[0.6rem] font-semibold shrink-0 ${
        isCalendar
          ? "bg-warning/15 text-warning"
          : account.provider === "imap"
            ? "bg-accent/10 text-accent"
            : "bg-danger/10 text-danger"
      }`}
    >
      {label || (isCalendar ? <CalendarDays size={12} /> : <Mail size={12} />)}
    </span>
  );
}

export function AccountsSettingsSection({ onAccountChanged }: AccountsSettingsSectionProps) {
  const t = useT();
  const storeAccounts = useAccountStore((s) => s.accounts);
  const [accounts, setAccounts] = useState<DbAccount[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const rows = await getAllAccounts();
    setAccounts(rows);
    setSelectedId((current) => {
      if (current && rows.some((row) => row.id === current)) return current;
      return rows.find((row) => row.provider !== "caldav")?.id ?? rows[0]?.id ?? null;
    });
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load, storeAccounts.length]);

  // The add-account dialog lives in App.tsx; ask it to open.
  const openAddAccount = () => {
    window.dispatchEvent(new CustomEvent("velo-add-account"));
  };

  const mailAccounts = useMemo(() => accounts.filter((a) => a.provider !== "caldav"), [accounts]);
  const calendarAccounts = useMemo(() => accounts.filter((a) => a.provider === "caldav"), [accounts]);

  const selected = accounts.find((a) => a.id === selectedId) ?? null;

  const handleChanged = () => {
    load();
    onAccountChanged?.();
  };

  return (
    <div className="grid grid-cols-[13rem_minmax(0,1fr)] gap-5 items-start">
      <div className="space-y-1">
        {loading ? (
          <p className="text-xs text-text-tertiary flex items-center gap-2 px-2 py-1">
            <Loader2 size={12} className="animate-spin" /> {t("Loading accounts...")}
          </p>
        ) : accounts.length === 0 ? (
          <p className="text-xs text-text-tertiary px-2 py-1">
            {t("No mail accounts connected")}
          </p>
        ) : (
          <>
            <p className="text-[0.6rem] font-semibold uppercase tracking-wider text-text-tertiary px-2 mb-1">
              {t("Mail Accounts")}
            </p>
            {mailAccounts.map((account) => (
              <button
                key={account.id}
                onClick={() => setSelectedId(account.id)}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left transition-colors ${
                  selectedId === account.id
                    ? "bg-accent/10 text-accent"
                    : "text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                }`}
              >
                <AccountAvatar account={account} />
                <span className="min-w-0 flex-1">
                  <span className="text-xs font-medium block truncate">
                    {account.display_name || account.email}
                  </span>
                  <span className="text-[0.6rem] text-text-tertiary block truncate">
                    {account.provider === "imap" ? "IMAP" : "Gmail"}
                    {account.is_shared === 1 ? ` · ${t("Shared")}` : ""}
                  </span>
                </span>
              </button>
            ))}

            {calendarAccounts.length > 0 && (
              <>
                <p className="text-[0.6rem] font-semibold uppercase tracking-wider text-text-tertiary px-2 mt-3 mb-1">
                  {t("Calendar Accounts")}
                </p>
                {calendarAccounts.map((account) => (
                  <button
                    key={account.id}
                    onClick={() => setSelectedId(account.id)}
                    className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left transition-colors ${
                      selectedId === account.id
                        ? "bg-accent/10 text-accent"
                        : "text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                    }`}
                  >
                    <AccountAvatar account={account} />
                    <span className="min-w-0 flex-1">
                      <span className="text-xs font-medium block truncate">
                        {account.display_name || account.email}
                      </span>
                      <span className="text-[0.6rem] text-text-tertiary block">CalDAV</span>
                    </span>
                  </button>
                ))}
              </>
            )}
          </>
        )}

        <Button
          variant="secondary"
          size="xs"
          icon={<Plus size={12} />}
          onClick={openAddAccount}
          className="mt-2 w-full justify-start"
        >
          {t("Add account")}
        </Button>
      </div>

      <div className="min-w-0">
        {selected ? (
          <AccountDetail
            key={selected.id}
            account={selected}
            onChanged={handleChanged}
            onRemoved={handleChanged}
          />
        ) : (
          <p className="text-sm text-text-tertiary py-8 text-center">
            {t("Select an account on the left.")}
          </p>
        )}
      </div>
    </div>
  );
}