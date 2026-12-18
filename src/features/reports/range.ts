/**
 * Date-range helpers for Insights and statements. Pure: dates are YYYY-MM-DD
 * strings handled in UTC, so results never depend on the device time zone.
 */

export interface Range {
  from: string; // inclusive
  to: string; // inclusive
}

export type Selection = { kind: 'month'; ym: string } | { kind: 'range'; from: string; to: string };

export type Preset = 'last7' | 'last30' | 'thisQuarter' | 'thisYear' | 'lastYear';

export const PRESETS: { key: Preset; label: string }[] = [
  { key: 'last7', label: 'Last 7 days' },
  { key: 'last30', label: 'Last 30 days' },
  { key: 'thisQuarter', label: 'This quarter' },
  { key: 'thisYear', label: 'This year' },
  { key: 'lastYear', label: 'Last year' },
];

/** Longest custom range accepted (inclusive days); keeps queries and charts sane. */
export const MAX_RANGE_DAYS = 366 * 5;

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function toUtc(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}
function fromUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Real calendar date check (rejects 2026-02-30, 2026-13-01, "2026-1-1"). */
export function isValidIsoDate(s: string): boolean {
  const m = ISO_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

export function addDays(iso: string, n: number): string {
  return fromUtc(toUtc(iso) + n * 86_400_000);
}

/** Inclusive day count: daysInRange({from: x, to: x}) === 1. */
export function daysInRange(r: Range): number {
  return Math.round((toUtc(r.to) - toUtc(r.from)) / 86_400_000) + 1;
}

export function ymAdd(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

export function monthRangeOf(ym: string): Range {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}` };
}

export function selectionRange(sel: Selection): Range {
  return sel.kind === 'month' ? monthRangeOf(sel.ym) : { from: sel.from, to: sel.to };
}

/**
 * The comparison period. A month compares with the previous calendar month
 * (Mar 1–31 vs Feb 1–28, not "the 31 days before"); a custom range compares
 * with the period of equal length that ends the day before it starts.
 */
export function previousPeriod(sel: Selection): Range {
  if (sel.kind === 'month') return monthRangeOf(ymAdd(sel.ym, -1));
  const n = daysInRange(sel);
  return { from: addDays(sel.from, -n), to: addDays(sel.from, -1) };
}

export function presetRange(p: Preset, today: string): Range {
  const [y, m] = today.split('-').map(Number);
  switch (p) {
    case 'last7':
      return { from: addDays(today, -6), to: today };
    case 'last30':
      return { from: addDays(today, -29), to: today };
    case 'thisQuarter': {
      const qStart = Math.floor((m - 1) / 3) * 3 + 1;
      return { from: `${y}-${String(qStart).padStart(2, '0')}-01`, to: today };
    }
    case 'thisYear':
      return { from: `${y}-01-01`, to: today };
    case 'lastYear':
      return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
  }
}

/** Human error for a custom range, or null when it's usable. */
export function validateRange(from: string, to: string, today: string): string | null {
  if (!isValidIsoDate(from)) return 'Start date must be a real date as YYYY-MM-DD.';
  if (!isValidIsoDate(to)) return 'End date must be a real date as YYYY-MM-DD.';
  if (from > to) return 'Start date is after the end date.';
  if (from > today) return 'Start date is in the future.';
  if (to > today) return 'End date is in the future.';
  if (daysInRange({ from, to }) > MAX_RANGE_DAYS) return 'Pick a range of 5 years or less.';
  return null;
}

/** "17 Dec 2026", "1–15 Dec 2026", "28 Nov – 4 Dec 2026", "1 Jan 2025 – 17 Dec 2026". */
export function rangeLabel(r: Range): string {
  const [fy, fm, fd] = r.from.split('-').map(Number);
  const [ty, tm, td] = r.to.split('-').map(Number);
  if (r.from === r.to) return `${td} ${MONTHS[tm - 1]} ${ty}`;
  if (fy === ty && fm === tm) return `${fd}–${td} ${MONTHS[tm - 1]} ${ty}`;
  if (fy === ty) return `${fd} ${MONTHS[fm - 1]} – ${td} ${MONTHS[tm - 1]} ${ty}`;
  return `${fd} ${MONTHS[fm - 1]} ${fy} – ${td} ${MONTHS[tm - 1]} ${ty}`;
}

/** "December 2026" (the E2E relies on this exact form for months). */
export function monthLong(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTHS_LONG[m - 1]} ${y}`;
}
export function monthShort(ym: string): string {
  return MONTHS[Number(ym.slice(5, 7)) - 1];
}

export function selectionLabel(sel: Selection): string {
  return sel.kind === 'month' ? monthLong(sel.ym) : rangeLabel(sel);
}

/** Phrase used on comparison deltas. */
export function comparisonLabel(sel: Selection): string {
  if (sel.kind === 'month') return 'vs last month';
  const n = daysInRange(sel);
  return n === 1 ? 'vs the day before' : `vs previous ${n} days`;
}

/**
 * Days that have actually happened inside the range (for "per day" averages):
 * a range ending in the future only counts up to today.
 */
export function elapsedDays(r: Range, today: string): number {
  if (today < r.from) return 0;
  return daysInRange({ from: r.from, to: today < r.to ? today : r.to });
}

// ---------------------------------------------------------------------------
// Bucketing a daily series for the bar chart: a year of daily bars is unreadable.
// ---------------------------------------------------------------------------

export type Granularity = 'day' | 'week' | 'month';

export interface Bucket {
  key: string; // first day of the bucket (YYYY-MM-DD)
  from: string;
  to: string;
  label: string; // short axis label
  longLabel: string; // readout / a11y
  value: number;
}

export function granularityFor(r: Range): Granularity {
  const n = daysInRange(r);
  if (n <= 62) return 'day';
  if (n <= 26 * 7) return 'week';
  return 'month';
}

/**
 * Zero-filled buckets covering `r`, summing `daily` (sparse {day,total} rows).
 * Weeks start on the range's first day (not Monday), so every bucket is
 * exactly 7 days except possibly the last.
 */
export function bucketSeries(daily: { day: string; total: number }[], r: Range, g: Granularity = granularityFor(r)): Bucket[] {
  const out: Bucket[] = [];
  if (g === 'day') {
    const n = daysInRange(r);
    const multiYear = r.from.slice(0, 4) !== r.to.slice(0, 4);
    for (let i = 0; i < n; i++) {
      const day = addDays(r.from, i);
      const [y, m, d] = day.split('-').map(Number);
      out.push({ key: day, from: day, to: day, label: String(d), longLabel: `${d} ${MONTHS[m - 1]}${multiYear ? ` ${y}` : ''}`, value: 0 });
    }
  } else if (g === 'week') {
    for (let start = r.from; start <= r.to; start = addDays(start, 7)) {
      const end = addDays(start, 6) < r.to ? addDays(start, 6) : r.to;
      const [, m, d] = start.split('-').map(Number);
      out.push({ key: start, from: start, to: end, label: `${d} ${MONTHS[m - 1]}`, longLabel: `Week of ${rangeLabel({ from: start, to: end })}`, value: 0 });
    }
  } else {
    for (let ym = r.from.slice(0, 7); ym <= r.to.slice(0, 7); ym = ymAdd(ym, 1)) {
      const mr = monthRangeOf(ym);
      const from = mr.from < r.from ? r.from : mr.from;
      const to = mr.to > r.to ? r.to : mr.to;
      out.push({ key: from, from, to, label: monthShort(ym), longLabel: monthLong(ym), value: 0 });
    }
  }
  // Buckets are sorted and contiguous: one pass with a moving pointer.
  const rows = [...daily].filter((x) => x.day >= r.from && x.day <= r.to).sort((a, b) => (a.day < b.day ? -1 : 1));
  let i = 0;
  for (const row of rows) {
    while (i < out.length && row.day > out[i].to) i++;
    if (i < out.length) out[i].value += row.total;
  }
  return out;
}
