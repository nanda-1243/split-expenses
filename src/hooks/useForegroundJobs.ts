import { useEffect } from 'react';
import { AppState } from 'react-native';
import { getDb, isDbReady } from '../db/client';
import { runStartupJobs } from '../db/jobs';
import { startNotificationAutoSync, syncScheduledNotifications } from '../features/notifications/service';
import { todayIso } from '../lib/dates';

/**
 * Re-run the idempotent startup jobs (due recurring bills…) whenever the app
 * comes back to the foreground, so a bill due "today" appears without a cold
 * start, even if the app sat in the background across midnight. Then re-plan
 * local notifications, and keep them re-planned (debounced) as data changes.
 *
 * Mount once, in the root layout. Safe before the DB is initialized: work
 * starts as soon as it is.
 */
export function useForegroundJobs() {
  useEffect(() => {
    let cancelled = false;
    let readyTimer: ReturnType<typeof setTimeout> | null = null;
    // First plan once the database is open (web opens asynchronously).
    const whenReady = () => {
      if (cancelled) return;
      if (isDbReady()) void syncScheduledNotifications();
      else readyTimer = setTimeout(whenReady, 500);
    };
    whenReady();

    const stopAutoSync = startNotificationAutoSync();
    let last = AppState.currentState;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active' && last !== 'active' && isDbReady()) {
        runStartupJobs(getDb().db, todayIso());
        void syncScheduledNotifications();
      }
      last = next;
    });
    return () => {
      cancelled = true;
      if (readyTimer) clearTimeout(readyTimer);
      stopAutoSync();
      sub.remove();
    };
  }, []);
}
