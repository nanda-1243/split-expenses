/**
 * JS face of the local `share-intent` Expo module (android/src/main/java/expo/modules/shareintent):
 * text shared to Hisaab from any app via the Android share sheet. Null on iOS, web and Expo Go.
 */
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

export interface SharePayload {
  text: string;
  subject: string | null;
  /** ms since epoch, when Android delivered the share. */
  receivedAt: number;
}

export interface ShareIntentModule {
  /** The share that launched or reached the app before a listener was attached; consumed. */
  getPendingShare(): SharePayload | null;
  addListener(event: 'onShare', listener: (payload: SharePayload) => void): { remove(): void };
}

export const ShareIntent: ShareIntentModule | null = Platform.OS === 'android' ? requireOptionalNativeModule<ShareIntentModule>('ShareIntent') : null;
