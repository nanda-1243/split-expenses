/** Thin wrappers over the native modules; every failure becomes a value, never a throw. */
import * as LocalAuthentication from 'expo-local-authentication';
import * as ScreenCapture from 'expo-screen-capture';
import { Platform } from 'react-native';
import { lockAvailability, type AuthOutcome, type LockAvailability } from './logic';

export async function checkLockAvailability(): Promise<LockAvailability> {
  if (Platform.OS === 'web') return { canLock: false, reason: 'App lock is available in the Android and iOS app.' };
  try {
    const [hasHardware, isEnrolled, level] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.getEnrolledLevelAsync(),
    ]);
    return lockAvailability(level, hasHardware, isEnrolled);
  } catch {
    return { canLock: false, reason: 'This phone didn’t report a usable screen lock.' };
  }
}

export async function authenticate(promptMessage = 'Unlock Hisaab'): Promise<AuthOutcome> {
  try {
    const r = await LocalAuthentication.authenticateAsync({
      promptMessage,
      cancelLabel: 'Cancel',
      // Allow the phone's PIN / pattern / password, so losing biometrics never locks anyone out.
      disableDeviceFallback: false,
    });
    return r.success ? { success: true } : { success: false, error: r.error, warning: r.warning };
  } catch {
    return { success: false, error: 'unknown' };
  }
}

const CAPTURE_KEY = 'hisaab-privacy';

/** FLAG_SECURE on Android (blank in recents, no screenshots); recording block + switcher blur on iOS. */
export async function setHideInRecents(on: boolean): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    if (on) {
      await ScreenCapture.preventScreenCaptureAsync(CAPTURE_KEY);
      if (Platform.OS === 'ios') await ScreenCapture.enableAppSwitcherProtectionAsync(0.9);
    } else {
      await ScreenCapture.allowScreenCaptureAsync(CAPTURE_KEY);
      if (Platform.OS === 'ios') await ScreenCapture.disableAppSwitcherProtectionAsync();
    }
  } catch {
    // Best effort: the in-app privacy cover still hides content while the app is inactive.
  }
}
