import { useEffect, useState } from "react";
import { Info, X } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useAccountStore } from "@/stores/accountStore";
import { getAllAccounts } from "@/services/db/accounts";
import { isNetEaseImapHost } from "@/services/imap/autoDiscovery";
import { useT } from "@/i18n";

const LS_PREFIX = "velo_imap_fetch_range_tip_";

function hasTipFlag(accountId: string): boolean {
  try {
    return localStorage.getItem(LS_PREFIX + accountId) === "1";
  } catch {
    // Treat storage failures as already shown so we never nag the user
    return true;
  }
}

function setTipFlag(accountId: string) {
  try {
    localStorage.setItem(LS_PREFIX + accountId, "1");
  } catch {
    // Ignore storage failures
  }
}

function webmailUrlFor(imapHost: string): string {
  const lower = imapHost.trim().toLowerCase();
  const personal = ["imap.163.com", "imap.126.com", "imap.yeah.net"];
  return personal.includes(lower) ? "https://mail.163.com/" : "https://qiye.163.com/";
}

interface PendingTip {
  accountId: string;
  webmailUrl: string;
}

/**
 * One-time banner telling users that NetEase mailboxes only let clients
 * fetch the last 30 days of mail by default, and how to change it.
 * Shown once per account (tracked in localStorage).
 */
export function ImapFetchRangeBanner() {
  const t = useT();
  const accounts = useAccountStore((s) => s.accounts);
  const [pending, setPending] = useState<PendingTip[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const all = await getAllAccounts();
        if (cancelled) return;
        const tips = all
          .filter(
            (a) =>
              a.provider === "imap" &&
              a.imap_host &&
              isNetEaseImapHost(a.imap_host) &&
              !hasTipFlag(a.id),
          )
          .map((a) => ({ accountId: a.id, webmailUrl: webmailUrlFor(a.imap_host!) }));
        setPending(tips);
      } catch {
        // DB unavailable — stay silent
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [accounts]);

  if (pending.length === 0) return null;

  const dismiss = () => {
    pending.forEach((tip) => setTipFlag(tip.accountId));
    setPending([]);
  };

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 mx-4 max-w-lg flex items-start gap-2 bg-bg-primary border border-border-primary rounded-lg shadow-lg px-4 py-3">
      <Info size={16} className="text-warning mt-0.5 flex-shrink-0" />
      <div className="text-xs text-text-secondary leading-relaxed">
        <p>
          {t(
            "NetEase mailboxes only let email clients fetch the last 30 days of mail by default. To sync older messages, open the webmail settings and set the fetch range to All.",
          )}
        </p>
        <button
          type="button"
          className="text-accent hover:underline mt-1"
          onClick={() => {
            openUrl(pending[0]!.webmailUrl).catch(() => {});
          }}
        >
          {t("Open webmail")}
        </button>
      </div>
      <button
        type="button"
        onClick={dismiss}
        className="text-text-tertiary hover:text-text-primary flex-shrink-0 mt-0.5"
        aria-label={t("Dismiss")}
      >
        <X size={14} />
      </button>
    </div>
  );
}
