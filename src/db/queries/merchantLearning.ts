/**
 * Smarter categories: learn the category you usually pick for a merchant.
 *
 * Precedence for every suggestion (editor and Bills inbox):
 *   1. an explicit user rule ("swiggy | zomato → Food")
 *   2. learned history: the category you used most for this merchant in the
 *      last 12 months (at least 2 times; ties go to the most recent)
 *   3. the built-in keyword guess (categorize.ts)
 *
 * Only expenses you created (or personal ones) teach the model, and ones left
 * in the default "Other" category don't: that's the absence of a choice.
 * The learned map is built once per DB change (dbVersion) and then each
 * lookup is O(words), so calling this on every keystroke is fine.
 */
import { sql } from 'drizzle-orm';
import { guessCategory } from '../../domain/categorize';
import { merchantKeys, normalizeMerchant } from '../../domain/merchant';
import { matchRule, type RuleLike, type Suggestion } from '../../domain/rules';
import { dbVersion } from '../events';
import { getSetting } from '../repo/common';
import { DEFAULT_CATEGORY_ID } from '../seed';
import type { AppDB } from '../types';

export const LEARN_WINDOW_DAYS = 365;
export const LEARN_MIN_COUNT = 2;

interface Tally {
  count: number;
  last: string; // latest spent_on + created_at, for tie-breaks
}
type LearnedMap = Map<string, Map<string, Tally>>;

const cache = new WeakMap<AppDB, { version: number; today: string; map: LearnedMap }>();

function isoDaysAgo(today: string, n: number): string {
  const [y, m, d] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10);
}

function buildMap(db: AppDB, today: string): LearnedMap {
  const me = getSetting(db, 'self_person_id');
  const rows = db.all<{ merchant: string | null; description: string; category_id: string; at: string }>(sql`
    SELECT e.merchant, e.description, e.category_id, e.spent_on || 'T' || e.created_at AS at
    FROM expenses e
    JOIN categories c ON c.id = e.category_id
    WHERE e.deleted_at IS NULL
      AND e.spent_on BETWEEN ${isoDaysAgo(today, LEARN_WINDOW_DAYS)} AND ${today}
      AND (e.group_id IS NULL OR e.created_by = ${me})
      AND e.category_id <> ${DEFAULT_CATEGORY_ID}
      AND c.deleted_at IS NULL AND c.external = 0 AND c.kind = 'expense'
  `);
  const map: LearnedMap = new Map();
  for (const r of rows) {
    const key = normalizeMerchant(r.merchant?.trim() ? r.merchant : r.description);
    if (!key) continue;
    let byCat = map.get(key);
    if (!byCat) map.set(key, (byCat = new Map()));
    const t = byCat.get(r.category_id);
    if (t) {
      t.count++;
      if (r.at > t.last) t.last = r.at;
    } else byCat.set(r.category_id, { count: 1, last: r.at });
  }
  return map;
}

function learned(db: AppDB, today: string): LearnedMap {
  const v = dbVersion();
  const hit = cache.get(db);
  if (hit && hit.version === v && hit.today === today) return hit.map;
  const map = buildMap(db, today);
  cache.set(db, { version: v, today, map });
  return map;
}

export interface LearnedSuggestion {
  categoryId: string;
  /** Share of this merchant's history that used the category (0–1). */
  confidence: number;
  /** How many times the category was used for this merchant. */
  count: number;
  /** The normalized merchant key that matched. */
  key: string;
}

const todayIso = () => new Date().toISOString().slice(0, 10);

/** The category you usually use for this merchant/description, or null. */
export function suggestCategoryFromHistory(db: AppDB, merchantOrDescription: string | null | undefined, today = todayIso()): LearnedSuggestion | null {
  const map = learned(db, today);
  if (map.size === 0) return null;
  for (const key of merchantKeys(merchantOrDescription)) {
    const byCat = map.get(key);
    if (!byCat) continue;
    let best: [string, Tally] | null = null;
    let total = 0;
    for (const entry of byCat) {
      total += entry[1].count;
      if (!best || entry[1].count > best[1].count || (entry[1].count === best[1].count && entry[1].last > best[1].last)) best = entry;
    }
    if (best && best[1].count >= LEARN_MIN_COUNT) {
      return { categoryId: best[0], confidence: best[1].count / total, count: best[1].count, key };
    }
    // A known merchant without a confident category: don't fall through to a shorter prefix.
    return null;
  }
  return null;
}

export type SuggestionSource = 'rule' | 'history' | 'keyword' | null;

/**
 * Category (and optional group) for a transaction. `texts` are tried in
 * priority order, e.g. (merchant, raw SMS) or (description).
 */
export function suggestCategory(db: AppDB, rules: readonly RuleLike[], ...texts: (string | null | undefined)[]): Suggestion & { source: SuggestionSource } {
  const rule = matchRule(rules, ...texts);
  const groupId = rule?.groupId ?? null;
  const ruleId = rule?.id ?? null;
  if (rule?.categoryId) return { categoryId: rule.categoryId, groupId, ruleId, source: 'rule' };
  for (const t of texts) {
    const h = t ? suggestCategoryFromHistory(db, t) : null;
    if (h) return { categoryId: h.categoryId, groupId, ruleId, source: 'history' };
  }
  for (const t of texts) {
    const g = t ? guessCategory(t) : null;
    if (g) return { categoryId: g, groupId, ruleId, source: 'keyword' };
  }
  return { categoryId: null, groupId, ruleId, source: null };
}
