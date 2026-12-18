/**
 * Wraps the root navigator. With the lock on it:
 * - on cold start renders ONLY the lock screen (the navigator mounts after the first unlock);
 * - when the app returns after the timeout, covers the still-mounted navigator with an opaque
 *   lock screen and hides it from screen readers (navigation state survives);
 * - while the app is inactive/backgrounded shows a privacy cover, so the OS app-switcher snapshot
 *   and the moment before the lock decision never show data.
 * No-op on web, and the tree shape never changes when the lock is toggled (no navigator remount).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform, View, type AppStateStatus } from 'react-native';
import { authenticate, setHideInRecents } from './device';
import { shouldLock, unlockAction, withLockEnabled } from './logic';
import { LockScreen, PrivacyCover } from './LockScreen';
import { getLockPrefs, setLockNotice, setLockPrefs, useLockPrefs } from './store';

export function AppLockGate({ children }: { children: ReactNode }) {
  return Platform.OS === 'web' ? <>{children}</> : <NativeLockGate>{children}</NativeLockGate>;
}

function NativeLockGate({ children }: { children: ReactNode }) {
  const prefs = useLockPrefs();
  // Cold start: locked iff the lock is on. getLockPrefs() reads the settings table directly.
  const [locked, setLocked] = useState(() => getLockPrefs().enabled);
  const [unlockedOnce, setUnlockedOnce] = useState(() => !getLockPrefs().enabled);
  const [covered, setCovered] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const lastBackgroundAt = useRef<number | null>(null);
  const authInFlight = useRef(false);
  const autoPrompted = useRef(false);
  const prefsRef = useRef(prefs);
  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);

  const effectiveLocked = locked && prefs.enabled;

  const unlock = useCallback(async () => {
    if (authInFlight.current) return;
    authInFlight.current = true;
    setBusy(true);
    const result = await authenticate();
    authInFlight.current = false;
    setBusy(false);
    const action = unlockAction(result);
    if (action.kind === 'unlocked') {
      setMessage(null);
      setLocked(false);
      setUnlockedOnce(true);
    } else if (action.kind === 'stay_locked') {
      setMessage(action.message);
    } else {
      // Never lock anyone out of their own data: switch the lock off and explain why.
      setLockPrefs(withLockEnabled(prefsRef.current, false));
      setLockNotice(action.notice);
      setMessage(null);
      setLocked(false);
      setUnlockedOnce(true);
    }
  }, []);

  // Background / foreground transitions.
  useEffect(() => {
    const onChange = (next: AppStateStatus) => {
      const p = prefsRef.current;
      if (next === 'background' || next === 'inactive') {
        // The biometric / PIN prompt itself can background the app on some Android phones:
        // don't let our own prompt start the lock timer.
        if (next === 'background' && !authInFlight.current) lastBackgroundAt.current = Date.now();
        if (p.enabled || p.hideInRecents) setCovered(true);
        return;
      }
      if (next === 'active') {
        const left = lastBackgroundAt.current;
        lastBackgroundAt.current = null;
        if (left !== null && !authInFlight.current && shouldLock(left, Date.now(), p.timeout, p.enabled)) {
          autoPrompted.current = false;
          setMessage(null);
          setLocked(true);
        }
        setCovered(false);
      }
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, []);

  // Prompt once automatically each time the lock screen appears; afterwards the user taps Unlock.
  useEffect(() => {
    if (!effectiveLocked) {
      autoPrompted.current = false;
      return;
    }
    if (autoPrompted.current || AppState.currentState !== 'active') return;
    autoPrompted.current = true;
    void unlock();
  }, [effectiveLocked, unlock]);

  // Screenshot / recents protection follows the preference (and is lifted when switched off).
  useEffect(() => {
    void setHideInRecents(prefs.hideInRecents);
  }, [prefs.hideInRecents]);

  const showChildren = unlockedOnce || !prefs.enabled;
  const hidden = effectiveLocked || covered;
  return (
    <View style={{ flex: 1 }}>
      {showChildren ? (
        <View style={{ flex: 1 }} importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={hidden}>
          {children}
        </View>
      ) : null}
      {effectiveLocked ? <LockScreen busy={busy} message={message} onUnlock={() => void unlock()} /> : covered ? <PrivacyCover /> : null}
    </View>
  );
}
