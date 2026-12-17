import { materializeDue } from './repo/recurring';
import type { AppDB } from './types';

/**
 * Background-ish jobs run on app start and whenever the app returns to the
 * foreground. Every job is idempotent, and a failure is logged, never thrown:
 * a bad recurring template must not stop the app from opening.
 */
export function runStartupJobs(db: AppDB, today: string): { recurringCreated: number } {
  let recurringCreated = 0;
  try {
    recurringCreated = materializeDue(db, today);
  } catch (e) {
    console.warn('[jobs] recurring materialization failed', e);
  }
  return { recurringCreated };
}
