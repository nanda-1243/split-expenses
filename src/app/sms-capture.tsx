/**
 * Bank SMS (Android, Play build): read bank/UPI transaction messages into the Bills inbox, live
 * and (once) the last 90 days. The disclosure below is shown BEFORE Android's permission prompt,
 * as Google Play requires for SMS access. Nothing leaves the phone.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { getDb } from '../db/client';
import { lastBackfill, smsCapturedCount, type BackfillResult } from '../features/smscapture/ingest';
import {
  hasSmsPermission,
  importRecentSms,
  openAppSettings,
  queuedSmsCount,
  requestSmsPermission,
  runSmsCapture,
  smsCaptureAvailable,
} from '../features/smscapture/native';
import { useDbQuery } from '../hooks/useDbQuery';
import { Button, Card, Row, SectionHeader, Screen, T } from '../ui/components';
import { space, useTheme } from '../ui/theme';

function describeBackfill(r: BackfillResult): string {
  const tx = `${r.found} transaction${r.found === 1 ? '' : 's'}`;
  return `Found ${tx} in the last ${r.days} days: ${r.added} added to your Bills inbox, ${r.alreadyInHisaab} already in Hisaab.`;
}

export default function SmsCaptureScreen() {
  const t = useTheme();
  const [granted, setGranted] = useState(hasSmsPermission);
  const [blocked, setBlocked] = useState(false);
  const [queued, setQueued] = useState(queuedSmsCount);
  const [importing, setImporting] = useState<number | null>(null);
  const [result, setResult] = useState<BackfillResult | null>(() => (smsCaptureAvailable ? lastBackfill(getDb().db) : null));
  const [error, setError] = useState<string | null>(null);
  const captured = useDbQuery((db) => smsCapturedCount(db));

  // Coming back from Android settings: re-read the permission and pick up anything queued.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      setGranted(hasSmsPermission());
      runSmsCapture(getDb().db);
      setQueued(queuedSmsCount());
    });
    return () => sub.remove();
  }, []);

  if (!smsCaptureAvailable) {
    return (
      <Screen>
        <Card style={{ marginTop: space.md }}>
          <T variant="h3" accessibilityRole="header">
            Bank SMS reading isn’t in this version
          </T>
          <T muted style={{ marginTop: space.xs }}>
            Reading SMS is a sensitive permission, so it’s only in the version of Hisaab installed from the Google Play Store. You can still paste bank messages in the Bills inbox, and they’re turned into entries the same way.
          </T>
          <Button title="Open Bills inbox" variant="secondary" onPress={() => router.navigate('/bills')} style={{ marginTop: space.md }} />
        </Card>
      </Screen>
    );
  }

  const allow = async () => {
    setError(null);
    const r = await requestSmsPermission();
    setGranted(r === 'granted');
    setBlocked(r === 'blocked');
    if (r === 'granted') runSmsCapture(getDb().db);
    if (r === 'denied') setError('SMS access wasn’t allowed. You can try again at any time.');
  };

  const backfill = async () => {
    setError(null);
    setImporting(0);
    try {
      const r = await importRecentSms(getDb().db, 90, (n) => setImporting(n));
      if (r) setResult(r);
      else setError('SMS access is off, so nothing could be read.');
    } catch (e) {
      setError(`Couldn’t read your messages: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setImporting(null);
    }
  };

  return (
    <Screen>
      <T muted style={{ marginTop: space.sm }}>
        Your bank texts you for every UPI payment, card swipe, transfer and salary credit. Hisaab can turn those messages into entries in your Bills inbox, so you don’t have to type them in.
      </T>

      <SectionHeader title="What Hisaab reads" />
      <Card>
        <T variant="small" color={t.text}>
          • Only transaction messages from banks and payment services: sender IDs like AX-HDFCBK or VM-SBIUPI that mention a rupee amount and a debit or credit.{'\n'}• OTPs, personal messages and messages from people’s phone numbers are ignored and never stored.{'\n'}• Everything is read on this phone. Nothing is uploaded; Hisaab has no server for this.{'\n'}• Nothing becomes an expense until you tap Add in the Bills inbox.{'\n'}• You can turn this off at any time in Android settings → Apps → Hisaab → Permissions → SMS.
        </T>
      </Card>

      <Card style={{ marginTop: space.md }}>
        <T variant="h3">{granted ? '✓ Reading bank SMS' : 'Bank SMS reading is off'}</T>
        <T variant="small" muted style={{ marginTop: space.xs }}>
          {granted
            ? 'New bank messages go to your Bills inbox as they arrive.'
            : blocked
              ? 'Android won’t ask again. Turn on SMS for Hisaab in Android settings.'
              : 'Android will ask you to allow SMS access.'}
        </T>
        {granted ? null : blocked ? (
          <Button title="Open Android settings" onPress={openAppSettings} accessibilityLabel="Open Android settings for Hisaab" style={{ marginTop: space.md }} />
        ) : (
          <Button title="Allow SMS access" onPress={() => void allow()} accessibilityLabel="Allow Hisaab to read bank SMS" style={{ marginTop: space.md }} />
        )}
        {error ? (
          <T color={t.danger} style={{ marginTop: space.sm }} accessibilityLiveRegion="polite">
            {error}
          </T>
        ) : null}
      </Card>

      {granted ? (
        <>
          <SectionHeader title="Messages you already have" />
          <Card>
            <T variant="small" muted>
              Bring in the bank messages from the last 90 days that are already on this phone. Anything already in Hisaab is skipped, so it’s safe to run again.
            </T>
            <Button
              title={importing !== null ? `Reading… ${importing} checked` : 'Import the last 90 days'}
              variant="secondary"
              onPress={() => void backfill()}
              disabled={importing !== null}
              accessibilityLabel="Import bank messages from the last 90 days"
              style={{ marginTop: space.md }}
            />
            {result ? (
              <T style={{ marginTop: space.sm }} accessibilityLiveRegion="polite">
                {describeBackfill(result)}
              </T>
            ) : null}
          </Card>
        </>
      ) : null}

      <SectionHeader title="Captured so far" />
      <Card style={{ paddingVertical: 0 }}>
        <Row
          title={`${captured} bank message${captured === 1 ? '' : 's'} sent to your inbox`}
          subtitle={queued > 0 ? `${queued} waiting to be read` : 'Open the Bills inbox to add or dismiss them'}
          onPress={() => router.navigate('/bills')}
          right={<T muted>›</T>}
        />
      </Card>

      <View style={{ height: space.lg }} />
      <T variant="small" muted>
        Payment apps (Google Pay, PhonePe, Paytm…) can also be picked up from their notifications: see Auto-capture payments. The same payment is never added twice.
      </T>
      <Button title="Auto-capture payments" variant="ghost" onPress={() => router.push('/autocapture')} style={{ marginTop: space.xs }} />
    </Screen>
  );
}
