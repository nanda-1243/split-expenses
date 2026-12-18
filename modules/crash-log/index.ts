/**
 * JS face of the local `crash-log` Expo module (android/src/main/java/expo/modules/crashlog).
 * Null on iOS, web and Expo Go; callers must handle that.
 */
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

export interface CrashLogModule {
  /** Append text to the on-device app log (rotated at 512 KB). */
  append(text: string): void;
  /** Crash/exit reports + app log + this process's current logcat, as one text. */
  collect(): Promise<string>;
  /** Same text saved to Downloads/Hisaab; resolves to where it went (or null). */
  exportToDownloads(): Promise<string | null>;
  clear(): void;
}

export const CrashLog: CrashLogModule | null = Platform.OS === 'android' ? requireOptionalNativeModule<CrashLogModule>('CrashLog') : null;
