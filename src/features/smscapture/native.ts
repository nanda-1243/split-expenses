/**
 * App wiring for bank SMS capture (Android Play build only). The pipeline itself is in ingest.ts.
 */
import { useEffect } from 'react';
import { AppState, Linking, PermissionsAndroid, Platform } from 'react-native';
import { SmsCapture } from '../../../modules/sms-capture';
import { getDb, isDbReady } from '../../db/client';
import type { AppDB } from '../../db/types';
import { drainAndIngestSms, runBackfill, type BackfillResult, type SmsIngestResult } from './ingest';

/** True only in an Android build that contains the native module (the Play build). */
export const smsCaptureAvailable = Platform.OS === 'android' && SmsCapture !== null;

export function hasSmsPermission(): boolean {
  try {
    return SmsCapture?.hasPermission() ?? false;
  } catch {
    return false;
  }
}

export type SmsPermissionResult = 'granted' | 'denied' | 'blocked' | 'unavailable';

/** Asks Android for READ_SMS + RECEIVE_SMS. Call only after showing the disclosure. */
export async function requestSmsPermission(): Promise<SmsPermissionResult> {
  if (!smsCaptureAvailable) return 'unavailable';
  const P = PermissionsAndroid.PERMISSIONS;
  const res = await PermissionsAndroid.requestMultiple([P.READ_SMS, P.RECEIVE_SMS]);
  const values = [res[P.READ_SMS], res[P.RECEIVE_SMS]];
  if (values.every((v) => v === PermissionsAndroid.RESULTS.GRANTED)) return 'granted';
  if (values.some((v) => v === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN)) return 'blocked';
  return 'denied';
}

export function openAppSettings(): void {
  void Linking.openSettings();
}

export function queuedSmsCount(): number {
  try {
    return SmsCapture?.getQueueSize() ?? 0;
  } catch {
    return 0;
  }
}

/** Move live-captured SMS into the Bills inbox. Safe anywhere; no-op without the module/permission. */
export function runSmsCapture(db: AppDB): SmsIngestResult | null {
  if (!SmsCapture) return null;
  try {
    return drainAndIngestSms(db, SmsCapture);
  } catch (e) {
    console.warn('[sms-capture] ingest failed', e);
    return null;
  }
}

/** One-time import of the last `days` of bank SMS already on the phone. */
export async function importRecentSms(db: AppDB, days = 90, onProgress?: (scanned: number) => void): Promise<BackfillResult | null> {
  if (!SmsCapture || !hasSmsPermission()) return null;
  return runBackfill(db, SmsCapture, { days, onProgress });
}

/** Mount once (root layout): drains on start and every time the app returns to the foreground. */
export function useSmsCapture(): void {
  useEffect(() => {
    if (!SmsCapture) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const whenReady = () => {
      if (isDbReady()) runSmsCapture(getDb().db);
      else timer = setTimeout(whenReady, 500);
    };
    whenReady();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active' && isDbReady()) runSmsCapture(getDb().db);
    });
    return () => {
      if (timer) clearTimeout(timer);
      sub.remove();
    };
  }, []);
}
