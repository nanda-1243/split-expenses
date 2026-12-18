/**
 * Registration of the daily background task. The task BODY lives in backgroundTask.ts, which must
 * be imported at app start (TaskManager.defineTask has to run in the global scope of the bundle).
 */
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

export const DAILY_TASK = 'hisaab-daily';

/** 12 hours, in minutes. The OS treats it as a minimum and picks the actual time (iOS: often overnight). */
const MIN_INTERVAL_MINUTES = 12 * 60;

/**
 * Register the task when there's something for it to do (a notification kind is on, or repeating
 * bills exist and need materializing), unregister otherwise. Safe to call repeatedly.
 */
export async function ensureBackgroundTask(needed: boolean): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const registered = await TaskManager.isTaskRegisteredAsync(DAILY_TASK);
    if (needed && !registered) {
      const status = await BackgroundTask.getStatusAsync();
      if (status !== BackgroundTask.BackgroundTaskStatus.Available) return;
      await BackgroundTask.registerTaskAsync(DAILY_TASK, { minimumInterval: MIN_INTERVAL_MINUTES });
    } else if (!needed && registered) {
      await BackgroundTask.unregisterTaskAsync(DAILY_TASK);
    }
  } catch (e) {
    console.warn('[notifications] background task registration failed', e);
  }
}
