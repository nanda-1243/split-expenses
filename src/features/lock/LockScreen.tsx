import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';
import { Button, T } from '../../ui/components';
import { Icon } from '../../ui/Icon';
import { space, useTheme } from '../../ui/theme';

/** Opaque, full-screen: nothing of the app shows through. */
export function LockScreen({ busy, message, onUnlock }: { busy: boolean; message: string | null; onUnlock: () => void }) {
  const t = useTheme();
  return (
    <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: t.bg, zIndex: 1000, elevation: 1000 }]} accessibilityViewIsModal>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      <View style={[styles.badge, { backgroundColor: t.chipActive }]}>
        <Icon name="lock" size={40} color={t.text} />
      </View>
      <T variant="h1" header style={{ marginTop: space.lg }}>
        Hisaab is locked
      </T>
      <T muted style={{ textAlign: 'center', marginTop: space.sm, maxWidth: 300 }}>
        Use your fingerprint, face, or your phone’s screen lock to continue.
      </T>
      {message ? (
        <View accessibilityLiveRegion="polite" style={{ marginTop: space.md, maxWidth: 300 }}>
          <T color={t.danger} style={{ textAlign: 'center' }}>
            {message}
          </T>
        </View>
      ) : null}
      <Button
        title={busy ? 'Waiting…' : 'Unlock'}
        onPress={onUnlock}
        disabled={busy}
        accessibilityLabel="Unlock Hisaab"
        style={{ marginTop: space.xl, minWidth: 200 }}
      />
    </View>
  );
}

/** Shown while the app is inactive/backgrounded so the OS switcher snapshot is blank. */
export function PrivacyCover() {
  const t = useTheme();
  return (
    <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: t.bg, zIndex: 1000, elevation: 1000 }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <T variant="h2" muted>
        Hisaab
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', padding: space.xl },
  badge: { width: 80, height: 80, borderRadius: 40, alignItems: 'center', justifyContent: 'center' },
});
