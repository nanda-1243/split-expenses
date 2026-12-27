/**
 * Notification settings. Notifications are created on this phone for its owner. Friends' changes
 * arrive through sync; nothing here sends them anything (reminding someone stays the explicit
 * Remind/share action on their balance).
 */
import { format, isToday, isTomorrow } from 'date-fns';
import { useEffect, useState } from 'react';
import { AppState, Switch, View } from 'react-native';
import { getDb } from '../db/client';
import { getSetting } from '../db/repo/common';
import { minorToDecimalString, parseAmountToMinor, type CurrencyCode } from '../domain/money';
import type { NotificationPrefs } from '../features/notifications/planner';
import {
  getPermission,
  isSupported,
  openSystemSettings,
  previewPlan,
  requestPermission,
  sendTestNotification,
  syncScheduledNotifications,
  type PermissionState,
} from '../features/notifications/service';
import { loadPrefs, savePrefs } from '../features/notifications/state';
import { useDbQuery } from '../hooks/useDbQuery';
import { Button, Card, Chip, Field, SectionHeader, Screen, T } from '../ui/components';
import { space, useTheme } from '../ui/theme';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

function ToggleRow({ title, subtitle, value, onChange }: { title: string; subtitle: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
      <View style={{ flex: 1 }}>
        <T variant="h3">{title}</T>
        <T variant="small" muted>
          {subtitle}
        </T>
      </View>
      <Switch accessibilityLabel={title} value={value} onValueChange={onChange} />
    </View>
  );
}

function when(d: Date): string {
  const time = format(d, 'HH:mm');
  if (isToday(d)) return `Today ${time}`;
  if (isTomorrow(d)) return `Tomorrow ${time}`;
  return format(d, 'EEE d MMM, HH:mm');
}

export default function NotificationsScreen() {
  const t = useTheme();
  const supported = isSupported();
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => loadPrefs(getDb().db));
  const base = useDbQuery((db) => getSetting(db, 'base_currency') ?? 'INR', []) as CurrencyCode;
  const [threshold, setThreshold] = useState(() => minorToDecimalString(prefs.nudge.thresholdMinor, base).replace(/\.00$/, ''));
  const [quietStart, setQuietStart] = useState(prefs.quiet.start);
  const [quietEnd, setQuietEnd] = useState(prefs.quiet.end);
  const [permission, setPermission] = useState<PermissionState>(supported ? 'undetermined' : 'unsupported');
  const [note, setNote] = useState<string | null>(null);

  // Permission can change in system settings while we're away: re-read on return.
  useEffect(() => {
    let alive = true;
    const refresh = () => void getPermission().then((p) => alive && setPermission(p));
    refresh();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  const prefsKey = JSON.stringify(prefs);
  const upcoming = useDbQuery((db, me) => previewPlan(db, me), [prefsKey]);

  const apply = async (next: NotificationPrefs, turningOn: boolean) => {
    savePrefs(getDb().db, next);
    setPrefs(next);
    setNote(null);
    if (!supported) return;
    // Ask only in response to the user turning something on, never on our own.
    if (turningOn && permission !== 'granted') {
      const p = await requestPermission();
      setPermission(p);
      if (p !== 'granted') setNote('Notifications are blocked for Hisaab. Allow them in system settings to get these reminders.');
    }
    await syncScheduledNotifications();
  };

  const saveThreshold = () => {
    const minor = parseAmountToMinor(threshold || '0', base);
    if (minor === null) return setNote('Enter an amount like 500.');
    void apply({ ...prefs, nudge: { ...prefs.nudge, thresholdMinor: minor } }, false);
  };
  const saveQuiet = () => {
    if (!HHMM.test(quietStart) || !HHMM.test(quietEnd)) return setNote('Use 24-hour times like 22:00 and 08:00.');
    void apply({ ...prefs, quiet: { ...prefs.quiet, start: quietStart, end: quietEnd } }, false);
  };

  return (
    <Screen edges={['bottom']}>
      {!supported ? (
        <Card>
          <T variant="h3">Notifications are available in the Android/iOS app</T>
          <T variant="small" muted>
            You can set your preferences here; they take effect on your phone.
          </T>
        </Card>
      ) : permission === 'denied' ? (
        <Card style={{ gap: space.sm }}>
          <T variant="h3">Notifications are off for Hisaab</T>
          <T variant="small" muted>
            Your phone is blocking them. Turn them on in system settings, then come back.
          </T>
          <Button title="Open system settings" variant="secondary" onPress={openSystemSettings} />
        </Card>
      ) : permission === 'undetermined' ? (
        <Card style={{ gap: space.sm }}>
          <T variant="small" muted>
            Hisaab hasn’t asked to send notifications yet. It asks once, when you turn one on.
          </T>
          <Button
            title="Allow notifications"
            variant="secondary"
            onPress={() =>
              void requestPermission().then((p) => {
                setPermission(p);
                if (p === 'granted') void syncScheduledNotifications();
              })
            }
          />
        </Card>
      ) : null}

      {note ? (
        <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ marginTop: space.md }}>
          <T color={t.danger}>{note}</T>
        </View>
      ) : null}

      <SectionHeader title="Reminders" />
      <Card>
        <ToggleRow
          title="Repeating bills & income"
          subtitle="The evening before (“Rent due tomorrow”), and the morning of for bills you confirm yourself."
          value={prefs.recurring}
          onChange={(v) => void apply({ ...prefs, recurring: v }, v)}
        />
        <ToggleRow
          title="Budget alerts"
          subtitle="Once when a category budget reaches 80%, and once when it’s used up."
          value={prefs.budgets}
          onChange={(v) => void apply({ ...prefs, budgets: v }, v)}
        />
        <ToggleRow
          title="Group changes"
          subtitle="When a friend adds, changes or deletes a bill or payment in a group you share. Needs sync."
          value={prefs.changes}
          onChange={(v) => void apply({ ...prefs, changes: v }, v)}
        />
        <ToggleRow
          title="Group messages"
          subtitle="New chat messages and comments from your friends. Needs sync."
          value={prefs.messages}
          onChange={(v) => void apply({ ...prefs, messages: v }, v)}
        />
      </Card>

      <SectionHeader title="Nudges & summaries" />
      <Card>
        <ToggleRow
          title="Settle-up nudge"
          subtitle="A weekly note to YOU when friends have owed you money for over a week. Nothing is sent to them."
          value={prefs.nudge.enabled}
          onChange={(v) => void apply({ ...prefs, nudge: { ...prefs.nudge, enabled: v } }, v)}
        />
        {prefs.nudge.enabled && (
          <View style={{ gap: space.sm, paddingBottom: space.sm }}>
            <T variant="small" muted>
              Day (7 pm)
            </T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
              {WEEKDAYS.map((d, i) => (
                <Chip key={d} label={d} active={prefs.nudge.weekday === i} onPress={() => void apply({ ...prefs, nudge: { ...prefs.nudge, weekday: i } }, false)} />
              ))}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
              <View style={{ flex: 1 }}>
                <Field label={`Only when the total is at least (${base})`} accessibilityLabel="Nudge threshold" keyboardType="decimal-pad" value={threshold} onChangeText={setThreshold} />
              </View>
              <Button title="Save" variant="secondary" onPress={saveThreshold} />
            </View>
          </View>
        )}
        <ToggleRow
          title="Weekly summary"
          subtitle="Sunday 7 pm: what you spent this week compared with your usual week. Off unless you want it."
          value={prefs.weekly.enabled}
          onChange={(v) => void apply({ ...prefs, weekly: { enabled: v } }, v)}
        />
      </Card>

      <SectionHeader title="Quiet hours" />
      <Card>
        <ToggleRow
          title="Quiet hours"
          subtitle="Anything due in this window waits until it ends."
          value={prefs.quiet.enabled}
          onChange={(v) => void apply({ ...prefs, quiet: { ...prefs.quiet, enabled: v } }, false)}
        />
        {prefs.quiet.enabled && (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, paddingBottom: space.sm }}>
            <View style={{ flex: 1 }}>
              <Field label="From" accessibilityLabel="Quiet hours start" placeholder="22:00" value={quietStart} onChangeText={setQuietStart} />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Until" accessibilityLabel="Quiet hours end" placeholder="08:00" value={quietEnd} onChangeText={setQuietEnd} />
            </View>
            <Button title="Save" variant="secondary" onPress={saveQuiet} />
          </View>
        )}
      </Card>

      <SectionHeader title="Coming up" />
      <Card>
        {upcoming.length === 0 ? (
          <T variant="small" muted>
            Nothing scheduled. Reminders appear here as bills come due.
          </T>
        ) : (
          upcoming.slice(0, 10).map((n) => (
            <View key={n.id} style={{ paddingVertical: space.xs }}>
              <T>{n.title}</T>
              <T variant="small" muted>
                {when(n.triggerAt)} · {n.body}
              </T>
            </View>
          ))
        )}
      </Card>

      {supported && permission === 'granted' && (
        <Button title="Send a test notification" variant="ghost" onPress={() => void sendTestNotification()} style={{ marginTop: space.md }} />
      )}
      <T variant="small" muted style={{ marginTop: space.md }}>
        Notifications are written on this phone. When you change a shared group, your friends’ phones are told only that something changed, never what. To remind a friend, use Remind on their balance.
      </T>
    </Screen>
  );
}
