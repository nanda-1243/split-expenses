/**
 * App lock: pure decisions (no React Native imports, so they are unit-tested directly).
 *
 * Threat model: someone picks up an unlocked phone, or glances at the app switcher. The lock
 * is a privacy screen over data that already sits in the OS-encrypted app sandbox; it is not
 * a second encryption layer (see docs/02-architecture.md, "Security and privacy").
 */

export const LOCK_TIMEOUTS = ['immediate', '1m', '5m', '15m'] as const;
export type LockTimeout = (typeof LOCK_TIMEOUTS)[number];

export const LOCK_TIMEOUT_LABELS: Record<LockTimeout, string> = {
  immediate: 'Immediately',
  '1m': 'After 1 minute',
  '5m': 'After 5 minutes',
  '15m': 'After 15 minutes',
};

export interface LockPrefs {
  /** Ask for biometrics / device PIN on cold start and after the timeout. */
  enabled: boolean;
  timeout: LockTimeout;
  /** Block screenshots + hide the app's content in the recent-apps switcher. */
  hideInRecents: boolean;
}

export const DEFAULT_LOCK_PREFS: LockPrefs = { enabled: false, timeout: '1m', hideInRecents: false };

/** Settings-table keys. */
export const LOCK_PREFS_KEY = 'lock_prefs';
/** Set when the app had to switch the lock off by itself (e.g. the phone's screen lock was removed). */
export const LOCK_NOTICE_KEY = 'lock_notice';

export function timeoutMs(t: LockTimeout): number {
  switch (t) {
    case 'immediate':
      return 0;
    case '1m':
      return 60_000;
    case '5m':
      return 5 * 60_000;
    case '15m':
      return 15 * 60_000;
  }
}

/** Tolerant parse: unknown or malformed values fall back to defaults field by field. */
export function parseLockPrefs(raw: string | null | undefined): LockPrefs {
  if (!raw) return { ...DEFAULT_LOCK_PREFS };
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_LOCK_PREFS };
  }
  if (!v || typeof v !== 'object') return { ...DEFAULT_LOCK_PREFS };
  const o = v as Record<string, unknown>;
  return {
    enabled: typeof o.enabled === 'boolean' ? o.enabled : DEFAULT_LOCK_PREFS.enabled,
    timeout: LOCK_TIMEOUTS.includes(o.timeout as LockTimeout) ? (o.timeout as LockTimeout) : DEFAULT_LOCK_PREFS.timeout,
    hideInRecents: typeof o.hideInRecents === 'boolean' ? o.hideInRecents : DEFAULT_LOCK_PREFS.hideInRecents,
  };
}

/** Turning the lock on also turns "hide in recent apps" on (the user can switch it back off). */
export function withLockEnabled(prefs: LockPrefs, enabled: boolean): LockPrefs {
  return enabled ? { ...prefs, enabled: true, hideInRecents: true } : { ...prefs, enabled: false };
}

/**
 * Should the app be locked now?
 * - lock off → never;
 * - lastBackgroundAt null means a cold start (or nothing recorded) → lock;
 * - otherwise lock once the app has been away for at least the timeout ('immediate' = any time).
 * A clock that went backwards (now < lastBackgroundAt) is treated as "timed out": failing closed.
 */
export function shouldLock(lastBackgroundAt: number | null, now: number, timeout: LockTimeout, enabled: boolean): boolean {
  if (!enabled) return false;
  if (lastBackgroundAt === null) return true;
  const away = now - lastBackgroundAt;
  if (away < 0) return true;
  return away >= timeoutMs(timeout);
}

/** What the lock screen does with an authenticateAsync() result. */
export type UnlockAction =
  | { kind: 'unlocked' }
  /** Stay locked; show `message` if any (null for a quiet cancel). */
  | { kind: 'stay_locked'; message: string | null }
  /** The phone can no longer authenticate at all: switch the lock off and say why. */
  | { kind: 'disable_lock'; notice: string };

export type AuthOutcome = { success: true } | { success: false; error: string; warning?: string };

export function unlockAction(result: AuthOutcome): UnlockAction {
  if (result.success) return { kind: 'unlocked' };
  switch (result.error) {
    case 'user_cancel':
    case 'system_cancel':
    case 'app_cancel':
      return { kind: 'stay_locked', message: null };
    case 'lockout':
      return { kind: 'stay_locked', message: 'Too many attempts. Wait a moment, or unlock with your phone’s PIN, pattern or password.' };
    case 'authentication_failed':
      return { kind: 'stay_locked', message: 'That didn’t match. Try again.' };
    case 'user_fallback':
    case 'timeout':
      return { kind: 'stay_locked', message: 'Tap Unlock to try again.' };
    // The phone has no way left to verify the owner (screen lock removed, biometrics and PIN gone).
    // Keeping the lock on would lock the user out of their own data forever.
    case 'not_enrolled':
    case 'passcode_not_set':
    case 'not_available':
      return {
        kind: 'disable_lock',
        notice:
          'App lock was switched off because this phone no longer has a screen lock or fingerprint/face unlock set up. Set one up in your phone’s settings, then turn App lock back on.',
      };
    default:
      return { kind: 'stay_locked', message: 'Couldn’t verify it’s you. Tap Unlock to try again.' };
  }
}

/** Lock availability from the device's enrolled security level (expo-local-authentication SecurityLevel). */
export type LockAvailability = { canLock: true; method: 'biometric' | 'device_credential' } | { canLock: false; reason: string };

export function lockAvailability(enrolledLevel: number, hasHardware: boolean, isEnrolled: boolean): LockAvailability {
  // SecurityLevel: 0 NONE, 1 SECRET (PIN/pattern/password), 2 BIOMETRIC_WEAK, 3 BIOMETRIC_STRONG.
  if (hasHardware && isEnrolled) return { canLock: true, method: 'biometric' };
  if (enrolledLevel >= 1) return { canLock: true, method: 'device_credential' };
  return {
    canLock: false,
    reason: 'Set up a screen lock (PIN, pattern, password, fingerprint or face) in your phone’s settings first. Hisaab uses it to unlock.',
  };
}
