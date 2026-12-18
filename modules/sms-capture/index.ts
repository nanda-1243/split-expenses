/**
 * JS face of the local Expo module that reads bank/UPI transaction SMS on Android (see
 * android/src/main/java/expo/modules/smscapture). Only in the Play build: null on iOS, web,
 * Expo Go and the standard sideload APK, so every caller must handle `null`.
 */
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

/** One transaction SMS as the native side hands it over. */
export interface RawCapturedSms {
  /** DLT sender header, e.g. "AX-HDFCBK". */
  sender: string;
  /** Full text; multipart messages already joined. */
  body: string;
  /** When the phone received it, ms since epoch. */
  receivedAt: number;
}

export interface SmsCaptureModule {
  /** READ_SMS and RECEIVE_SMS both granted. */
  hasPermission(): boolean;
  /** Messages received since the last drain (oldest first); empties the queue (max 300 kept). */
  drainQueue(): RawCapturedSms[];
  getQueueSize(): number;
  /** Transaction SMS already in the inbox since `sinceMs`, oldest first, at most `limit` (≤ 2000). */
  readInbox(sinceMs: number, limit: number): Promise<RawCapturedSms[]>;
}

export const SmsCapture: SmsCaptureModule | null =
  Platform.OS === 'android' ? requireOptionalNativeModule<SmsCaptureModule>('HisaabSmsCapture') : null;
