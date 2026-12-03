import { describe, it, expect } from "vitest";
import { interpretImapError, IMAP_ERROR_HINTS } from "./errorHints";

describe("interpretImapError", () => {
  it("maps NetEase ERR.LOGIN.REQCODE to the auth-code hint", () => {
    expect(interpretImapError("Error: ERR.LOGIN.REQCODE", false)).toBe(
      IMAP_ERROR_HINTS.AUTH_CODE_REQUIRED,
    );
  });

  it("matches reqcode case-insensitively", () => {
    expect(interpretImapError("err.login.reqcode", true)).toBe(
      IMAP_ERROR_HINTS.AUTH_CODE_REQUIRED,
    );
  });

  it("maps NetEase LOGIN.PERMDENY to the protocol-disabled hint", () => {
    expect(interpretImapError("LOGIN.PERMDENY (IMAP access denied)", false)).toBe(
      IMAP_ERROR_HINTS.PROTOCOL_DISABLED,
    );
  });

  it("matches permdeny case-insensitively", () => {
    expect(interpretImapError("login.permdeny", false)).toBe(
      IMAP_ERROR_HINTS.PROTOCOL_DISABLED,
    );
  });

  it("hints at the auth code for generic auth failures on auth-code providers", () => {
    expect(
      interpretImapError("AUTHENTICATIONFAILED (Invalid credentials)", true),
    ).toBe(IMAP_ERROR_HINTS.AUTH_CODE_CHECK);
  });

  it("hints for 'authentication failed' with spaces on auth-code providers", () => {
    expect(interpretImapError("Authentication failed", true)).toBe(
      IMAP_ERROR_HINTS.AUTH_CODE_CHECK,
    );
  });

  it("hints for 'login failed' on auth-code providers", () => {
    expect(interpretImapError("LOGIN failed", true)).toBe(
      IMAP_ERROR_HINTS.AUTH_CODE_CHECK,
    );
  });

  it("returns null for generic auth failures on providers without auth codes", () => {
    expect(
      interpretImapError("AUTHENTICATIONFAILED (Invalid credentials)", false),
    ).toBeNull();
  });

  it("returns null for unrelated connection errors", () => {
    expect(interpretImapError("connection timed out", true)).toBeNull();
    expect(interpretImapError("tls handshake failed", false)).toBeNull();
  });

  it("prioritizes reqcode over generic auth failures", () => {
    expect(interpretImapError("AUTHENTICATIONFAILED ERR.LOGIN.REQCODE", true)).toBe(
      IMAP_ERROR_HINTS.AUTH_CODE_REQUIRED,
    );
  });
});
