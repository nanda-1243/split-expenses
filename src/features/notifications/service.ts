/**
 * Imperative side of local notifications: permissions, the Android channel, and diff-applying the
 * planner's output to the OS queue. Web is a no-op everywhere (isSupported() === false).
 *
 * Nothing here talks to a server. Notifications are created on the device, for the device owner.
 */
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Linking, Platform } from 'react-native';
import { getDb, isDbReady } from '../../db/client';
import { subscribeChanges } from '../../db/events';
import type { AppDB } from '../../db/types';
import { SYNC_KEYS } from '../../sync/protocol';
import { getSetting, setSetting } from '../../db/repo/common';
import { ensureBackgroundTask } from './backgroundRegistration';
import { collectChangeNotices, getActiveGroup } from './changes';
import { anyEnabled, fingerprint, localIsoDate, NOTIFICATION_ID_PREFIX, planNotifications, type PlannedNotification } from './planner';
import { collectPlanState, loadPrefs, markBudgetAlertsFired } from './state';
import { autocapturePermissionGranted } from '../autocapture/native';
import { hasSmsPermission } from '../smscapture/native';
import { collectMessageNotices, getActiveChat } from '../chat/notify';

export const CHANNEL_ID = 'reminders';
export const MESSAGES_CHANNEL_ID = 'messages';
export const CHANGES_CHANNEL_ID = 'changes';

export type PermissionState = 'granted' | 'denied' | 'undetermined' | 'unsupported';

export const isSupported = () => Platform.OS !== 'web';

async function ensureChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Reminders',
    description: 'Bills due, settle-up nudges, weekly summary and budget alerts',
    importance: AndroidImportance.DEFAULT,
  });
}

async function ensureMessagesChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(MESSAGES_CHANNEL_ID, {
    name: 'Group messages',
    description: 'New chat messages and expense comments from your groups',
    importance: AndroidImportance.DEFAULT,
  });
}

async function ensureChangesChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANGES_CHANNEL_ID, {
    name: 'Group changes',
    description: 'When a friend adds, changes or deletes something in a shared group',
    importance: AndroidImportance.HIGH,
  });
}

/**
 * Raise "New message in <group>" for what the last sync brought in (see features/chat/notify.ts).
 * One notification per group, replaced (same identifier) when more arrive.
 */
export async function postMessageNotifications(): Promise<number> {
  if (!isSupported() || !isDbReady()) return 0;
  const { db } = getDb();
  if ((await getPermission()) !== 'granted') return 0;
  const notices = collectMessageNotices(db, loadPrefs(db), new Date(), getActiveChat());
  if (!notices.length) return 0;
  await ensureMessagesChannel();
  for (const n of notices) {
    await Notifications.scheduleNotificationAsync({
      identifier: `chat:${n.groupId}`,
      content: { title: n.title, body: n.body, data: { url: n.url } },
      trigger: Platform.OS === 'android' ? { channelId: MESSAGES_CHANNEL_ID } : null,
    });
  }
  return notices.length;
}

/** Tell the user what friends added or changed in shared groups, per the last sync (changes.ts). */
export async function postChangeNotifications(): Promise<number> {
  if (!isSupported() || !isDbReady()) return 0;
  const { db } = getDb();
  if ((await getPermission()) !== 'granted') return 0;
  const notices = collectChangeNotices(db, loadPrefs(db), new Date(), getActiveGroup());
  if (!notices.length) return 0;
  await ensureChangesChannel();
  for (const n of notices) {
    await Notifications.scheduleNotificationAsync({
      identifier: n.id,
      content: { title: n.title, body: n.body, data: { url: n.url } },
      trigger: Platform.OS === 'android' ? { channelId: CHANGES_CHANNEL_ID } : null,
    });
  }
  return notices.length;
}

const ASKED_KEY = 'notif_asked_for_groups';

/**
 * Sharing groups is the moment notifications start to matter: ask once, after signing in (or on the
 * first start of a version that has this, for people already signed in). Never asks twice.
 */
export async function askForGroupNotificationsOnce(): Promise<void> {
  if (!isSupported() || !isDbReady()) return;
  const { db } = getDb();
  if (!getSetting(db, SYNC_KEYS.userId) || getSetting(db, ASKED_KEY) || !loadPrefs(db).changes) return;
  setSetting(db, ASKED_KEY, '1');
  if ((await getPermission()) === 'undetermined') await requestPermission();
}

export async function getPermission(): Promise<PermissionState> {
  if (!isSupported()) return 'unsupported';
  try {
    const p = await Notifications.getPermissionsAsync();
    if (p.granted) return 'granted';
    return p.canAskAgain === false || p.status === 'denied' ? 'denied' : 'undetermined';
  } catch {
    return 'unsupported';
  }
}

/** Ask the OS. Call it from a user action (turning a notification on, "Allow") or askForGroupNotificationsOnce. */
export async function requestPermission(): Promise<PermissionState> {
  if (!isSupported()) return 'unsupported';
  await ensureChannel(); // Android 13+: the prompt only appears once a channel exists.
  const p = await Notifications.requestPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain === false || p.status === 'denied' ? 'denied' : 'undetermined';
}

export function openSystemSettings(): void {
  void Linking.openSettings();
}

/** The planner's current output, for the settings screen's "Upcoming" list. */
export function previewPlan(db: AppDB, me: string, now = new Date()): PlannedNotification[] {
  return planNotifications(collectPlanState(db, me, now, { persist: false }), loadPrefs(db), now);
}

let running: Promise<SyncOutcome> | null = null;
let rerun = false;

export interface SyncOutcome {
  scheduled: number;
  cancelled: number;
  kept: number;
  skipped?: 'unsupported' | 'no-permission' | 'db-not-ready';
}

/**
 * Make the OS queue match the plan. Single-flight: a call while one is running schedules exactly
 * one follow-up run. Never throws.
 */
export function syncScheduledNotifications(): Promise<SyncOutcome> {
  if (running) {
    rerun = true;
    return running;
  }
  running = (async () => {
    let out: SyncOutcome = { scheduled: 0, cancelled: 0, kept: 0 };
    try {
      do {
        rerun = false;
        out = await applyPlan();
      } while (rerun);
    } catch (e) {
      console.warn('[notifications] sync failed', e);
    } finally {
      running = null;
    }
    return out;
  })();
  return running;
}

async function applyPlan(): Promise<SyncOutcome> {
  if (!isSupported()) return { scheduled: 0, cancelled: 0, kept: 0, skipped: 'unsupported' };
  if (!isDbReady()) return { scheduled: 0, cancelled: 0, kept: 0, skipped: 'db-not-ready' };
  const { db, me } = getDb();
  const prefs = loadPrefs(db);
  const now = new Date();
  const state = collectPlanState(db, me, now);

  // Keep the background task registered only while it has work to do.
  // Also needed while payment auto-capture is on, so captures are drained even if the app isn't opened.
  // Signed in, it also brings friends' changes.
  const syncing = !!getSetting(db, SYNC_KEYS.userId) && (prefs.changes || prefs.messages);
  void ensureBackgroundTask(syncing || anyEnabled(prefs) || state.recurring.some((r) => !r.paused && !r.finished) || autocapturePermissionGranted() || hasSmsPermission(), syncing);

  if ((await getPermission()) !== 'granted') return { scheduled: 0, cancelled: 0, kept: 0, skipped: 'no-permission' };
  await ensureChannel();

  const plan = planNotifications(state, prefs, now);
  const wanted = new Map(plan.map((n) => [n.id, n]));
  const queued = (await Notifications.getAllScheduledNotificationsAsync()).filter((r) => r.identifier.startsWith(NOTIFICATION_ID_PREFIX));
  const fired = new Set(state.firedBudgetAlerts);

  let cancelled = 0;
  let kept = 0;
  const present = new Set<string>();
  for (const r of queued) {
    const want = wanted.get(r.identifier);
    const fp = (r.content.data as { fp?: string } | undefined)?.fp;
    // A budget alert is a one-shot that's already been handed out: never pull it back.
    if (!want && fired.has(r.identifier)) {
      kept++;
      continue;
    }
    if (want && fp === fingerprint(want)) {
      present.add(r.identifier);
      kept++;
      continue;
    }
    await Notifications.cancelScheduledNotificationAsync(r.identifier);
    cancelled++;
  }

  let scheduled = 0;
  const newBudgetAlerts: string[] = [];
  for (const n of plan) {
    if (present.has(n.id)) continue;
    await Notifications.scheduleNotificationAsync({
      identifier: n.id,
      content: { title: n.title, body: n.body, data: { ...n.data, fp: fingerprint(n) }, sound: false },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: n.triggerAt, channelId: CHANNEL_ID },
    });
    scheduled++;
    if (n.data.kind === 'budget') newBudgetAlerts.push(n.id);
  }
  markBudgetAlertsFired(db, newBudgetAlerts, localIsoDate(now).slice(0, 7));
  return { scheduled, cancelled, kept };
}

/** Cancel everything this app scheduled (used when the user turns every kind off). */
export async function cancelAll(): Promise<void> {
  if (!isSupported()) return;
  const queued = await Notifications.getAllScheduledNotificationsAsync();
  for (const r of queued) if (r.identifier.startsWith(NOTIFICATION_ID_PREFIX)) await Notifications.cancelScheduledNotificationAsync(r.identifier);
}

export async function sendTestNotification(): Promise<void> {
  if (!isSupported()) return;
  await ensureChannel();
  await Notifications.scheduleNotificationAsync({
    content: { title: 'Hisaab notifications work', body: 'Reminders will look like this. Tap to open your settings.', data: { url: '/notifications' } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 2, channelId: CHANNEL_ID },
  });
}

/**
 * Re-plan shortly after data changes (editing a bill, settling up, adding an expense), debounced
 * so a burst of writes (a sync pull) causes one re-plan. Returns an unsubscribe function.
 */
export function startNotificationAutoSync(debounceMs = 1500): () => void {
  if (!isSupported()) return () => {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  const unsub = subscribeChanges(() => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (isDbReady()) {
        void syncScheduledNotifications();
        void postMessageNotifications();
        void postChangeNotifications();
      }
    }, debounceMs);
  });
  return () => {
    if (timer) clearTimeout(timer);
    unsub();
  };
}
