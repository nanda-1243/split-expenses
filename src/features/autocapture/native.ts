/**
 * App wiring for notification auto-capture (Android only). The pipeline itself is in ingest.ts.
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { NotificationCapture } from '../../../modules/notification-capture';
import { getDb, isDbReady } from '../../db/client';
import type { AppDB } from '../../db/types';
import { ingestCapturedNotifications, type CaptureIngestResult } from './ingest';

/** True only in an Android build that contains the native module (not iOS, web or Expo Go). */
export const autocaptureAvailable = NotificationCapture !== null;

export function autocapturePermissionGranted(): boolean {
  try {
    return NotificationCapture?.isPermissionGranted() ?? false;
  } catch {
    return false;
  }
}

export function openAutocaptureSettings(): void {
  try {
    NotificationCapture?.openPermissionSettings();
  } catch (e) {
    console.warn('[autocapture] could not open settings', e);
  }
}

export function queuedCaptureCount(): number {
  try {
    return NotificationCapture?.getQueueSize() ?? 0;
  } catch {
    return 0;
  }
}

/** Move captured notifications into the Bills inbox. Safe to call anywhere; no-op without the module. */
export function runAutocapture(db: AppDB): CaptureIngestResult | null {
  if (!NotificationCapture) return null;
  try {
    return ingestCapturedNotifications(db, NotificationCapture);
  } catch (e) {
    console.warn('[autocapture] ingest failed', e);
    return null;
  }
}

/** Mount once (root layout): drains on start and every time the app returns to the foreground. */
export function useAutocapture(): void {
  useEffect(() => {
    if (!NotificationCapture) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const whenReady = () => {
      if (isDbReady()) runAutocapture(getDb().db);
      else timer = setTimeout(whenReady, 500);
    };
    whenReady();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active' && isDbReady()) runAutocapture(getDb().db);
    });
    return () => {
      if (timer) clearTimeout(timer);
      sub.remove();
    };
  }, []);
}
