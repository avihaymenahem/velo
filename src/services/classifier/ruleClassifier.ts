import type { ClassifyInput, ClassifyResult, ThreadCategory } from "./types";
import { DEFAULT_RULE_CONFIG, type ClassifierRuleConfig } from "./ruleConfig";

/**
 * Deterministic, rule-based classification of inbox threads. No I/O — fully
 * testable and used as both the first-pass categorizer during sync and the
 * backfill for threads that have no category yet. The rules themselves are
 * user-configurable; missing/partial config falls back to the built-in defaults.
 */

export interface CategorizationInput {
  labelIds: string[];
  fromAddress: string | null;
  listUnsubscribe: string | null;
}

function getDomain(email: string): string | null {
  const atIdx = email.lastIndexOf("@");
  if (atIdx === -1) return null;
  return email.slice(atIdx + 1).toLowerCase();
}

function getLocalPart(email: string): string | null {
  const atIdx = email.lastIndexOf("@");
  if (atIdx === -1) return null;
  return email.slice(0, atIdx).toLowerCase();
}

/**
 * Categorize an email using deterministic rules.
 *
 * Priority layers:
 * 1. Gmail CATEGORY_* labels (configurable label map)
 * 2. Domain heuristics (social domains, newsletter platforms, address prefixes)
 * 3. List-Unsubscribe header presence
 * 4. Configured default (Primary out of the box)
 */
export function categorizeByRules(
  input: CategorizationInput,
  config: ClassifierRuleConfig = DEFAULT_RULE_CONFIG,
): ThreadCategory {
  // Layer 1: Gmail category labels (highest priority — Google's own ML)
  for (const label of input.labelIds) {
    const mapped = config.labelMap[label];
    if (mapped) return mapped;
  }

  // Layer 2: Domain & address heuristics
  if (input.fromAddress) {
    const domain = getDomain(input.fromAddress);
    const localPart = getLocalPart(input.fromAddress);

    if (domain) {
      if (config.socialDomains.includes(domain)) return "Social";
      if (config.newsletterDomains.includes(domain)) return "Newsletters";
    }

    if (localPart) {
      if (config.promoPrefixes.includes(localPart)) return "Promotions";
      if (config.updatePrefixes.includes(localPart)) return "Updates";
    }
  }

  // Layer 3: List-Unsubscribe header
  if (input.listUnsubscribe) {
    if (input.fromAddress) {
      const domain = getDomain(input.fromAddress);
      if (domain && config.newsletterDomains.includes(domain)) return "Newsletters";
    }
    // Generic unsubscribable mail → Promotions
    return "Promotions";
  }

  // Layer 4: Default
  return config.defaultCategory || "Primary";
}

/** Rule classifier over the shared `ClassifyInput` shape, tagging the source. */
export function classifyByRules(
  input: ClassifyInput,
  config: ClassifierRuleConfig = DEFAULT_RULE_CONFIG,
): ClassifyResult {
  return {
    threadId: input.threadId,
    category: categorizeByRules(input, config),
    source: "rules",
  };
}
