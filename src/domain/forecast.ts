/**
 * Month-end spending forecast. Pure, integer money in, integer money out.
 *
 * Model: projected = spentSoFar + dailyRate × remainingDays, where dailyRate
 * blends the current month's run-rate with a historical daily rate:
 *
 *   w         = daysElapsed / daysInMonth          (trust in this month's pace)
 *   dailyRate = w · runRate + (1 − w) · historyRate
 *
 * Early in the month a single big bill (rent on the 1st) would explode a pure
 * run-rate ×30 projection; the history term damps that. As the month
 * progresses the run-rate dominates and history fades out.
 *
 * The band (low/high) shrinks as fewer days remain and widens when this
 * month's pace disagrees with history. `low` is never below what has already
 * been spent, since money spent cannot be unspent.
 */

export interface ForecastInput {
  /** Days of the month that are over, including today (1 on the 1st). */
  daysElapsed: number;
  daysInMonth: number;
  spentSoFarMinor: number;
  /** Average spend per day over a recent window (e.g. the last 30 days). */
  recentDailyAvgMinor?: number | null;
  /** Average monthly spend over the previous months (e.g. 6). */
  avg6MonthMinor?: number | null;
}

export type ForecastMethod = 'actual' | 'run-rate' | 'history' | 'blended' | 'none';

export interface Forecast {
  projectedMinor: number;
  low: number;
  high: number;
  method: ForecastMethod;
  /** 'low' when the projection rests on very little data. */
  confidence: 'low' | 'medium' | 'high';
}

const nonNeg = (n: number | null | undefined): number | null =>
  n === null || n === undefined || !Number.isFinite(n) || n < 0 ? null : n;

export function forecastMonth(input: ForecastInput): Forecast {
  const daysInMonth = Math.max(1, Math.floor(input.daysInMonth));
  const elapsed = Math.min(daysInMonth, Math.max(0, Math.floor(input.daysElapsed)));
  const spent = Math.max(0, Math.round(input.spentSoFarMinor));
  const remaining = daysInMonth - elapsed;

  if (remaining === 0) {
    return { projectedMinor: spent, low: spent, high: spent, method: 'actual', confidence: 'high' };
  }

  // Historical daily rate: mean of whichever history signals exist.
  const signals = [nonNeg(input.recentDailyAvgMinor), nonNeg(input.avg6MonthMinor) === null ? null : nonNeg(input.avg6MonthMinor)! / daysInMonth].filter(
    (x): x is number => x !== null,
  );
  const historyRate = signals.length ? signals.reduce((a, b) => a + b, 0) / signals.length : null;
  const runRate = elapsed > 0 ? spent / elapsed : null;

  let rate: number;
  let method: ForecastMethod;
  if (runRate === null && historyRate === null) {
    return { projectedMinor: spent, low: spent, high: spent, method: 'none', confidence: 'low' };
  } else if (runRate === null) {
    rate = historyRate!;
    method = 'history';
  } else if (historyRate === null) {
    rate = runRate;
    method = 'run-rate';
  } else {
    const w = elapsed / daysInMonth;
    rate = w * runRate + (1 - w) * historyRate;
    method = 'blended';
  }

  const projected = spent + Math.round(rate * remaining);
  const disagreement = runRate !== null && historyRate !== null ? Math.abs(runRate - historyRate) * remaining * 0.5 : 0;
  const base = projected * 0.15 * (remaining / daysInMonth);
  const band = Math.round(Math.max(disagreement, base));
  const confidence: Forecast['confidence'] =
    method === 'run-rate' && elapsed < 7 ? 'low' : method === 'history' || elapsed < 10 ? 'medium' : 'high';

  return {
    projectedMinor: projected,
    low: Math.max(spent, projected - band),
    high: projected + band,
    method,
    confidence,
  };
}

/** Percentage change from prev to cur. null when there's no baseline (prev = 0). */
export function pctChange(cur: number, prev: number): number | null {
  if (!Number.isFinite(cur) || !Number.isFinite(prev) || prev === 0) return null;
  return ((cur - prev) / Math.abs(prev)) * 100;
}

/** "▲ 12%" / "▼ 3%" / "same"; spending up is shown as ▲ (the caller picks the color). */
export function formatPct(p: number | null): string {
  if (p === null) return '—';
  const r = Math.round(p);
  if (r === 0) return 'same';
  return `${r > 0 ? '▲' : '▼'} ${Math.abs(r)}%`;
}
