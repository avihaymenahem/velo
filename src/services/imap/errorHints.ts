/**
 * i18n keys (English source text) for common IMAP/SMTP login errors.
 * The caller is expected to pass the key through `t()` before display.
 */
export const IMAP_ERROR_HINTS = {
  /** NetEase ERR.LOGIN.REQCODE: the login password was used instead of a client authorization code */
  AUTH_CODE_REQUIRED:
    "Your provider requires a client authorization code (not your login password). Generate one in the webmail client settings.",
  /** NetEase LOGIN.PERMDENY: IMAP/SMTP protocol access is not enabled for the account */
  PROTOCOL_DISABLED:
    "IMAP/SMTP access is disabled for this account. Enable it in the webmail settings or ask your administrator.",
  /** Generic auth failure on a provider that uses authorization codes */
  AUTH_CODE_CHECK:
    "Double-check that you entered the client authorization code, not your login password.",
} as const;

/**
 * Interpret a raw IMAP/SMTP error message and return an i18n key with a
 * friendly explanation, or null when no specific hint applies.
 *
 * `requiresAuthCode` should be true when the selected provider is known to
 * require a webmail-generated client authorization code (NetEase, QQ).
 */
export function interpretImapError(
  message: string,
  requiresAuthCode: boolean,
): string | null {
  const lower = message.toLowerCase();

  // NetEase: ERR.LOGIN.REQCODE — password used instead of an authorization code
  if (lower.includes("reqcode")) return IMAP_ERROR_HINTS.AUTH_CODE_REQUIRED;

  // NetEase: LOGIN.PERMDENY — protocol permission not enabled
  if (lower.includes("permdeny")) return IMAP_ERROR_HINTS.PROTOCOL_DISABLED;

  // Generic auth failure: only hint when an authorization code is expected
  if (
    requiresAuthCode &&
    (lower.includes("authenticationfailed") ||
      lower.includes("authentication failed") ||
      lower.includes("invalid credentials") ||
      lower.includes("incorrect username or password") ||
      lower.includes("login failed"))
  ) {
    return IMAP_ERROR_HINTS.AUTH_CODE_CHECK;
  }

  return null;
}
