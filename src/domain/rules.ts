/**
 * Auto-tracking rules: "if the merchant/description contains X, use category
 * C (and/or group G)". User rules run first, in their chosen order; the
 * built-in keyword guesser is the fallback.
 */
import { guessCategory } from './categorize';

export interface RuleLike {
  id: string;
  pattern: string;
  categoryId: string | null;
  groupId: string | null;
  enabled: boolean;
  sortOrder: number;
}

/** Alternatives separated by "|"; each is a case-insensitive substring. Empty alternatives never match. */
export function patternAlternatives(pattern: string): string[] {
  return pattern
    .split('|')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
}

export function ruleMatches(pattern: string, text: string | null | undefined): boolean {
  if (!text) return false;
  const hay = text.toLowerCase();
  return patternAlternatives(pattern).some((alt) => hay.includes(alt));
}

/** First enabled rule (by sortOrder, then input order) matching any of the texts. */
export function matchRule<R extends RuleLike>(rules: readonly R[], ...texts: (string | null | undefined)[]): R | null {
  const ordered = rules
    .map((r, i) => [r, i] as const)
    .filter(([r]) => r.enabled)
    .sort((a, b) => a[0].sortOrder - b[0].sortOrder || a[1] - b[1]);
  for (const text of texts) {
    if (!text) continue;
    for (const [r] of ordered) if (ruleMatches(r.pattern, text)) return r;
  }
  return null;
}

export interface Suggestion {
  categoryId: string | null;
  groupId: string | null;
  /** The user rule that produced this, or null when it came from the built-in guesser. */
  ruleId: string | null;
}

/**
 * Category/group suggestion for a transaction. Texts are tried in priority
 * order (e.g. merchant, then description, then raw SMS).
 */
export function suggestFor(rules: readonly RuleLike[], ...texts: (string | null | undefined)[]): Suggestion {
  const rule = matchRule(rules, ...texts);
  let categoryId = rule?.categoryId ?? null;
  if (!categoryId) {
    for (const t of texts) {
      categoryId = t ? guessCategory(t) : null;
      if (categoryId) break;
    }
  }
  return { categoryId, groupId: rule?.groupId ?? null, ruleId: rule?.id ?? null };
}
