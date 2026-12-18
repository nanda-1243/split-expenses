/**
 * Live exchange rate for an editor: reads the local cache reactively and, when the cache has
 * nothing fresh enough, fetches once per (from, to, date) in the background. A failed fetch is
 * not retried automatically (the user can tap Retry or type a rate), so offline editors stay calm.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { getDb } from '../../db/client';
import { getRate, lastKnownRate, type FxLookup } from '../../db/repo/fx';
import { useDbQuery } from '../../hooks/useDbQuery';
import { todayIso } from '../../lib/dates';
import { ensureRate, needsFetch } from '../../lib/fx';

type Status = { state: 'idle' | 'loading' | 'failed'; error?: string };
const statuses = new Map<string, Status>();
const listeners = new Set<() => void>();
const IDLE: Status = { state: 'idle' };

function setStatus(key: string, s: Status) {
  statuses.set(key, s);
  for (const l of listeners) l();
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Fetch (deduplicated) the rate for one key. Safe to call repeatedly. */
export function requestRate(from: string, to: string, onDate: string, force = false) {
  const key = `${from}>${to}@${onDate}`;
  const cur = statuses.get(key)?.state;
  if (cur === 'loading' || (cur === 'failed' && !force)) return;
  setStatus(key, { state: 'loading' });
  ensureRate(getDb().db, from, to, onDate, todayIso()).then(
    (r) => setStatus(key, r.rate === null ? { state: 'failed', error: r.error } : IDLE),
    (e: unknown) => setStatus(key, { state: 'failed', error: String(e) }),
  );
}

export interface FxRateState {
  lookup: FxLookup;
  status: Status['state'];
  error?: string;
  /** Best known rate at any age, for prefilling a manual rate (only when lookup has none). */
  lastKnown: FxLookup | null;
  retry: () => void;
}

export function useFxRate(from: string, to: string, onDate: string): FxRateState {
  const key = `${from}>${to}@${onDate}`;
  const { lookup, lastKnown } = useDbQuery(
    (db) => {
      const l = getRate(db, from, to, onDate);
      return { lookup: l, lastKnown: l.rate === null ? lastKnownRate(db, from, to, onDate) : null };
    },
    [from, to, onDate],
  );
  const status = useSyncExternalStore(subscribe, () => statuses.get(key) ?? IDLE, () => IDLE);
  const stale = from !== to && needsFetch(lookup, onDate);
  useEffect(() => {
    if (stale) requestRate(from, to, onDate);
  }, [stale, from, to, onDate]);
  return { lookup, status: status.state, error: status.error, lastKnown, retry: () => requestRate(from, to, onDate, true) };
}
