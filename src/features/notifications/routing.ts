/**
 * Notification taps → in-app navigation, plus how notifications look while the app is open.
 */
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

if (Platform.OS !== 'web') {
  // While the app is in the foreground, still show the banner (no sound: these are gentle reminders).
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
}

/** Only in-app paths are followed: "/bills?tab=recurring" yes, "https://…" or "//host" never. */
export function safeInternalUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  return /^\/(?!\/)[A-Za-z0-9/_\-?=&.%]*$/.test(url) ? url : null;
}

// A cold-start response stays "last" until another arrives; remember which one we've handled so a
// remount of the root layout doesn't navigate twice.
let handledResponseId: string | null = null;

function follow(response: Notifications.NotificationResponse | null | undefined) {
  if (!response) return;
  const id = `${response.notification.request.identifier}:${response.notification.date}`;
  if (id === handledResponseId) return;
  handledResponseId = id;
  const url = safeInternalUrl(response.notification.request.content.data?.url);
  if (url) router.push(url as never);
}

/** Mount once in the root layout. */
export function useNotificationRouting(): void {
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let mounted = true;
    void Notifications.getLastNotificationResponseAsync().then((r) => {
      if (mounted) follow(r);
    });
    const sub = Notifications.addNotificationResponseReceivedListener((r) => follow(r));
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);
}
