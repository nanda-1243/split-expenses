/**
 * Shown instead of closing when rendering fails (expo-router root ErrorBoundary). Deliberately
 * uses only plain React Native views and fixed colours: the theme or database may be what broke.
 */
import { useEffect } from 'react';
import { ScrollView, Text, useColorScheme, View } from 'react-native';
import { log } from '../../lib/logger';
import { LogActions } from './LogActions';

export function CrashScreen({ error, retry }: { error: Error; retry?: () => Promise<void> | void }) {
  const dark = useColorScheme() === 'dark';
  const fg = dark ? '#F3F4F6' : '#111827';
  const muted = dark ? '#9CA3AF' : '#4B5563';
  useEffect(() => {
    log('fatal', 'Render error caught by ErrorBoundary:', error);
  }, [error]);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: dark ? '#0B1220' : '#F9FAFB' }} contentContainerStyle={{ padding: 24, paddingTop: 64 }}>
      <Text accessibilityRole="header" style={{ color: fg, fontSize: 24, fontWeight: '700' }}>
        Something went wrong
      </Text>
      <Text style={{ color: muted, marginTop: 8, fontSize: 15 }}>
        Your data is safe on this phone. Please share the log below with the developer so it can be fixed.
      </Text>
      <View style={{ marginTop: 16, padding: 12, borderRadius: 10, backgroundColor: dark ? '#1F2937' : '#FEE2E2' }}>
        <Text selectable style={{ color: fg, fontFamily: 'monospace', fontSize: 12 }}>
          {`${error?.name ?? 'Error'}: ${error?.message ?? String(error)}`}
        </Text>
        {error?.stack ? (
          <Text selectable style={{ color: muted, fontFamily: 'monospace', fontSize: 10, marginTop: 8 }}>
            {error.stack.split('\n').slice(0, 12).join('\n')}
          </Text>
        ) : null}
      </View>
      <View style={{ marginTop: 16 }}>
        <LogActions textColor={fg} />
        {retry ? (
          <Text accessibilityRole="button" onPress={() => void retry()} style={{ color: '#0F766E', fontWeight: '600', fontSize: 16, textAlign: 'center', marginTop: 16, padding: 8 }}>
            Try again
          </Text>
        ) : null}
      </View>
    </ScrollView>
  );
}
