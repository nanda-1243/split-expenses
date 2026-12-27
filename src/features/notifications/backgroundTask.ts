/**
 * The daily background task body. IMPORT THIS MODULE AT APP START (root layout): TaskManager
 * requires defineTask() to run in the global scope of the bundle, because when the OS wakes the app
 * headlessly no React component is mounted.
 *
 * What it does, when the OS allows it (about every 15 minutes at best while signed in to sync,
 * roughly twice a day otherwise):
 *   1. open the local database (native: synchronous, no web init path involved),
 *   2. materialize due repeating bills/income (idempotent),
 *   3. re-plan local notifications ("Rent due tomorrow", nudges, weekly summary, budgets).
 *   4. signed in only: sync, and tell the user what friends added or changed.
 * Signed out, nothing is sent anywhere and no network is used.
 *
 * The push task does step 4 alone, when a friend's phone reports a change (push.ts).
 */
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { getDb } from '../../db/client';
import { runStartupJobs } from '../../db/jobs';
import { todayIso } from '../../lib/dates';
import { runAutocapture } from '../autocapture/native';
import { runSmsCapture } from '../smscapture/native';
import { syncInBackground } from '../../sync/auth';
import { DAILY_TASK } from './backgroundRegistration';
import { PUSH_TASK } from './push';
import { postChangeNotifications, postMessageNotifications, syncScheduledNotifications } from './service';

/** Fetch friends' changes and raise their notifications. Quietly does nothing when signed out. */
async function syncAndNotify(): Promise<void> {
  if (!(await syncInBackground())) return;
  await postChangeNotifications();
  await postMessageNotifications();
}

if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(PUSH_TASK)) {
  TaskManager.defineTask(PUSH_TASK, async () => {
    try {
      await syncAndNotify();
    } catch (e) {
      console.warn('[background] push task failed', e);
    }
  });
}

if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(DAILY_TASK)) {
  TaskManager.defineTask(DAILY_TASK, async () => {
    try {
      const { db } = getDb(); // first open also runs startup jobs; running them again is a no-op
      runStartupJobs(db, todayIso());
      runAutocapture(db); // drain captured payment notifications into the Bills inbox (Android)
      runSmsCapture(db); // drain bank SMS received while the app was closed (Play build)
      await syncScheduledNotifications();
      await syncAndNotify();
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch (e) {
      console.warn('[background] daily task failed', e);
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}
