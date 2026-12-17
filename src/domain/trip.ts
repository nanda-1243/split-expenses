/**
 * Trip helpers: date ranges, day-wise totals and the trip checklist.
 * Pure date math on 'YYYY-MM-DD' strings in UTC (no timezone drift).
 */
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Strict YYYY-MM-DD check that also rejects impossible dates (2026-02-30). */
export function isIsoDate(s: string | null | undefined): s is string {
  if (!s || !ISO_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Max days a gap-filled range expands to (guards against typo'd years). */
export const MAX_RANGE_DAYS = 366;

/** Every date from startOn to endOn inclusive. Empty when invalid or reversed. */
export function tripDays(startOn: string, endOn: string): string[] {
  if (!isIsoDate(startOn) || !isIsoDate(endOn) || startOn > endOn) return [];
  const out: string[] = [];
  for (let d = startOn; d <= endOn && out.length < MAX_RANGE_DAYS; d = addDays(d, 1)) out.push(d);
  return out;
}

export type TripDatesError = 'INVALID_START' | 'INVALID_END' | 'END_BEFORE_START' | 'END_WITHOUT_START' | 'TOO_LONG';

/** Validate optional trip dates as typed by the user. Both empty is valid (no dates). */
export function validateTripDates(startOn: string | null | undefined, endOn: string | null | undefined): TripDatesError | null {
  const s = startOn?.trim() || null;
  const e = endOn?.trim() || null;
  if (!s && !e) return null;
  if (!s) return 'END_WITHOUT_START';
  if (!isIsoDate(s)) return 'INVALID_START';
  if (e === null) return null;
  if (!isIsoDate(e)) return 'INVALID_END';
  if (e < s) return 'END_BEFORE_START';
  if (addDays(s, MAX_RANGE_DAYS - 1) < e) return 'TOO_LONG';
  return null;
}

export const TRIP_DATES_ERROR_TEXT: Record<TripDatesError, string> = {
  INVALID_START: 'Start date should look like 2026-12-24.',
  INVALID_END: 'End date should look like 2026-12-31.',
  END_BEFORE_START: 'The trip can’t end before it starts.',
  END_WITHOUT_START: 'Add a start date too.',
  TOO_LONG: 'Trips can be at most a year long.',
};

export type DayRange = { kind: 'trip' | 'all' | 'custom'; from?: string | null; to?: string | null };
export interface DayTotal {
  date: string;
  amountMinor: number;
}

/**
 * Totals per day. 'trip' and 'custom' are gap-filled over [from, to] (days
 * with no spend show 0, so you see the quiet days); 'all' is sparse, only
 * days with spend, oldest first. Rows outside the range are ignored.
 */
export function dayWiseTotals(rows: { spentOn: string; amountMinor: number }[], range: DayRange): DayTotal[] {
  const byDay = new Map<string, number>();
  for (const r of rows) byDay.set(r.spentOn, (byDay.get(r.spentOn) ?? 0) + r.amountMinor);
  if (range.kind === 'all') {
    return [...byDay.entries()]
      .filter(([, v]) => v !== 0)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([date, amountMinor]) => ({ date, amountMinor }));
  }
  if (!range.from || !range.to) return [];
  return tripDays(range.from, range.to).map((date) => ({ date, amountMinor: byDay.get(date) ?? 0 }));
}

export interface ChecklistItem {
  id: string;
  label: string;
}

export const DEFAULT_TRIP_CHECKLIST: readonly ChecklistItem[] = [
  { id: 'members', label: 'Add everyone to the group' },
  { id: 'budget', label: 'Agree on a shared budget' },
  { id: 'tickets', label: 'Tickets booked' },
  { id: 'stay', label: 'Stay confirmed' },
  { id: 'ids', label: 'IDs and documents packed' },
  { id: 'upi', label: 'Everyone’s UPI ID saved for quick settle-up' },
  { id: 'emergency', label: 'Share emergency contacts' },
  { id: 'settle', label: 'Settle up after the trip' },
] as const;

export const checklistKey = (groupId: string) => `trip_checklist:${groupId}`;

/** Parse the stored checklist JSON; a corrupt value starts fresh rather than crashing the screen. */
export function parseChecklist(raw: string | null | undefined): Set<string> {
  if (!raw) return new Set();
  try {
    const parsed: unknown = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}
