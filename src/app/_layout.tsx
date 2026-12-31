import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
// Defines the 'hisaab-daily' background task; must run at startup, before any registration.
import '../features/notifications/backgroundTask';
import { getDb, initDb, isDbReady } from '../db/client';
import { useAutocapture } from '../features/autocapture/native';
import { useSmsCapture } from '../features/smscapture/native';
import { CrashScreen } from '../features/diagnostics/CrashScreen';
import { AppLockGate } from '../features/lock/AppLockGate';
import { useOnboardingRedirect } from '../features/onboarding/useOnboardingRedirect';
import { useShareIntent } from '../features/share/useShareIntent';
import { askForGroupNotificationsOnce } from '../features/notifications/service';
import { useForegroundJobs } from '../hooks/useForegroundJobs';
import { checkpoint } from '../lib/logger';
import { useReducedMotion } from '../lib/motion';
import { initAccountSync, useAuth } from '../sync/auth';
import { loadFonts } from '../ui/fonts';
import { loadLook } from '../ui/look';
import { useTheme } from '../ui/theme';

// Native: open + migrate + seed synchronously before the first render (a few ms).
checkpoint('root layout module loaded');
if (Platform.OS !== 'web') {
  initDb().then(
    () => {
      loadLook(getDb().db); // before the first render, so the app opens in the chosen look
      checkpoint('database ready');
    },
    (e: unknown) => console.error('[boot] database init failed', e),
  );
}

/** Render errors anywhere below show a recoverable screen with "Share logs" instead of closing. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return <CrashScreen error={error} retry={retry} />;
}

export default function RootLayout() {
  const t = useTheme();
  const [ready, setReady] = useState(isDbReady);
  const [error, setError] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();
  useForegroundJobs();
  useAutocapture(); // Android: drain captured payment notifications on start and on resume
  useSmsCapture(); // Android Play build: bank SMS → Bills inbox
  useOnboardingRedirect(ready);
  useShareIntent(ready); // Android: text shared into Hisaab becomes a Bills inbox draft
  useEffect(() => {
    if (!ready)
      Promise.all([initDb(), loadFonts()]).then(
        () => {
          loadLook(getDb().db);
          setReady(true);
        },
        (e: unknown) => {
          console.error('[boot] database init failed', e);
          setError(describeError(e));
        },
      );
  }, [ready]);
  // Sync is opt-in: does nothing unless Supabase env vars are set and the user signs in.
  useEffect(() => {
    if (ready) initAccountSync();
  }, [ready]);

  const auth = useAuth();
  const sharing = !!auth.user && !auth.blocked;
  useEffect(() => {
    if (ready && sharing) void askForGroupNotificationsOnce();
  }, [ready, sharing]);

  if (!ready) {
    checkpoint(error ? 'showing startup error' : 'waiting for database');
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.bg }}>
        <Text style={{ color: error ? t.danger : t.textMuted }}>{error ?? 'Opening your ledger…'}</Text>
      </View>
    );
  }

  checkpoint('rendering navigator');
  return (
    <SafeAreaProvider>
      <StatusBar style={t.statusBar} />
      {/* Opt-in app lock: renders nothing sensitive until unlocked; a no-op on web or when off. */}
      <AppLockGate>
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: t.header },
            headerTintColor: t.headerText,
            headerTitleStyle: { fontFamily: t.look === 'faces' ? t.face.bold : t.display, fontSize: t.look === 'station' ? 24 : t.look === 'bahi' ? 21 : 19 },
            headerBackTitleStyle: { fontFamily: t.face.regular },
            headerShadowVisible: false,
            contentStyle: { backgroundColor: t.bg },
            // Respect the OS 'reduce motion' setting for push/modal transitions.
            animation: reducedMotion ? 'none' : 'default',
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false }} />
          <Stack.Screen name="expense/new" options={{ presentation: 'modal', title: 'Add expense' }} />
          <Stack.Screen name="group/new" options={{ presentation: 'modal', title: 'New group' }} />
          <Stack.Screen name="group/[id]" options={{ title: 'Group', headerShown: false }} />
          <Stack.Screen name="group/fix-timeline" options={{ title: 'Fix timeline' }} />
          <Stack.Screen name="group/share-cost" options={{ title: 'Share the cost' }} />
          <Stack.Screen name="settle" options={{ presentation: 'modal', title: 'Settle up' }} />
          <Stack.Screen name="match" options={{ title: 'Find it in Hisaab' }} />
          <Stack.Screen name="bill-payments" options={{ title: 'Bank payments' }} />
          <Stack.Screen name="payment" options={{ presentation: 'modal', title: 'Payment' }} />
          <Stack.Screen name="person/[id]" options={{ presentation: 'modal', title: 'Edit person' }} />
          <Stack.Screen name="income/new" options={{ presentation: 'modal', title: 'Add income' }} />
          <Stack.Screen name="settings" options={{ title: 'You & settings' }} />
          <Stack.Screen name="tutorial" options={{ title: 'How Hisaab works' }} />
          <Stack.Screen name="look" options={{ title: 'Look' }} />
          <Stack.Screen name="categories" options={{ title: 'Categories' }} />
          <Stack.Screen name="balances" options={{ title: 'Balances' }} />
          <Stack.Screen name="search" options={{ title: 'Search' }} />
          <Stack.Screen name="account" options={{ title: 'Account & sync' }} />
          <Stack.Screen name="join" options={{ title: 'Join group' }} />
          <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
          <Stack.Screen name="budgets" options={{ title: 'Budgets' }} />
          <Stack.Screen name="statement" options={{ title: 'Statement' }} />
          <Stack.Screen name="security" options={{ title: 'Privacy & security' }} />
          <Stack.Screen name="autocapture" options={{ title: 'Auto-capture' }} />
          <Stack.Screen name="sms-capture" options={{ title: 'Bank SMS' }} />
          <Stack.Screen name="import" options={{ title: 'Import expenses' }} />
          <Stack.Screen name="shared" options={{ title: 'Shared to Hisaab' }} />
        </Stack>
      </AppLockGate>
    </SafeAreaProvider>
  );
}

/** Startup errors are often wrapped (DrizzleError → SQLite error): show the whole chain. */
function describeError(e: unknown): string {
  const parts: string[] = [];
  for (let cur: unknown = e, i = 0; cur && i < 4; i++) {
    parts.push(String(cur));
    cur = cur instanceof Error ? (cur as Error & { cause?: unknown }).cause : undefined;
  }
  return parts.join('\n↳ ');
}
