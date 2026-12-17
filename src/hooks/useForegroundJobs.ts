import { useEffect } from 'react';
import { AppState } from 'react-native';
import { getDb, isDbReady } from '../db/client';
import { runStartupJobs } from '../db/jobs';
import { todayIso } from '../lib/dates';

/**
 * Re-run the idempotent startup jobs (due recurring bills…) whenever the app
 * comes back to the foreground, so a bill due "today" appears without a cold
 * start, even if the app sat in the background across midnight.
 * Mount once, in the root layout, after the DB is initialized.
 */
export function useForegroundJobs() {
  useEffect(() => {
    let last = AppState.currentState;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active' && last !== 'active' && isDbReady()) runStartupJobs(getDb().db, todayIso());
      last = next;
    });
    return () => sub.remove();
  }, []);
}
