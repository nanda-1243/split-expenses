import { useMemo, useSyncExternalStore } from 'react';
import { getDb } from '../db/client';
import { dbVersion, subscribeChanges } from '../db/events';
import type { AppDB } from '../db/types';

const subscribe = (onChange: () => void) => subscribeChanges(() => onChange());

/**
 * Run a synchronous loader against the local DB and re-run it whenever any
 * repository write (or, in M2, a sync pull) bumps the change counter.
 * useSyncExternalStore makes the counter tear-free under concurrent rendering;
 * the loader itself is a plain memoized computation (local reads take well
 * under a few ms, so there's no cache layer and never stale data).
 */
export function useDbQuery<T>(loader: (db: AppDB, me: string) => T, deps: readonly unknown[] = []): T {
  const version = useSyncExternalStore(subscribe, dbVersion, dbVersion);
  // Callers pass primitives (ids, dates); a serialized key gives useMemo a
  // literal dependency list.
  const depsKey = JSON.stringify(deps);
  return useMemo(
    () => {
      const { db, me } = getDb();
      return loader(db, me);
    },
    // `loader` is intentionally excluded: it is a new closure every render, and
    // its inputs are exactly what callers pass in `deps`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version, depsKey],
  );
}
