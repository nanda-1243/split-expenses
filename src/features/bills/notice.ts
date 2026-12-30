/**
 * The last thing done in the Bills inbox, with its Undo. Kept outside the screen, because a message can
 * also be linked on the page that lists other entries, and its Undo shows when that page closes.
 */
import { useSyncExternalStore } from 'react';

export interface Notice {
  text: string;
  /** Messages that Undo puts back in the inbox. */
  undo?: readonly string[];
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
