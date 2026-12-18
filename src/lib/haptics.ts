import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

/**
 * Small, consistent haptic vocabulary. No-ops on web, and never throws (some devices have no
 * vibrator or haptics are disabled system-wide).
 */
const enabled = Platform.OS === 'ios' || Platform.OS === 'android';

/** A choice changed: chip, toggle, segment. */
export function hapticSelection(): void {
  if (enabled) Haptics.selectionAsync().catch(() => {});
}

/** Something was saved or settled. */
export function hapticSuccess(): void {
  if (enabled) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

/** A save was refused (validation). */
export function hapticWarning(): void {
  if (enabled) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
}

/** A light tap for primary actions (the add button). */
export function hapticTap(): void {
  if (enabled) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}
