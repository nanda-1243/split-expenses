/** Bills inbox nudge to turn on auto-capture. Renders nothing off Android or once it's on. */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, Pressable, View } from 'react-native';
import { T } from '../../ui/components';
import { radius, space, useTheme } from '../../ui/theme';
import { autocaptureAvailable, autocapturePermissionGranted } from './native';

export function AutocaptureBanner() {
  const t = useTheme();
  const [granted, setGranted] = useState(autocapturePermissionGranted);
  useEffect(() => {
    if (!autocaptureAvailable) return;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') setGranted(autocapturePermissionGranted());
    });
    return () => sub.remove();
  }, []);
  if (!autocaptureAvailable || granted) return null;
  return (
    <Pressable
      onPress={() => router.push('/autocapture')}
      accessibilityRole="button"
      accessibilityLabel="Set up auto-capture of payment notifications"
      style={({ pressed }) => ({ marginBottom: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: t.chipActive, opacity: pressed ? 0.7 : 1 })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <T style={{ flex: 1 }}>
          <T variant="h3">Skip the pasting. </T>
          Let Hisaab pick up payments from Google Pay, PhonePe and bank SMS automatically.
        </T>
        <T variant="h3" color={t.primary}>
          ›
        </T>
      </View>
    </Pressable>
  );
}
