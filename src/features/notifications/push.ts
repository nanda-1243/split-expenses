/**
 * Push, in both directions, through the Supabase Edge Function `notify` and Firebase (FCM):
 *   - registerForPush: tell our server which phone this account uses;
 *   - reportChanges:   after a sync uploaded something, wake the other members' phones.
 *
 * The push itself is SILENT and says only "sync now". The receiving phone syncs and writes the
 * notification itself (changes.ts, chat/notify.ts), so names and amounts never pass through Google.
 * A build without Firebase (extra.push unset), or a server without the function, still works: changes
 * then arrive with the background sync, about every 15 minutes at best.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

export const PUSH_TASK = 'hisaab-push';

const available = () => Platform.OS === 'android' && Constants.expoConfig?.extra?.push === true;

let tokenSub: { remove(): void } | null = null;

export async function registerForPush(client: SupabaseClient): Promise<void> {
  if (!available()) return;
  try {
    await Notifications.registerTaskAsync(PUSH_TASK);
    const { data: token } = await Notifications.getDevicePushTokenAsync();
    const { error } = await client.rpc('register_device', { token, platform: Platform.OS });
    if (error) throw error;
    // Google can replace the token at any time.
    tokenSub ??= Notifications.addPushTokenListener((t) => {
      void client.rpc('register_device', { token: t.data, platform: Platform.OS });
    });
  } catch (e) {
    console.warn('[push] registration failed; changes will arrive with the background sync', e);
  }
}

export async function unregisterFromPush(client: SupabaseClient): Promise<void> {
  if (!available()) return;
  tokenSub?.remove();
  tokenSub = null;
  try {
    const { data: token } = await Notifications.getDevicePushTokenAsync();
    await client.rpc('unregister_device', { token });
  } catch {
    // Offline: the server drops the token when Google reports it as gone, or when someone else signs in here.
  }
}

export async function reportChanges(client: SupabaseClient, groupIds: string[]): Promise<void> {
  if (!available()) return;
  try {
    const { error } = await client.functions.invoke('notify', { body: { groups: groupIds } });
    if (error) throw error;
  } catch (e) {
    console.warn('[push] could not wake the other phones; they will sync on their own', e);
  }
}
