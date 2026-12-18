/**
 * The daily background task body. IMPORT THIS MODULE AT APP START (root layout): TaskManager
 * requires defineTask() to run in the global scope of the bundle, because when the OS wakes the app
 * headlessly no React component is mounted.
 *
 * What it does, roughly twice a day when the OS allows it:
 *   1. open the local database (native: synchronous, no web init path involved),
 *   2. materialize due repeating bills/income (idempotent),
 *   3. re-plan local notifications ("Rent due tomorrow", nudges, weekly summary, budgets).
 * Nothing is sent anywhere; no network is used.
 */
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { getDb } from '../../db/client';
import { runStartupJobs } from '../../db/jobs';
import { todayIso } from '../../lib/dates';
import { runAutocapture } from '../autocapture/native';
import { runSmsCapture } from '../smscapture/native';
import { DAILY_TASK } from './backgroundRegistration';
import { syncScheduledNotifications } from './service';

if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(DAILY_TASK)) {
  TaskManager.defineTask(DAILY_TASK, async () => {
    try {
      const { db } = getDb(); // first open also runs startup jobs; running them again is a no-op
      runStartupJobs(db, todayIso());
      runAutocapture(db); // drain captured payment notifications into the Bills inbox (Android)
      runSmsCapture(db); // drain bank SMS received while the app was closed (Play build)
      await syncScheduledNotifications();
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch (e) {
      console.warn('[background] daily task failed', e);
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}
