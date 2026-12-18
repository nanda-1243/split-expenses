/**
 * Fetches reference rates from Frankfurter (European Central Bank data, free, no API key) into
 * the local fx_rates cache. Network is optional: every caller copes with "no rate" by asking the
 * user for one, so an offline phone can always save.
 */
import { daysBetween } from '../domain/fx';
import type { CurrencyCode } from '../domain/money';
import { cacheRates, getRate, lastKnownRate, type FxLookup } from '../db/repo/fx';
import type { DbOrTx } from '../db/repo/common';

export const FX_API = 'https://api.frankfurter.app';
const TIMEOUT_MS = 8000;

type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

interface FrankfurterResponse {
  base: string;
  date: string;
  rates: Record<string, number>;
}

function isResponse(x: unknown): x is FrankfurterResponse {
  const r = x as FrankfurterResponse;
  return !!r && typeof r.base === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date ?? '') && !!r.rates && typeof r.rates === 'object';
}

/**
 * Fetch one publication (`date` = YYYY-MM-DD, or latest) quoted from `base` and cache it.
 * Weekends and holidays resolve to the previous business day (the response's own date is stored).
 * Throws on network/HTTP/format errors.
 */
export async function fetchRates(db: DbOrTx, base: CurrencyCode, date?: string, fetchImpl: FetchLike = globalThis.fetch as FetchLike): Promise<{ asOf: string; count: number }> {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), TIMEOUT_MS) : null;
  try {
    const res = await fetchImpl(`${FX_API}/${date ?? 'latest'}?from=${encodeURIComponent(base)}`, ctrl ? { signal: ctrl.signal } : undefined);
    if (!res.ok) throw new Error(`Rates unavailable (HTTP ${res.status})`);
    const body = await res.json();
    if (!isResponse(body)) throw new Error('Unexpected rate response');
    const count = cacheRates(db, body.base, body.date, body.rates);
    return { asOf: body.date, count };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** A cached rate this close to the entry date is good enough: ECB skips weekends and holidays. */
export const FRESH_ENOUGH_DAYS = 3;

/** Whether a lookup should trigger a network fetch (pure; also used by the UI hook). */
export function needsFetch(cached: FxLookup, onDate: string): boolean {
  if (cached.rate === null || cached.asOf === null) return true;
  return daysBetween(cached.asOf, onDate) > FRESH_ENOUGH_DAYS;
}

/**
 * The rate for an entry in `from` dated `onDate`, shown in `to` (the base currency):
 * cached (fresh enough) → fetched → cached (stale, ≤ 7 days) → none (+ the last known rate as a
 * prefill for the manual field). Never throws.
 */
export async function ensureRate(
  db: DbOrTx,
  from: CurrencyCode,
  to: CurrencyCode,
  onDate: string,
  today: string,
  fetchImpl?: FetchLike,
): Promise<FxLookup & { lastKnown: FxLookup | null; error?: string }> {
  const cached = getRate(db, from, to, onDate);
  if (!needsFetch(cached, onDate)) return { ...cached, lastKnown: null };
  try {
    // Future-dated entries use today's rate; past ones the historical publication.
    await fetchRates(db, from, onDate >= today ? undefined : onDate, fetchImpl);
    const fetched = getRate(db, from, to, onDate >= today ? today : onDate);
    if (fetched.rate !== null) return { ...fetched, source: 'fetched', lastKnown: null };
    return { ...cached, lastKnown: lastKnownRate(db, from, to, onDate), error: `No published rate for ${from}` };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    if (cached.rate !== null) return { ...cached, lastKnown: null, error };
    return { rate: null, source: 'none', asOf: null, lastKnown: lastKnownRate(db, from, to, onDate), error };
  }
}
