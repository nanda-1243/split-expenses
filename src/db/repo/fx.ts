/**
 * Exchange-rate cache (table fx_rates, device-local, never synced) and the rules for picking the
 * rate an entry is saved with. Synchronous; the network fetch lives in src/lib/fx.ts.
 */
import { and, desc, eq, gte, lte, or } from 'drizzle-orm';
import { daysBetween, fromMinorFactor, rateOnOrBefore, toMinorFactor, type DatedFxQuote } from '../../domain/fx';
import type { CurrencyCode } from '../../domain/money';
import { emitChange } from '../events';
import { expenses, fxRates, incomes, settlements } from '../schema';
import type { DbOrTx } from './common';
import { getSetting } from './common';

export type FxSource = 'cached' | 'fetched' | 'manual' | 'none';

export interface FxLookup {
  /** 1 `from` = rate `to` (major units). null when unknown. */
  rate: number | null;
  source: FxSource;
  /** Publication date of the rate (YYYY-MM-DD). */
  asOf: string | null;
}

export function getBaseCurrency(db: DbOrTx): CurrencyCode {
  return getSetting(db, 'base_currency') ?? 'INR';
}

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Store one publication: 1 `base` = rates[q] `q`. Upserts, so re-fetching a day is harmless. */
export function cacheRates(db: DbOrTx, base: CurrencyCode, asOf: string, rates: Record<string, number>): number {
  let n = 0;
  for (const [quote, rate] of Object.entries(rates)) {
    if (quote === base || typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) continue;
    db.insert(fxRates)
      .values({ base, quote, asOf, rate })
      .onConflictDoUpdate({ target: [fxRates.base, fxRates.quote, fxRates.asOf], set: { rate } })
      .run();
    n++;
  }
  if (n) emitChange('fx_rates');
  return n;
}

function quotesBetween(db: DbOrTx, from: string, to: string, currencies: CurrencyCode[]): DatedFxQuote[] {
  // Every quote touching either currency or the usual pivots; the domain picks a path.
  const involved = [...new Set([...currencies, 'EUR'])];
  return db
    .select()
    .from(fxRates)
    .where(and(gte(fxRates.asOf, from), lte(fxRates.asOf, to), or(...involved.flatMap((c) => [eq(fxRates.base, c), eq(fxRates.quote, c)]))))
    .all();
}

/** Cached rate on `onDate`, or the nearest earlier day within `maxBackDays`. */
export function getRate(db: DbOrTx, from: CurrencyCode, to: CurrencyCode, onDate: string, maxBackDays = 7): FxLookup {
  if (from === to) return { rate: 1, source: 'cached', asOf: onDate };
  const rows = quotesBetween(db, addDays(onDate, -maxBackDays), onDate, [from, to]);
  const hit = rateOnOrBefore(rows, from, to, onDate, maxBackDays);
  return hit ? { rate: hit.rate, source: 'cached', asOf: hit.asOf } : { rate: null, source: 'none', asOf: null };
}

/**
 * Best known rate at any age, for prefilling a manual rate when offline: the nearest cached
 * publication on or before `onDate` (else the latest after it), else the most recent snapshot
 * saved on an expense, income or settlement in that currency.
 */
export function lastKnownRate(db: DbOrTx, from: CurrencyCode, to: CurrencyCode, onDate: string): FxLookup {
  if (from === to) return { rate: 1, source: 'cached', asOf: onDate };
  const rows = quotesBetween(db, '0000-01-01', '9999-12-31', [from, to]);
  const days = [...new Set(rows.map((r) => r.asOf))].sort((a, b) => {
    const da = daysBetween(a, onDate);
    const dbb = daysBetween(b, onDate);
    // on/before onDate first (closest), then after (closest)
    const ka = da >= 0 ? da : 1e6 - da;
    const kb = dbb >= 0 ? dbb : 1e6 - dbb;
    return ka - kb;
  });
  for (const day of days) {
    const hit = rateOnOrBefore(rows.filter((r) => r.asOf === day), from, to, day, 0);
    if (hit) return { rate: hit.rate, source: 'cached', asOf: day };
  }
  if (to === getBaseCurrency(db)) {
    const snap = latestSnapshot(db, from);
    if (snap) return { rate: fromMinorFactor(snap.factor, from, to), source: 'manual', asOf: snap.on };
  }
  return { rate: null, source: 'none', asOf: null };
}

function latestSnapshot(db: DbOrTx, currency: CurrencyCode): { factor: number; on: string } | null {
  const e = db
    .select({ f: expenses.fxRateToBase, on: expenses.spentOn })
    .from(expenses)
    .where(eq(expenses.currency, currency))
    .orderBy(desc(expenses.spentOn), desc(expenses.updatedAt))
    .limit(1)
    .get();
  const i = db
    .select({ f: incomes.fxRateToBase, on: incomes.receivedOn })
    .from(incomes)
    .where(eq(incomes.currency, currency))
    .orderBy(desc(incomes.receivedOn), desc(incomes.updatedAt))
    .limit(1)
    .get();
  const s = db
    .select({ f: settlements.fxRateToBase, on: settlements.settledOn })
    .from(settlements)
    .where(eq(settlements.currency, currency))
    .orderBy(desc(settlements.settledOn), desc(settlements.updatedAt))
    .limit(1)
    .get();
  const best = [e, i, s].filter((x): x is { f: number; on: string } => !!x && x.f > 0).sort((a, b) => b.on.localeCompare(a.on))[0];
  return best ? { factor: best.f, on: best.on } : null;
}

/**
 * The fx_rate_to_base factor to save for a NEW row in `currency` dated `onDate` when the caller
 * didn't supply one (recurring bills, imports): base → 1; else the cached rate (≤ 7 days back);
 * else the best known rate at any age. null only when this currency has never had a rate.
 */
export function resolveFxFactor(db: DbOrTx, currency: CurrencyCode, onDate: string): number | null {
  const base = getBaseCurrency(db);
  if (currency === base) return 1;
  const near = getRate(db, currency, base, onDate);
  if (near.rate !== null) return toMinorFactor(near.rate, currency, base);
  const any = lastKnownRate(db, currency, base, onDate);
  return any.rate !== null ? toMinorFactor(any.rate, currency, base) : null;
}
