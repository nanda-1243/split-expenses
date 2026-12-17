/**
 * Recurrence date math on calendar dates ('YYYY-MM-DD'), computed in UTC so
 * device timezones and DST can never shift a bill by a day.
 *
 * Occurrence k (k = 0, 1, 2…) is derived from the START date, never from the
 * previous occurrence. That keeps month-end anchors stable:
 *   starts 31 Jan, monthly → 31 Jan, 28/29 Feb, 31 Mar, 30 Apr, 31 May…
 * (iterating "previous + 1 month" would drift to the 28th forever).
 */

export type Freq = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface RecurrenceSpec {
  startsOn: string;
  freq: Freq;
  /** Every N periods (≥ 1). */
  interval?: number;
  endsOn?: string | null;
  /** Monthly/yearly anchor day (1–31). Defaults to the day of `startsOn`. */
  byMonthDay?: number | null;
}

/** Upper bound on occurrences materialized in one catch-up (≈ 5 years of monthly bills). */
export const CATCH_UP_CAP = 60;

const DAY_MS = 86_400_000;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDate(s: string): boolean {
  const m = ISO_RE.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  return mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
}

function parts(s: string): [number, number, number] {
  const m = ISO_RE.exec(s);
  if (!m) throw new Error(`Invalid date: ${s}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Days in month (month is 1-based). */
export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const fmt = (y: number, m: number, d: number) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;

function toDayNumber(s: string): number {
  const [y, m, d] = parts(s);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}
function fromDayNumber(n: number): string {
  const dt = new Date(n * DAY_MS);
  return fmt(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addDays(s: string, days: number): string {
  return fromDayNumber(toDayNumber(s) + days);
}

/** Add months, clamping to the end of the target month (anchorDay defaults to s's day). */
export function addMonthsClamped(s: string, months: number, anchorDay?: number): string {
  const [y, m, d] = parts(s);
  const idx = y * 12 + (m - 1) + months;
  const ty = Math.floor(idx / 12);
  const tm = (idx % 12) + 1;
  return fmt(ty, tm, Math.min(anchorDay ?? d, daysInMonth(ty, tm)));
}

const step = (spec: RecurrenceSpec) => Math.max(1, Math.floor(spec.interval ?? 1));

/** The k-th occurrence (k ≥ 0), ignoring endsOn. */
export function occurrenceAt(spec: RecurrenceSpec, k: number): string {
  const n = step(spec) * k;
  switch (spec.freq) {
    case 'daily':
      return addDays(spec.startsOn, n);
    case 'weekly':
      return addDays(spec.startsOn, 7 * n);
    case 'monthly':
      return addMonthsClamped(spec.startsOn, n, anchorDay(spec));
    case 'yearly':
      return addMonthsClamped(spec.startsOn, 12 * n, anchorDay(spec));
  }
}

function anchorDay(spec: RecurrenceSpec): number {
  const d = spec.byMonthDay;
  return d && d >= 1 && d <= 31 ? d : parts(spec.startsOn)[2];
}

/** Smallest k ≥ 0 with occurrenceAt(k) ≥ date. O(1) estimate + small correction. */
function firstIndexOnOrAfter(spec: RecurrenceSpec, date: string): number {
  if (date <= spec.startsOn) return 0;
  const s = step(spec);
  let k: number;
  if (spec.freq === 'daily' || spec.freq === 'weekly') {
    const unit = spec.freq === 'daily' ? s : 7 * s;
    k = Math.ceil((toDayNumber(date) - toDayNumber(spec.startsOn)) / unit);
  } else {
    const [y1, m1] = parts(spec.startsOn);
    const [y2, m2] = parts(date);
    const unit = spec.freq === 'monthly' ? s : 12 * s;
    k = Math.max(0, Math.floor(((y2 - y1) * 12 + (m2 - m1)) / unit));
  }
  while (k > 0 && occurrenceAt(spec, k - 1) >= date) k--;
  while (occurrenceAt(spec, k) < date) k++;
  return k;
}

/** First occurrence strictly after `afterDate` (or the start, if after is before it). Null once past endsOn. */
export function nextOccurrence(spec: RecurrenceSpec, afterDate: string): string | null {
  const next = occurrenceAt(spec, firstIndexOnOrAfter(spec, addDays(afterDate, 1)));
  return spec.endsOn && next > spec.endsOn ? null : next;
}

/** Like nextOccurrence, but ignores endsOn (used to store a "next run" beyond the end = finished). */
export function nextOccurrenceUnbounded(spec: RecurrenceSpec, afterDate: string): string {
  return occurrenceAt(spec, firstIndexOnOrAfter(spec, addDays(afterDate, 1)));
}

/** Occurrences within [from, to] (inclusive), respecting startsOn/endsOn, at most `cap`. */
export function occurrencesBetween(spec: RecurrenceSpec, from: string, to: string, cap = CATCH_UP_CAP): string[] {
  const end = spec.endsOn && spec.endsOn < to ? spec.endsOn : to;
  const out: string[] = [];
  for (let k = firstIndexOnOrAfter(spec, from); out.length < cap; k++) {
    const d = occurrenceAt(spec, k);
    if (d > end) break;
    out.push(d);
  }
  return out;
}

export function isFinished(spec: RecurrenceSpec, nextRunOn: string): boolean {
  return !!spec.endsOn && nextRunOn > spec.endsOn;
}

const FREQ_WORD: Record<Freq, [string, string]> = {
  daily: ['Daily', 'days'],
  weekly: ['Weekly', 'weeks'],
  monthly: ['Monthly', 'months'],
  yearly: ['Yearly', 'years'],
};

/** "Monthly" / "Every 2 weeks". */
export function describeRecurrence(spec: Pick<RecurrenceSpec, 'freq' | 'interval'>): string {
  const n = Math.max(1, Math.floor(spec.interval ?? 1));
  const [one, many] = FREQ_WORD[spec.freq];
  return n === 1 ? one : `Every ${n} ${many}`;
}
