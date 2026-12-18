/**
 * Lock preferences persisted in the device-local settings table (never synced: a lock is a
 * property of this phone, not of the account). Takes the db explicitly so tests can use it.
 */
import { getSetting, setSetting, type DbOrTx } from '../../db/repo/common';
import { LOCK_NOTICE_KEY, LOCK_PREFS_KEY, parseLockPrefs, type LockPrefs } from './logic';

export function loadLockPrefs(db: DbOrTx): LockPrefs {
  return parseLockPrefs(getSetting(db, LOCK_PREFS_KEY));
}

export function saveLockPrefs(db: DbOrTx, prefs: LockPrefs): void {
  setSetting(db, LOCK_PREFS_KEY, JSON.stringify({ enabled: prefs.enabled, timeout: prefs.timeout, hideInRecents: prefs.hideInRecents }));
}

/** A one-off explanation shown on the Privacy screen when the app switched the lock off itself. */
export function loadLockNotice(db: DbOrTx): string | null {
  const v = getSetting(db, LOCK_NOTICE_KEY);
  return v ? v : null;
}

export function saveLockNotice(db: DbOrTx, notice: string | null): void {
  setSetting(db, LOCK_NOTICE_KEY, notice ?? '');
}
