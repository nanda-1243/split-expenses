import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { initDb, isDbReady } from '../db/client';
import { useForegroundJobs } from '../hooks/useForegroundJobs';
import { initAccountSync } from '../sync/auth';
import { useTheme } from '../ui/theme';

// Native: open + migrate + seed synchronously before the first render (a few ms).
if (Platform.OS !== 'web') void initDb();

export default function RootLayout() {
  const t = useTheme();
  const [ready, setReady] = useState(isDbReady);
  const [error, setError] = useState<string | null>(null);
  useForegroundJobs();
  useEffect(() => {
    if (!ready) initDb().then(() => setReady(true), (e: unknown) => setError(String(e)));
  }, [ready]);
  // Sync is opt-in: does nothing unless Supabase env vars are set and the user signs in.
  useEffect(() => {
    if (ready) initAccountSync();
  }, [ready]);

  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.bg }}>
        <Text style={{ color: error ? t.danger : t.textMuted }}>{error ?? 'Opening your ledger…'}</Text>
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: t.bg },
          headerTintColor: t.text,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: t.bg },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="expense/new" options={{ presentation: 'modal', title: 'Add expense' }} />
        <Stack.Screen name="group/new" options={{ presentation: 'modal', title: 'New group' }} />
        <Stack.Screen name="group/[id]" options={{ title: '' }} />
        <Stack.Screen name="settle" options={{ presentation: 'modal', title: 'Settle up' }} />
        <Stack.Screen name="person/[id]" options={{ presentation: 'modal', title: 'Edit person' }} />
        <Stack.Screen name="income/new" options={{ presentation: 'modal', title: 'Add income' }} />
        <Stack.Screen name="settings" options={{ title: 'You & settings' }} />
        <Stack.Screen name="categories" options={{ title: 'Categories' }} />
        <Stack.Screen name="balances" options={{ title: 'Balances' }} />
        <Stack.Screen name="search" options={{ title: 'Search' }} />
        <Stack.Screen name="account" options={{ title: 'Account & sync' }} />
        <Stack.Screen name="join" options={{ title: 'Join group' }} />
      </Stack>
    </SafeAreaProvider>
  );
}
