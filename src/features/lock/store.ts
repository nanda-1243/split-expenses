/**
 * In-app source of truth for lock preferences: a tiny external store over the settings table,
 * so the gate, the Privacy screen and the screen-capture guard update together.
 */
import { useSyncExternalStore } from 'react';
import { getDb, isDbReady } from '../../db/client';
import { DEFAULT_LOCK_PREFS, type LockPrefs } from './logic';
import { loadLockNotice, loadLockPrefs, saveLockNotice, saveLockPrefs } from './prefs';

let cached: LockPrefs | null = null;
let notice: string | null | undefined;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** Current prefs; defaults (lock off) until the database is open. */
export function getLockPrefs(): LockPrefs {
  if (cached) return cached;
  if (!isDbReady()) return DEFAULT_LOCK_PREFS;
  cached = loadLockPrefs(getDb().db);
  return cached;
}

export function setLockPrefs(next: LockPrefs): void {
  saveLockPrefs(getDb().db, next);
  cached = next;
  notify();
}

export function getLockNotice(): string | null {
  if (notice !== undefined) return notice;
  if (!isDbReady()) return null;
  notice = loadLockNotice(getDb().db);
  return notice;
}

export function setLockNotice(next: string | null): void {
  saveLockNotice(getDb().db, next);
  notice = next;
  notify();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useLockPrefs(): LockPrefs {
  return useSyncExternalStore(subscribe, getLockPrefs, getLockPrefs);
}

export function useLockNotice(): string | null {
  return useSyncExternalStore(subscribe, getLockNotice, getLockNotice);
}
