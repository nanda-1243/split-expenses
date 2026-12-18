/**
 * JS face of the local Expo module that reads payment notifications on Android (see
 * android/src/main/java/expo/modules/notificationcapture). Null on iOS, web and Expo Go, where the
 * native code does not exist, so every caller must handle `null`.
 */
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

/** One captured notification, exactly as the native queue stores it. */
export interface RawCapturedNotification {
  package: string;
  title: string;
  text: string;
  bigText: string;
  /** StatusBarNotification.postTime, ms since epoch. */
  postedAt: number;
}

export interface NotificationCaptureModule {
  /** Whether the user granted "Notification access" to Hisaab. */
  isPermissionGranted(): boolean;
  /** Opens the system "Notification access" screen. */
  openPermissionSettings(): boolean;
  /** Returns every queued notification (oldest first) and empties the queue (max 200 kept). */
  drainQueue(): RawCapturedNotification[];
  getQueueSize(): number;
  getSupportedPackages(): string[];
}

export const NotificationCapture: NotificationCaptureModule | null =
  Platform.OS === 'android' ? requireOptionalNativeModule<NotificationCaptureModule>('HisaabNotificationCapture') : null;
