/**
 * Foreign exchange, pure. No I/O.
 *
 * Two kinds of rate appear in the app:
 *  - a MAJOR rate, what people read: "1 USD = 83.21 INR" (rateMajor = 83.21);
 *  - a MINOR FACTOR, what is stored in `fx_rate_to_base`: base minor units per ONE minor unit of
 *    the row's currency. Analytics convert with `ROUND(amount_minor * fx_rate_to_base)` (SQLite and
 *    Postgres both round half away from zero), so the factor must already absorb any difference in
 *    minor-unit exponents:
 *        factor = rateMajor × 10^(exp(base) − exp(currency))
 *    e.g. JPY→INR at 0.55: ¥1000 is amount_minor 1000 (JPY has no minor unit) and must become
 *    ₹550.00 = 55000 paise, so factor = 0.55 × 10^(2−0) = 55.
 * Factors are stored with 10 significant digits, enough for any real rate and free of float noise.
 */
import { currencyExponent, type CurrencyCode } from './money';

/** One cached quote: 1 `base` = `rate` `quote` (major units), published for `asOf`. */
export interface FxQuote {
  base: CurrencyCode;
  quote: CurrencyCode;
  rate: number;
}

export interface DatedFxQuote extends FxQuote {
  asOf: string; // YYYY-MM-DD
}

export const FX_SIGNIFICANT_DIGITS = 10;

export function roundSig(x: number, digits = FX_SIGNIFICANT_DIGITS): number {
  if (!Number.isFinite(x) || x === 0) return x;
  return Number(x.toPrecision(digits));
}

/** Matches SQL ROUND(): half away from zero (JS Math.round rounds -2.5 to -2). */
export function roundHalfAwayFromZero(x: number): number {
  const r = Math.round(Math.abs(x));
  return x < 0 ? -r : r;
}

const isRate = (r: unknown): r is number => typeof r === 'number' && Number.isFinite(r) && r > 0;

/** Major rate → stored minor factor. */
export function toMinorFactor(rateMajor: number, from: CurrencyCode, base: CurrencyCode): number {
  return roundSig(rateMajor * 10 ** (currencyExponent(base) - currencyExponent(from)));
}

/** Stored minor factor → major rate for display. */
export function fromMinorFactor(factor: number, from: CurrencyCode, base: CurrencyCode): number {
  return roundSig(factor / 10 ** (currencyExponent(base) - currencyExponent(from)));
}

/** amount (minor units of its currency) → base minor units, exactly like the analytics SQL. */
export function convertMinor(amountMinor: number, factor: number): number {
  return roundHalfAwayFromZero(amountMinor * factor);
}

/**
 * Rate for 1 `from` in `to` (major units) from one day's quotes. Tries, in order:
 * identity, direct, inverse, then a cross through any pivot currency that has legs to both
 * (ECB data is EUR-based, our fetches are base-currency-based, so a single pivot always suffices).
 * Returns null when no path exists.
 */
export function crossRate(quotes: FxQuote[], from: CurrencyCode, to: CurrencyCode): number | null {
  if (from === to) return 1;
  const leg = (a: CurrencyCode, b: CurrencyCode): number | null => {
    for (const q of quotes) {
      if (q.base === a && q.quote === b && isRate(q.rate)) return q.rate;
    }
    for (const q of quotes) {
      if (q.base === b && q.quote === a && isRate(q.rate)) return 1 / q.rate;
    }
    return null;
  };
  const direct = leg(from, to);
  if (direct !== null) return roundSig(direct);
  const pivots = new Set<CurrencyCode>();
  for (const q of quotes) {
    pivots.add(q.base);
    pivots.add(q.quote);
  }
  // Prefer EUR (the ECB reference) when it can bridge, then any other currency.
  const ordered = ['EUR', ...[...pivots].filter((p) => p !== 'EUR').sort()];
  for (const p of ordered) {
    if (p === from || p === to || !pivots.has(p)) continue;
    const a = leg(from, p);
    const b = a === null ? null : leg(p, to);
    if (a !== null && b !== null) return roundSig(a * b);
  }
  return null;
}

/** Whole days from `a` to `b` (YYYY-MM-DD), positive when b is later. */
export function daysBetween(a: string, b: string): number {
  const t = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.round((t(b) - t(a)) / 86_400_000);
}

/**
 * The rate on `onDate`, or on the nearest EARLIER day within `maxBackDays` that has a usable path.
 * Never looks forward: a rate published after the expense isn't the rate it was paid at.
 * Legs are never mixed across days.
 */
export function rateOnOrBefore(
  rows: DatedFxQuote[],
  from: CurrencyCode,
  to: CurrencyCode,
  onDate: string,
  maxBackDays = 7,
): { rate: number; asOf: string } | null {
  if (from === to) return { rate: 1, asOf: onDate };
  const byDay = new Map<string, FxQuote[]>();
  for (const r of rows) {
    const d = daysBetween(r.asOf, onDate);
    if (d < 0 || d > maxBackDays) continue;
    byDay.set(r.asOf, [...(byDay.get(r.asOf) ?? []), r]);
  }
  const days = [...byDay.keys()].sort().reverse(); // latest first
  for (const day of days) {
    const rate = crossRate(byDay.get(day)!, from, to);
    if (rate !== null) return { rate, asOf: day };
  }
  return null;
}

/** "83.21", "0.5512", "1,234.5" … readable precision for a major rate. */
export function formatRate(rate: number): string {
  if (!Number.isFinite(rate) || rate <= 0) return '—';
  const digits = rate >= 100 ? 2 : rate >= 1 ? 4 : 6;
  const fixed = rate.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '');
  const [i, f] = fixed.split('.');
  const grouped = Number(i).toLocaleString('en-US');
  return f ? `${grouped}.${f}` : grouped;
}

/** User-typed rate ("83.21", "1,02.5") → positive finite number, else null. */
export function parseRate(input: string): number | null {
  const s = input.replace(/[\s,]/g, '');
  if (!/^\d*\.?\d+$|^\d+\.$/.test(s)) return null;
  const n = Number(s);
  return isRate(n) ? n : null;
}
