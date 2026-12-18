import { StyleSheet, Text, View } from 'react-native';
import { Button, T } from '../../ui/components';
import { font, radius, space, useTheme } from '../../ui/theme';

/** Opaque, full-screen: nothing of the app shows through. */
export function LockScreen({ busy, message, onUnlock }: { busy: boolean; message: string | null; onUnlock: () => void }) {
  const t = useTheme();
  return (
    <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: t.bg, zIndex: 1000, elevation: 1000 }]} accessibilityViewIsModal>
      <View style={[styles.badge, { backgroundColor: t.chipActive }]}>
        <Text style={{ fontSize: 36 }} accessibilityElementsHidden importantForAccessibility="no">
          🔒
        </Text>
      </View>
      <Text accessibilityRole="header" style={[font.h1, { color: t.text, marginTop: space.lg }]}>
        Hisaab is locked
      </Text>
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
  badge: { width: 80, height: 80, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
