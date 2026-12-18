import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCK_PREFS,
  LOCK_PREFS_KEY,
  lockAvailability,
  parseLockPrefs,
  shouldLock,
  timeoutMs,
  unlockAction,
  withLockEnabled,
} from '../src/features/lock/logic';
import { loadLockNotice, loadLockPrefs, saveLockNotice, saveLockPrefs } from '../src/features/lock/prefs';
import { getSetting, setSetting } from '../src/db/repo/common';
import { makeDb } from './helpers';

const T0 = 1_766_000_000_000;

describe('shouldLock', () => {
  it('never locks when the lock is off', () => {
    expect(shouldLock(null, T0, 'immediate', false)).toBe(false);
    expect(shouldLock(T0 - 3_600_000, T0, 'immediate', false)).toBe(false);
  });

  it('locks on cold start (nothing recorded)', () => {
    expect(shouldLock(null, T0, '15m', true)).toBe(true);
  });

  it('immediate: any time away locks', () => {
    expect(shouldLock(T0, T0, 'immediate', true)).toBe(true);
    expect(shouldLock(T0 - 1, T0, 'immediate', true)).toBe(true);
  });

  it('timed: locks at the boundary, not before', () => {
    for (const t of ['1m', '5m', '15m'] as const) {
      const ms = timeoutMs(t);
      expect(shouldLock(T0 - ms + 1, T0, t, true)).toBe(false);
      expect(shouldLock(T0 - ms, T0, t, true)).toBe(true);
      expect(shouldLock(T0 - ms - 10_000, T0, t, true)).toBe(true);
    }
  });

  it('fails closed when the clock went backwards', () => {
    expect(shouldLock(T0 + 60_000, T0, '15m', true)).toBe(true);
  });
});

describe('prefs parsing', () => {
  it('defaults: lock off, 1 minute, not hidden', () => {
    expect(parseLockPrefs(undefined)).toEqual(DEFAULT_LOCK_PREFS);
    expect(DEFAULT_LOCK_PREFS).toEqual({ enabled: false, timeout: '1m', hideInRecents: false });
  });

  it('tolerates malformed and partial values field by field', () => {
    expect(parseLockPrefs('not json')).toEqual(DEFAULT_LOCK_PREFS);
    expect(parseLockPrefs('42')).toEqual(DEFAULT_LOCK_PREFS);
    expect(parseLockPrefs('{"enabled":true,"timeout":"2h","hideInRecents":"yes"}')).toEqual({ enabled: true, timeout: '1m', hideInRecents: false });
    expect(parseLockPrefs('{"timeout":"15m"}')).toEqual({ enabled: false, timeout: '15m', hideInRecents: false });
  });

  it('turning the lock on also hides from recents; turning it off keeps that choice', () => {
    const on = withLockEnabled(DEFAULT_LOCK_PREFS, true);
    expect(on).toEqual({ enabled: true, timeout: '1m', hideInRecents: true });
    const userTurnedHideOff = { ...on, hideInRecents: false };
    expect(withLockEnabled(userTurnedHideOff, false)).toEqual({ enabled: false, timeout: '1m', hideInRecents: false });
    expect(withLockEnabled(on, false)).toEqual({ enabled: false, timeout: '1m', hideInRecents: true });
  });
});

describe('persistence (settings table)', () => {
  it('round-trips prefs and notice; never synced (plain setting)', () => {
    const { db } = makeDb();
    expect(loadLockPrefs(db)).toEqual(DEFAULT_LOCK_PREFS);
    saveLockPrefs(db, { enabled: true, timeout: '5m', hideInRecents: true });
    expect(loadLockPrefs(db)).toEqual({ enabled: true, timeout: '5m', hideInRecents: true });
    expect(JSON.parse(getSetting(db, LOCK_PREFS_KEY)!)).toEqual({ enabled: true, timeout: '5m', hideInRecents: true });

    expect(loadLockNotice(db)).toBeNull();
    saveLockNotice(db, 'switched off');
    expect(loadLockNotice(db)).toBe('switched off');
    saveLockNotice(db, null);
    expect(loadLockNotice(db)).toBeNull();
  });

  it('a corrupted stored value falls back to the lock being off (never an unopenable app)', () => {
    const { db } = makeDb();
    setSetting(db, LOCK_PREFS_KEY, '{broken');
    expect(loadLockPrefs(db).enabled).toBe(false);
  });
});

describe('unlockAction', () => {
  it('success unlocks', () => {
    expect(unlockAction({ success: true })).toEqual({ kind: 'unlocked' });
  });

  it('cancels stay locked quietly', () => {
    for (const error of ['user_cancel', 'system_cancel', 'app_cancel']) {
      expect(unlockAction({ success: false, error })).toEqual({ kind: 'stay_locked', message: null });
    }
  });

  it('failures and lockout stay locked with guidance', () => {
    for (const error of ['authentication_failed', 'lockout', 'user_fallback', 'timeout', 'unknown', 'something_new']) {
      const a = unlockAction({ success: false, error });
      expect(a.kind).toBe('stay_locked');
      expect(a.kind === 'stay_locked' && a.message).toBeTruthy();
    }
    const lockout = unlockAction({ success: false, error: 'lockout' });
    expect(lockout.kind === 'stay_locked' && lockout.message).toMatch(/PIN/);
  });

  it('no way left to authenticate switches the lock off with a notice (no permanent lock-out)', () => {
    for (const error of ['not_enrolled', 'passcode_not_set', 'not_available']) {
      const a = unlockAction({ success: false, error });
      expect(a.kind).toBe('disable_lock');
      expect(a.kind === 'disable_lock' && a.notice).toMatch(/switched off/);
    }
  });
});

describe('lockAvailability', () => {
  it('biometrics enrolled', () => {
    expect(lockAvailability(3, true, true)).toEqual({ canLock: true, method: 'biometric' });
  });
  it('PIN/pattern only still works (device credential)', () => {
    expect(lockAvailability(1, false, false)).toEqual({ canLock: true, method: 'device_credential' });
    expect(lockAvailability(1, true, false)).toEqual({ canLock: true, method: 'device_credential' });
  });
  it('no screen lock at all: explain how to set one up', () => {
    const a = lockAvailability(0, true, false);
    expect(a.canLock).toBe(false);
    expect(!a.canLock && a.reason).toMatch(/screen lock/);
  });
});
