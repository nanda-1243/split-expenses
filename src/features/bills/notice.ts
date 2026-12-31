/**
 * The last thing done in the Bills inbox, with its Undo. Kept outside the screen, because a message can
 * also be linked on the page that lists other entries, and its Undo shows when that page closes.
 */
import { useSyncExternalStore } from 'react';
import { billPayments } from '../../db/repo/draftMatch';
import type { AppDB } from '../../db/types';
import { formatMoney } from '../../domain/money';

export interface Notice {
  text: string;
  /** Messages that Undo puts back in the inbox. */
  undo?: readonly string[];
  /** The bill it was about, when there is more to see: a part of it is still open. */
  bill?: { id: string; title: string };
}

let current: Notice | null = null;
const listeners = new Set<() => void>();

export function say(next: Notice | null): void {
  current = next;
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const useNotice = (): Notice | null => useSyncExternalStore(subscribe, () => current, () => current);

/** After linking: what happened, and what the bill still has open. */
export function sayLinked(db: AppDB, me: string, ids: readonly string[], entry: { id: string; title: string }): void {
  const left = billPayments(db, me, entry.id)?.openMinor ?? 0;
  const linked = `Linked ${ids.length > 1 ? `${ids.length} payments ` : ''}to ${entry.title}`;
  say({ text: left ? `${linked}. ${formatMoney(left, 'INR')} of it is still open.` : linked, undo: ids, ...(left ? { bill: entry } : {}) });
}
