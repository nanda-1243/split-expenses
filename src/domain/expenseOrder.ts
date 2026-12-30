/** The order a group's expenses and payments are listed in. Pure, and it only ever returns the same items. */
export type SortBy = 'newest' | 'oldest' | 'amount';

/** When an entry happened, and what settles a tie. */
export interface Moment {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM, when someone gave it one. */
  time?: string | null;
  createdAt: string;
}

export interface Sortable extends Moment {
  /** In one currency for all items, signed: a discount sorts below every bill. */
  value: number;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** Which of two entries with the same date and time comes first. The id makes it the same on every phone. */
export const byEntry = (a: Moment, b: Moment) => cmp(a.createdAt, b.createdAt) || cmp(a.id, b.id);
/** When it happened, then when it was entered. Without a time it counts as before the timed ones of its day, as in listExpenses. */
export const byTime = (a: Moment, b: Moment) => cmp(a.date, b.date) || cmp(a.time ?? '', b.time ?? '') || byEntry(a, b);

export function sortEntries<T extends Sortable>(items: readonly T[], by: SortBy): T[] {
  const newest = [...items].sort((a, b) => byTime(b, a));
  if (by === 'oldest') return newest.reverse();
  return by === 'amount' ? newest.sort((a, b) => b.value - a.value) : newest;
}
