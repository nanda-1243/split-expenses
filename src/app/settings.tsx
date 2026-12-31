/**
 * You & settings: profile, preferences, categories, and data export.
 * Every export is free: CSV for spreadsheets, JSON for a full backup.
 */
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { getDb } from '../db/client';
import { dataCounts, expensesCsv, exportBackup, incomesCsv } from '../db/repo/backup';
import { getSetting, setSetting } from '../db/repo/common';
import { getPerson } from '../db/repo/people';
import { emitChange } from '../db/events';
import { SUPPORTED_CURRENCIES } from '../domain/money';
import { useDbQuery } from '../hooks/useDbQuery';
import { todayIso } from '../lib/dates';
import { shareTextFile } from '../lib/share';
import { PRIVACY_POLICY_URL, USER_GUIDE_URL } from '../lib/webPages';
import { Avatar, Button, Card, Chip, Row, SectionHeader, Screen, T } from '../ui/components';
import { notify } from '../ui/confirm';
import { usePeopleColors } from '../ui/peopleColors';
import { space, useTheme } from '../ui/theme';
import { LOOK_INFO } from '../ui/look';
import { accountSubtitle } from '../features/sync/statusText';
import { useNow } from '../features/sync/useNow';
import { useAuth } from '../sync/auth';
import { useSyncStatus } from '../sync/index';
import { LogActions } from '../features/diagnostics/LogActions';

type ExportKind = 'expenses' | 'incomes' | 'backup';

export default function SettingsScreen() {
  const t = useTheme();
  const colorOf = usePeopleColors();
  const [busy, setBusy] = useState<ExportKind | null>(null);
  const auth = useAuth();
  const syncStatus = useSyncStatus();
  const now = useNow();
  const { self, counts, base } = useDbQuery((db, me) => ({
    self: getPerson(db, me)!,
    counts: dataCounts(db),
    base: getSetting(db, 'base_currency') ?? 'INR',
  }));
  // The base currency labels every analytics total. Stored amounts carry an
  // FX snapshot relative to it, so it can only change before money is recorded.
  const canChangeBase = counts.expenses === 0 && counts.incomes === 0;

  const runExport = async (kind: ExportKind) => {
    setBusy(kind);
    try {
      const { db } = getDb();
      const stamp = todayIso();
      if (kind === 'expenses') await shareTextFile(`hisaab-expenses-${stamp}.csv`, expensesCsv(db));
      if (kind === 'incomes') await shareTextFile(`hisaab-income-${stamp}.csv`, incomesCsv(db));
      if (kind === 'backup') await shareTextFile(`hisaab-backup-${stamp}.json`, JSON.stringify(exportBackup(db), null, 2), 'application/json');
    } catch (e) {
      notify('Export failed', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const setBase = (cur: string) => {
    setSetting(getDb().db, 'base_currency', cur);
    emitChange('settings');
  };

  return (
    <Screen edges={['bottom']}>
      <Card style={{ paddingVertical: 0, marginBottom: space.sm }}>
        <Row
          left={<T variant="h2">{auth.user && !auth.blocked ? '☁️' : '📱'}</T>}
          title="Account & sync"
          subtitle={accountSubtitle(
            { configured: auth.configured, signedIn: !!auth.user, blocked: !!auth.blocked, email: auth.user?.email ?? null },
            syncStatus,
            now,
          )}
          onPress={() => router.push('/account')}
          right={<T muted>›</T>}
        />
      </Card>
      <Card style={{ paddingVertical: 0 }}>
        <Row
          left={<Avatar name={self.displayName} size={44} color={colorOf(self.id)} />}
          title={self.displayName === 'You' ? 'Set your name' : self.displayName}
          subtitle={self.upiVpa ? `UPI: ${self.upiVpa}` : 'Add your UPI ID so friends can pay you in one tap'}
          onPress={() => router.push(`/person/${self.id}`)}
          right={<T muted>›</T>}
        />
      </Card>

      <SectionHeader title="Learn" />
      <Card style={{ paddingVertical: 0 }}>
        <Row title="Tutorial" subtitle="A short practice trip. Nothing in it is saved." onPress={() => router.push('/tutorial')} right={<T muted>›</T>} />
        <Row title="User guide" subtitle="Everything the app does, with pictures (opens the web)" onPress={() => void Linking.openURL(USER_GUIDE_URL)} right={<T muted>›</T>} />
      </Card>

      <SectionHeader title="Preferences" />
      <Card style={{ paddingVertical: 0 }}>
        <Row title="Look" subtitle={LOOK_INFO[t.look].name} onPress={() => router.push('/look')} right={<T muted>›</T>} />
        <Row title="Categories" subtitle="Add your own, rename, pick emoji & colour" onPress={() => router.push('/categories')} right={<T muted>›</T>} />
        <Row title="Budgets" subtitle="Monthly limits for all spending or a category" onPress={() => router.push('/budgets')} right={<T muted>›</T>} />
        <Row title="Bills, recurring & rules" subtitle="Inbox, repeating bills, auto-categorise rules" onPress={() => router.navigate('/bills')} right={<T muted>›</T>} />
        <Row title="Notifications" subtitle="Bills due, settle-up nudge, weekly summary, quiet hours" onPress={() => router.push('/notifications')} right={<T muted>›</T>} />
        {Platform.OS === 'android' ? (
          <Row title="Auto-capture payments" subtitle="Google Pay, PhonePe, bank apps and bank SMS → Bills inbox" onPress={() => router.push('/autocapture')} right={<T muted>›</T>} />
        ) : null}
        {Platform.OS === 'android' ? (
          <Row title="Bank SMS" subtitle="Bank and UPI messages, new and older ones → Bills inbox" onPress={() => router.push('/sms-capture')} right={<T muted>›</T>} />
        ) : null}
        <Row title="Privacy & security" subtitle="App lock, hide in recent apps, erase data" onPress={() => router.push('/security')} right={<T muted>›</T>} />
        <Row title="Privacy policy" subtitle="What Hisaab keeps and shares (opens the web)" onPress={() => void Linking.openURL(PRIVACY_POLICY_URL)} right={<T muted>›</T>} />
      </Card>
      <Card style={{ marginTop: space.sm }}>
        <T variant="h3">Base currency: {base}</T>
        {canChangeBase ? (
          <>
            <T variant="small" muted style={{ marginBottom: space.sm }}>
              Totals and insights are shown in this currency. Pick it before you start; it’s fixed once you record money.
            </T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {SUPPORTED_CURRENCIES.map((c) => (
                <Chip key={c} label={c} active={c === base} onPress={() => setBase(c)} />
              ))}
            </View>
          </>
        ) : (
          <T variant="small" muted>
            Totals and insights are shown in {base}. Expenses in other currencies keep the exchange rate from the day you added them.
          </T>
        )}
      </Card>

      <SectionHeader title="Your data" />
      <Card>
        <T>
          {plural(counts.expenses, 'expense')} · {plural(counts.incomes, 'income')} · {plural(counts.groups, 'group')} · {plural(counts.people, 'person', 'people')}
        </T>
        <T muted style={{ marginTop: space.sm }}>
          {auth.user ? 'Everything is on this phone, and backed up to your account.' : 'Everything is stored on this phone. No account needed.'} No ads, no tracking. Export it any time, in full.
        </T>
        <Button title="Export expenses (CSV)" variant="secondary" loading={busy === 'expenses'} onPress={() => runExport('expenses')} style={{ marginTop: space.md }} />
        <Button title="Export income (CSV)" variant="secondary" loading={busy === 'incomes'} onPress={() => runExport('incomes')} style={{ marginTop: space.sm }} />
        <Button title="Export full backup (JSON)" variant="secondary" loading={busy === 'backup'} onPress={() => runExport('backup')} style={{ marginTop: space.sm }} />
        <Button title="Monthly statement (PDF)" variant="secondary" onPress={() => router.push('/statement')} style={{ marginTop: space.sm }} />
        <Button title="Import expenses (CSV)" variant="secondary" onPress={() => router.push('/import')} style={{ marginTop: space.sm }} />
        <T variant="small" muted style={{ marginTop: space.sm }}>
          CSV opens in Excel, Google Sheets or Numbers. The JSON backup has every group, expense, payment and edit. The words of bank messages aren’t in it: Hisaab doesn’t keep them.
        </T>
      </Card>

      <SectionHeader title="About" />
      <T muted>Hisaab {Constants.expoConfig?.version ?? ''} · free forever. Every feature is unlocked: analytics, search, exports, recurring bills. No premium tier.</T>
      <SectionHeader title="Diagnostics" />
      <Card>
        <T variant="small" muted>
          If something misbehaves, share this log with the developer. It holds app events and errors from this phone only; nothing is sent unless you share it.
        </T>
        <LogActions tint={t.primary} textColor={t.text} />
      </Card>
    </Screen>
  );
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
