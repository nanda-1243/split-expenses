/**
 * The order of a group's expenses and payments: by date, by amount, or the order the members dragged
 * them into. Pure, and it only ever returns the same items in another order.
 */
export type SortBy = 'newest' | 'oldest' | 'amount' | 'custom';

export interface Sortable {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM, when someone gave it one. */
  time?: string | null;
  createdAt: string;
  /** In one currency for all items, signed: a discount sorts below every bill. */
  value: number;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/**
 * When it happened, then when it was entered. Without a time it counts as before the timed ones of its
 * day, as in listExpenses. The id makes it the same on every phone.
 */
const byTime = (a: Sortable, b: Sortable) => cmp(a.date, b.date) || cmp(a.time ?? '', b.time ?? '') || cmp(a.createdAt, b.createdAt) || cmp(a.id, b.id);

export function sortEntries<T extends Sortable>(items: readonly T[], by: SortBy, saved: readonly string[] | null): T[] {
  if (by === 'custom' && saved) return applyOrder(items, saved);
  const newest = [...items].sort((a, b) => byTime(b, a));
  if (by === 'oldest') return newest.reverse();
  return by === 'amount' ? newest.sort((a, b) => b.value - a.value) : newest;
}

/**
 * `items` in the saved order. Ids that are gone are skipped. An item the order doesn't know (added
 * later, or by a friend who hadn't seen the order) goes where its date fits best: the place that leaves
 * the fewest entries on the wrong side of it. In a list that runs newest first, today's bill lands on
 * top and a late bill from the 22nd lands among the 22nd's; in one that runs oldest first, at the end.
 */
export function applyOrder<T extends Sortable>(items: readonly T[], saved: readonly string[]): T[] {
  const left = new Map(items.map((x) => [x.id, x]));
  const list: T[] = [];
  for (const id of saved) {
    const x = left.get(id);
    if (x && left.delete(id)) list.push(x);
  }
  let up = 0;
  for (let i = 1; i < list.length; i++) up += byTime(list[i], list[i - 1]) > 0 ? 1 : -1;
  const oldestFirst = up > 0;
  for (const x of [...left.values()].sort(byTime)) {
    // Moving the slot down past an entry: +1 if that entry belongs below x, -1 if it belongs above.
    let cost = 0;
    let best = 0;
    let slot = 0;
    list.forEach((other, i) => {
      cost += byTime(other, x) > 0 === oldestFirst ? 1 : -1;
      if (cost < best || (oldestFirst && cost === best)) {
        best = cost;
        slot = i + 1;
      }
    });
    list.splice(slot, 0, x);
  }
  return list;
}

/** `list` with the item at `from` moved to `to`. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(Math.max(0, Math.min(to, list.length - 1)), 0, ...next.splice(from, 1));
  return next;
}
