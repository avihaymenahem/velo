import { getAccount } from "@/services/db/accounts";
import { buildRawEmail } from "@/utils/emailBuilder";
import { getEmailProvider } from "./providerFactory";

/**
 * Prove that an account may send as `aliasEmail` by sending it a test message.
 *
 * Gmail accounts have a send-as API that answers this for us, but IMAP
 * accounts do not: their server (or relay) is the only authority, and the only
 * way to ask is to put the address in the From header of a real message. A
 * rejection surfaces here as a thrown error, which the settings UI stores as
 * the alias' verification error.
 */
export async function verifySendAsAlias(
  accountId: string,
  aliasEmail: string,
): Promise<void> {
  const account = await getAccount(accountId);
  if (!account) throw new Error("Account not found");

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const raw = buildRawEmail({
    from: aliasEmail,
    to: [aliasEmail],
    subject: `Velo send-as check ${stamp}`,
    htmlBody: [
      `<p>This message confirms that <strong>${aliasEmail}</strong> can send mail through Velo.</p>`,
      `<p>If you did not expect it, ignore it — nothing is shared or stored on our side.</p>`,
    ].join(""),
  });

  const provider = await getEmailProvider(accountId);
  await provider.sendMessage(raw);

  // Gmail copies the message it sends into Sent; IMAP does the same through
  // the server. Keep the local alias row in sync with what the server now
  // knows about this address.
  if (account.provider === "gmail_api") {
    const { fetchSendAsAliases } = await import("@/services/gmail/sendAs");
    const { getGmailClient } = await import("@/services/gmail/tokenManager");
    try {
      const client = await getGmailClient(accountId);
      await fetchSendAsAliases(client, accountId);
    } catch {
      // The test itself succeeded; a follow-up sync failure is not an error.
    }
  }
}