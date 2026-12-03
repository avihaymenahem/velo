/**
 * User-configurable rules for the deterministic classifier.
 *
 * The defaults reproduce Velo's original hard-coded heuristics. Users can edit
 * the domain/prefix lists, the Gmail-label mapping and the fallback category
 * from the "Categories" settings tab; the active config is held in a small
 * module cache so the synchronous `classify()` path can read it without I/O.
 */

export interface ClassifierRuleConfig {
  /** Gmail label id → category name. Checked first (Google's own ML signal). */
  labelMap: Record<string, string>;
  /** Sender domains that always mean Social. */
  socialDomains: string[];
  /** Sender domains that always mean Newsletters. */
  newsletterDomains: string[];
  /** Local-part prefixes (before @) that mean Promotions. */
  promoPrefixes: string[];
  /** Local-part prefixes (before @) that mean Updates/notifications. */
  updatePrefixes: string[];
  /** Category when nothing else matches. */
  defaultCategory: string;
}

export const DEFAULT_RULE_CONFIG: ClassifierRuleConfig = {
  labelMap: {
    CATEGORY_PROMOTIONS: "Promotions",
    CATEGORY_SOCIAL: "Social",
    CATEGORY_UPDATES: "Updates",
    CATEGORY_FORUMS: "Primary",
    CATEGORY_PERSONAL: "Primary",
  },
  socialDomains: [
    "facebookmail.com",
    "facebook.com",
    "twitter.com",
    "x.com",
    "linkedin.com",
    "instagram.com",
    "pinterest.com",
    "tiktok.com",
    "reddit.com",
    "snapchat.com",
    "tumblr.com",
    "nextdoor.com",
    "meetup.com",
    "discord.com",
    "mastodon.social",
  ],
  newsletterDomains: [
    "substack.com",
    "mailchimp.com",
    "convertkit.com",
    "beehiiv.com",
    "buttondown.email",
    "revue.email",
    "ghost.io",
    "tinyletter.com",
    "sendinblue.com",
    "mailerlite.com",
    "campaignmonitor.com",
    "constantcontact.com",
    "getresponse.com",
    "aweber.com",
  ],
  promoPrefixes: [
    "marketing",
    "promo",
    "promotions",
    "deals",
    "offers",
    "sales",
    "shop",
    "store",
    "newsletter",
    "info",
    "hello",
  ],
  updatePrefixes: [
    "noreply",
    "no-reply",
    "notifications",
    "notification",
    "notify",
    "alerts",
    "alert",
    "donotreply",
    "do-not-reply",
    "mailer-daemon",
    "postmaster",
    "support",
    "billing",
    "account",
    "security",
    "verify",
    "confirm",
  ],
  defaultCategory: "Primary",
};

function toStringList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return [...fallback];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim().toLowerCase();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

/** Merge an untrusted object into a complete, sanitized config. */
export function normalizeRuleConfig(input: unknown): ClassifierRuleConfig {
  const base = DEFAULT_RULE_CONFIG;
  const obj = input && typeof input === "object" ? (input as Record<string, unknown>) : {};

  const labelMap: Record<string, string> = { ...base.labelMap };
  if (obj["labelMap"] && typeof obj["labelMap"] === "object") {
    for (const [key, value] of Object.entries(obj["labelMap"] as Record<string, unknown>)) {
      if (typeof key === "string" && typeof value === "string" && value.trim()) {
        labelMap[key.trim().toUpperCase()] = value.trim();
      }
    }
  }

  const defaultCategory =
    typeof obj["defaultCategory"] === "string" && obj["defaultCategory"].trim()
      ? obj["defaultCategory"].trim()
      : base.defaultCategory;

  return {
    labelMap,
    socialDomains: toStringList(obj["socialDomains"], base.socialDomains),
    newsletterDomains: toStringList(obj["newsletterDomains"], base.newsletterDomains),
    promoPrefixes: toStringList(obj["promoPrefixes"], base.promoPrefixes),
    updatePrefixes: toStringList(obj["updatePrefixes"], base.updatePrefixes),
    defaultCategory,
  };
}

let currentConfig: ClassifierRuleConfig = DEFAULT_RULE_CONFIG;

/** The config the synchronous rule classifier should use right now. */
export function getRuleConfig(): ClassifierRuleConfig {
  return currentConfig;
}

/** Replace the active config (called on startup and after the user saves). */
export function setRuleConfig(config: ClassifierRuleConfig): void {
  currentConfig = normalizeRuleConfig(config);
}
