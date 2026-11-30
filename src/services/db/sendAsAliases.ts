import { getDb, selectFirstBy, boolToInt } from "./connection";

export interface DbSendAsAlias {
  id: string;
  account_id: string;
  email: string;
  display_name: string | null;
  reply_to_address: string | null;
  signature_id: string | null;
  is_primary: number;
  is_default: number;
  treat_as_alias: number;
  verification_status: string;
  verification_error: string | null;
  source: string;
  created_at: number;
}

export interface SendAsAlias {
  id: string;
  accountId: string;
  email: string;
  displayName: string | null;
  replyToAddress: string | null;
  signatureId: string | null;
  isPrimary: boolean;
  isDefault: boolean;
  treatAsAlias: boolean;
  verificationStatus: string;
  verificationError: string | null;
  source: string;
}

export function mapDbAlias(db: DbSendAsAlias): SendAsAlias {
  return {
    id: db.id,
    accountId: db.account_id,
    email: db.email,
    displayName: db.display_name,
    replyToAddress: db.reply_to_address,
    signatureId: db.signature_id,
    isPrimary: db.is_primary === 1,
    isDefault: db.is_default === 1,
    treatAsAlias: db.treat_as_alias === 1,
    verificationStatus: db.verification_status,
    verificationError: db.verification_error,
    source: db.source ?? "gmail",
  };
}

export async function getAliasesForAccount(
  accountId: string,
): Promise<DbSendAsAlias[]> {
  const db = await getDb();
  return db.select<DbSendAsAlias[]>(
    "SELECT * FROM send_as_aliases WHERE account_id = $1 ORDER BY is_primary DESC, email",
    [accountId],
  );
}

export async function upsertAlias(alias: {
  accountId: string;
  email: string;
  displayName?: string | null;
  replyToAddress?: string | null;
  signatureId?: string | null;
  isPrimary?: boolean;
  isDefault?: boolean;
  treatAsAlias?: boolean;
  verificationStatus?: string;
  source?: "gmail" | "manual";
}): Promise<string> {
  const db = await getDb();
  const id = crypto.randomUUID();

  await db.execute(
    `INSERT INTO send_as_aliases (id, account_id, email, display_name, reply_to_address, signature_id, is_primary, is_default, treat_as_alias, verification_status, source)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT(account_id, email) DO UPDATE SET
       display_name = excluded.display_name,
       reply_to_address = excluded.reply_to_address,
       signature_id = excluded.signature_id,
       is_primary = excluded.is_primary,
       treat_as_alias = excluded.treat_as_alias,
       verification_status = excluded.verification_status,
       -- Keep the local origin: a Gmail sync must not turn a hand-added
       -- identity into a managed one (or resurrect a deleted alias).
       source = send_as_aliases.source`,
    [
      id,
      alias.accountId,
      alias.email,
      alias.displayName ?? null,
      alias.replyToAddress ?? null,
      alias.signatureId ?? null,
      boolToInt(alias.isPrimary),
      boolToInt(alias.isDefault),
      boolToInt(alias.treatAsAlias !== false),
      alias.verificationStatus ?? "accepted",
      alias.source ?? "gmail",
    ],
  );

  return id;
}

/**
 * Add a send-as identity that is not managed by Gmail. IMAP accounts have no
 * alias API, so the identity only exists locally; whether it can actually send
 * is decided by the SMTP server when a test message goes out.
 */
export async function addManualAlias(
  accountId: string,
  alias: { email: string; displayName?: string | null },
): Promise<string> {
  return upsertAlias({
    accountId,
    email: alias.email.trim(),
    displayName: alias.displayName?.trim() || null,
    verificationStatus: "unverified",
    source: "manual",
  });
}

export async function updateAlias(
  id: string,
  fields: { displayName?: string | null; replyToAddress?: string | null },
): Promise<void> {
  const db = await getDb();
  if (fields.replyToAddress !== undefined) {
    await db.execute(
      "UPDATE send_as_aliases SET display_name = $1, reply_to_address = $2 WHERE id = $3",
      [fields.displayName ?? null, fields.replyToAddress, id],
    );
    return;
  }
  await db.execute(
    "UPDATE send_as_aliases SET display_name = $1 WHERE id = $2",
    [fields.displayName ?? null, id],
  );
}

/** Only locally-added identities can be removed by the user. */
export async function removeManualAlias(id: string): Promise<void> {
  const db = await getDb();
  await db.execute(
    "DELETE FROM send_as_aliases WHERE id = $1 AND source = 'manual'",
    [id],
  );
}

export async function setAliasVerified(
  id: string,
  status: "verified" | "failed",
  error?: string | null,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE send_as_aliases SET verification_status = $1, verification_error = $2 WHERE id = $3",
    [status, error ?? null, id],
  );
}

export async function getDefaultAlias(
  accountId: string,
): Promise<DbSendAsAlias | null> {
  // Try to get the explicitly set default
  const defaultAlias = await selectFirstBy<DbSendAsAlias>(
    "SELECT * FROM send_as_aliases WHERE account_id = $1 AND is_default = 1 LIMIT 1",
    [accountId],
  );
  if (defaultAlias) return defaultAlias;

  // Fall back to the primary alias
  return selectFirstBy<DbSendAsAlias>(
    "SELECT * FROM send_as_aliases WHERE account_id = $1 AND is_primary = 1 LIMIT 1",
    [accountId],
  );
}

export async function setDefaultAlias(
  accountId: string,
  aliasId: string,
): Promise<void> {
  const db = await getDb();
  // Clear all defaults for this account
  await db.execute(
    "UPDATE send_as_aliases SET is_default = 0 WHERE account_id = $1",
    [accountId],
  );
  // Set the specified alias as default
  await db.execute(
    "UPDATE send_as_aliases SET is_default = 1 WHERE id = $1 AND account_id = $2",
    [aliasId, accountId],
  );
}

export async function deleteAlias(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM send_as_aliases WHERE id = $1", [id]);
}
