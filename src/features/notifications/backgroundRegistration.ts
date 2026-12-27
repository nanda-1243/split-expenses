/**
 * Registration of the daily background task. The task BODY lives in backgroundTask.ts, which must
 * be imported at app start (TaskManager.defineTask has to run in the global scope of the bundle).
 */
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

export const DAILY_TASK = 'hisaab-daily';

/** In minutes. The OS treats these as minimums and picks the actual time (iOS: often overnight). */
const LOCAL_INTERVAL_MINUTES = 12 * 60;
/** Signed in: also fetch friends' changes. 15 is the shortest Android allows. */
const SYNC_INTERVAL_MINUTES = 15;

/**
 * Register the task when there's something for it to do (a notification kind is on, or repeating
 * bills exist and need materializing), unregister otherwise. `syncing` runs it as often as the OS
 * allows, so friends' changes arrive even without push. Safe to call repeatedly.
 */
export async function ensureBackgroundTask(needed: boolean, syncing = false): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const registered = await TaskManager.isTaskRegisteredAsync(DAILY_TASK);
    const minimumInterval = syncing ? SYNC_INTERVAL_MINUTES : LOCAL_INTERVAL_MINUTES;
    const current = registered ? (await TaskManager.getTaskOptionsAsync<{ minimumInterval?: number }>(DAILY_TASK))?.minimumInterval : undefined;
    if (needed && (!registered || current !== minimumInterval)) {
      const status = await BackgroundTask.getStatusAsync();
      if (status !== BackgroundTask.BackgroundTaskStatus.Available) return;
      await BackgroundTask.registerTaskAsync(DAILY_TASK, { minimumInterval });
    } else if (!needed && registered) {
      await BackgroundTask.unregisterTaskAsync(DAILY_TASK);
    }
  } catch (e) {
    console.warn('[notifications] background task registration failed', e);
  }
}
