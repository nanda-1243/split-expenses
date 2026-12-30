/**
 * Month-by-month spending of a group, for the top of the Summary tab: which months can be opened,
 * which one opens first, and the bars beside it. Pure, so it's tested without a screen.
 */
import type { GroupMonth } from '../../db/queries/groupReports';
import { ymAdd } from '../reports/range';

/** As many bars as fit with their amounts written out: the month itself and the ones before it. */
export const MONTH_BARS = 3;

/** First and last month the arrows reach: from the first bill to this month, or to a later bill. */
export function monthBounds(rows: GroupMonth[], thisYm: string): { first: string; last: string } {
  const [a, b] = [rows[0]?.ym ?? thisYm, rows[rows.length - 1]?.ym ?? thisYm];
  return { first: a < thisYm ? a : thisYm, last: b > thisYm ? b : thisYm };
}

/**
 * The month on screen. `picked` stays inside the bounds (they differ per currency); with nothing
 * picked it's this month, or the latest one with bills when this month has none yet.
 */
export function shownMonth(rows: GroupMonth[], thisYm: string, picked: string | null): string {
  const { first, last } = monthBounds(rows, thisYm);
  if (picked) return picked < first ? first : picked > last ? last : picked;
  const past = rows.filter((r) => r.ym <= thisYm);
  return past[past.length - 1]?.ym ?? rows[0]?.ym ?? thisYm;
}

/** `count` months ending at `ym`, quiet ones filled in with zeros. */
export function monthBars(rows: GroupMonth[], ym: string, count = MONTH_BARS): GroupMonth[] {
  const by = new Map(rows.map((r) => [r.ym, r]));
  return Array.from({ length: count }, (_, i) => {
    const m = ymAdd(ym, i - count + 1);
    return by.get(m) ?? { ym: m, totalMinor: 0, shareMinor: 0, expenseCount: 0 };
  });
}

/** "22% of total group spending", or null when a percentage says nothing (no spending, or refunds turned it around). */
export function shareOfTotal(shareMinor: number, totalMinor: number): string | null {
  if (totalMinor <= 0 || shareMinor < 0 || shareMinor > totalMinor) return null;
  const pct = (shareMinor / totalMinor) * 100;
  const shown = pct > 0 && pct < 1 ? 'Under 1%' : pct > 99 && pct < 100 ? 'Over 99%' : `${Math.round(pct)}%`;
  return `${shown} of total group spending`;
}
