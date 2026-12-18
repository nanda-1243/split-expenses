/**
 * Android share sheet → Hisaab. Mount once in the root layout. When the app is launched by a
 * share (or receives one while running), the text is turned into a Bills inbox draft and the
 * user lands on /shared to review it. Waits until the database is open AND the navigator exists
 * (cold start, onboarding, app lock), so navigation never happens too early. No-op off Android.
 */
import { router, useRootNavigationState } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { ShareIntent, type SharePayload } from '../../../modules/share-intent';
import { getDb } from '../../db/client';
import { todayIso } from '../../lib/dates';
import { ingestShared } from './ingest';
import { setLastShare } from './lastShare';

function handle(payload: SharePayload): void {
  try {
    const result = ingestShared(getDb().db, payload, todayIso());
    setLastShare(payload, result);
    const params: Record<string, string> = { status: result.status };
    if (result.draftId) params.draft = result.draftId;
    router.push({ pathname: '/shared', params });
  } catch (e) {
    console.error('[share] could not process shared text', e);
  }
}

export function useShareIntent(dbReady: boolean): void {
  const nav = useRootNavigationState();
  const navReady = !!nav?.key;
  useEffect(() => {
    const mod = ShareIntent;
    if (!mod || !dbReady || !navReady) return;
    const drain = () => {
      const pending = mod.getPendingShare();
      if (pending?.text) handle(pending);
    };
    drain(); // the share that launched the app (cold start)
    const sub = mod.addListener('onShare', (p) => {
      if (p?.text) handle(p);
    });
    // Safety net: a share that arrived while no listener was attached waits as "pending".
    const app = AppState.addEventListener('change', (s) => {
      if (s === 'active') drain();
    });
    return () => {
      sub.remove();
      app.remove();
    };
  }, [dbReady, navReady]);
}
