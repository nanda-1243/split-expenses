/**
 * Auto-capture payments (Android): read payment notifications from UPI, bank and SMS apps and
 * turn them into drafts in the Bills inbox. Opt-in through Android's own "Notification access"
 * switch; nothing leaves the phone.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, Platform, View } from 'react-native';
import { getDb } from '../db/client';
import { SUPPORTED_APPS } from '../features/autocapture/apps';
import { capturedDraftCount, ingestCaptured } from '../features/autocapture/ingest';
import {
  autocaptureAvailable,
  autocapturePermissionGranted,
  openAutocaptureSettings,
  queuedCaptureCount,
  runAutocapture,
} from '../features/autocapture/native';
import { useDbQuery } from '../hooks/useDbQuery';
import { Button, Card, Row, SectionHeader, Screen, T } from '../ui/components';
import { space, useTheme } from '../ui/theme';

const KIND_LABEL = { upi: 'UPI apps', bank: 'Bank apps', sms: 'Bank SMS' } as const;

export default function AutocaptureScreen() {
  const t = useTheme();
  const [granted, setGranted] = useState(autocapturePermissionGranted);
  const [queued, setQueued] = useState(queuedCaptureCount);
  const captured = useDbQuery((db) => capturedDraftCount(db));

  // Coming back from the system settings screen: re-read the permission and drain anything new.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      setGranted(autocapturePermissionGranted());
      runAutocapture(getDb().db);
      setQueued(queuedCaptureCount());
    });
    return () => sub.remove();
  }, []);

  if (Platform.OS !== 'android' || !autocaptureAvailable) {
    return (
      <Screen>
        <Card style={{ marginTop: space.md }}>
          <T variant="h3" accessibilityRole="header">{Platform.OS === 'android' ? 'Auto-capture isn’t in this version' : 'Android only'}</T>
          <T muted style={{ marginTop: space.xs }}>
            {Platform.OS === 'android'
              ? 'Reading notifications is a sensitive permission, so Google Play Protect blocks apps that ask for it when they’re installed from outside the Play Store. This version leaves it out so it installs normally. You can still paste bank SMS in the Bills inbox. Each release also has a separate “autocapture” APK with this feature, for phones that allow it.'
              : 'Auto-capture reads payment notifications, which only Android allows apps to do. You can still paste bank SMS in the Bills inbox.'}
          </T>
          <Button title="Open Bills inbox" variant="secondary" onPress={() => router.navigate('/bills')} style={{ marginTop: space.md }} />
        </Card>
      </Screen>
    );
  }

  const simulate = () => {
    const db = getDb().db;
    ingestCaptured(db, [
      {
        package: 'com.google.android.apps.nbu.paisa.user',
        title: `₹${40 + Math.floor(Math.random() * 200)} paid to Chai Point`,
        text: 'Paid via HDFC Bank ••1234',
        bigText: '',
        postedAt: Date.now(),
      },
    ]);
  };

  return (
    <Screen>
      <T muted style={{ marginTop: space.sm }}>
        When you pay with Google Pay, PhonePe or your bank app, or your bank sends an SMS, Hisaab can pick up the payment notification and put it in your Bills inbox. You review each one before it’s added.
      </T>

      <Card style={{ marginTop: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <T variant="h3" style={{ flex: 1 }}>
            {granted ? '✓ Auto-capture is on' : 'Auto-capture is off'}
          </T>
        </View>
        <T variant="small" muted style={{ marginTop: space.xs }}>
          {granted
            ? 'Android lets Hisaab see notifications. Only payment notifications from the apps below are kept; everything else is ignored.'
            : 'Turn on “Notification access” for Hisaab in Android settings. You can turn it off there at any time.'}
        </T>
        <Button
          title={granted ? 'Manage in Android settings' : 'Turn on'}
          variant={granted ? 'secondary' : 'primary'}
          onPress={openAutocaptureSettings}
          accessibilityLabel={granted ? 'Manage notification access in Android settings' : 'Turn on notification access'}
          style={{ marginTop: space.md }}
        />
      </Card>

      <SectionHeader title="Captured so far" />
      <Card style={{ paddingVertical: 0 }}>
        <Row
          title={`${captured} payment${captured === 1 ? '' : 's'} sent to your inbox`}
          subtitle={queued > 0 ? `${queued} waiting to be read` : 'Open the Bills inbox to add or dismiss them'}
          onPress={() => router.navigate('/bills')}
          right={<T muted>›</T>}
        />
      </Card>

      <SectionHeader title="What Hisaab reads" />
      <Card>
        {(['upi', 'bank', 'sms'] as const).map((kind) => (
          <View key={kind} style={{ marginBottom: space.sm }}>
            <T variant="small" muted>
              {KIND_LABEL[kind]}
            </T>
            <T>{SUPPORTED_APPS.filter((a) => a.kind === kind).map((a) => a.name).join(' · ')}</T>
          </View>
        ))}
        <T variant="small" muted>
          From these apps, only notifications that mention a rupee amount are kept, so personal messages are never stored. Payment requests, offers, OTPs and failed payments are skipped.
        </T>
      </Card>

      <SectionHeader title="Your privacy" />
      <Card>
        <T variant="small" color={t.textMuted}>
          • Notifications are read on this phone and never uploaded. Hisaab has no server for this.{'\n'}• Hisaab keeps what it reads from one: the amount, the date, who was paid and the payment’s number. Its words are not kept, so they’re never synced, exported or in Android’s own backup.{'\n'}• Nothing is added to your expenses until you tap Add.
        </T>
      </Card>

      <SectionHeader title="Bank messages too" />
      <Card style={{ paddingVertical: 0 }}>
        <Row
          title="Bank SMS"
          subtitle="Read your bank’s transaction texts directly, up to a year back"
          onPress={() => router.push('/sms-capture')}
          right={<T muted>›</T>}
        />
      </Card>

      {__DEV__ ? (
        <Button title="Simulate a notification" variant="ghost" onPress={simulate} style={{ marginTop: space.md }} />
      ) : null}
    </Screen>
  );
}
