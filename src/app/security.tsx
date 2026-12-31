/**
 * Privacy & security: app lock, hide in recent apps, where data lives, and erase.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, Platform, View } from 'react-native';
import { getDb } from '../db/client';
import { blockedPeople, unblockPerson } from '../db/repo/messages';
import { useDbQuery } from '../hooks/useDbQuery';
import { authenticate, checkLockAvailability } from '../features/lock/device';
import { LOCK_TIMEOUTS, LOCK_TIMEOUT_LABELS, unlockAction, withLockEnabled, type LockAvailability } from '../features/lock/logic';
import { setLockNotice, setLockPrefs, useLockNotice, useLockPrefs } from '../features/lock/store';
import { erasePhone } from '../sync/erase';
import { signOut, useAuth } from '../sync/auth';
import { Button, Card, Chip, Field, Screen, SectionHeader, T, Toggle } from '../ui/components';
import { notify } from '../ui/confirm';
import { space, useTheme } from '../ui/theme';

function ToggleRow({ title, subtitle, value, onChange, disabled }: { title: string; subtitle: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
      <View style={{ flex: 1 }}>
        <T variant="h3">{title}</T>
        <T variant="small" muted>
          {subtitle}
        </T>
      </View>
      <Toggle accessibilityLabel={title} value={value} onValueChange={onChange} disabled={disabled} />
    </View>
  );
}

export default function SecurityScreen() {
  const t = useTheme();
  const prefs = useLockPrefs();
  const notice = useLockNotice();
  const auth = useAuth();
  const blocked = useDbQuery((db) => blockedPeople(db));
  const [availability, setAvailability] = useState<LockAvailability | null>(null);
  const [lockError, setLockError] = useState<string | null>(null);
  const [eraseText, setEraseText] = useState('');
  const [erasing, setErasing] = useState(false);
  const isWeb = Platform.OS === 'web';

  // Re-check when the user comes back from the phone's settings (they may have set up a PIN).
  useEffect(() => {
    let alive = true;
    const check = () =>
      void checkLockAvailability().then((a) => {
        if (alive) setAvailability(a);
      });
    check();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  const toggleLock = async (on: boolean) => {
    setLockError(null);
    if (!on) {
      setLockPrefs(withLockEnabled(prefs, false));
      return;
    }
    // Prove the phone can actually unlock before turning the lock on.
    const action = unlockAction(await authenticate('Confirm it’s you to turn on App lock'));
    if (action.kind === 'unlocked') {
      setLockPrefs(withLockEnabled(prefs, true));
      setLockNotice(null);
    } else if (action.kind === 'disable_lock') {
      setLockError(action.notice);
    } else if (action.message) {
      setLockError(action.message);
    }
  };

  const erase = async () => {
    setErasing(true);
    try {
      // Signed in: stop syncing first, or the next pull would bring everything straight back.
      if (auth.user) await signOut();
      erasePhone(getDb().db);
      setEraseText('');
      notify('Erased', 'Everything on this phone has been deleted.');
      router.replace('/');
    } catch (e) {
      notify('Couldn’t erase', e instanceof Error ? e.message : String(e));
    } finally {
      setErasing(false);
    }
  };

  const canLock = availability?.canLock === true;
  return (
    <Screen edges={['bottom']}>
      {notice ? (
        <Card style={{ marginTop: space.md, borderColor: t.owe, borderWidth: 1 }}>
          <T>{notice}</T>
          <Button title="OK" variant="ghost" onPress={() => setLockNotice(null)} style={{ marginTop: space.sm, alignSelf: 'flex-start' }} />
        </Card>
      ) : null}

      <SectionHeader title="App lock" />
      <Card>
        {isWeb ? (
          <T muted>App lock and hiding from recent apps are available in the Android and iOS app.</T>
        ) : (
          <>
            <ToggleRow
              title="Lock Hisaab"
              subtitle={
                availability === null
                  ? 'Checking this phone…'
                  : canLock
                    ? 'Ask for your fingerprint, face or phone PIN when opening the app.'
                    : (availability as { reason: string }).reason
              }
              value={prefs.enabled}
              onChange={(v) => void toggleLock(v)}
              disabled={!canLock && !prefs.enabled}
            />
            {lockError ? <T color={t.danger}>{lockError}</T> : null}
            {prefs.enabled ? (
              <View style={{ marginTop: space.sm }}>
                <T variant="small" muted style={{ marginBottom: space.xs }}>
                  Lock again after leaving the app
                </T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  {LOCK_TIMEOUTS.map((k) => (
                    <Chip key={k} label={LOCK_TIMEOUT_LABELS[k]} active={prefs.timeout === k} onPress={() => setLockPrefs({ ...prefs, timeout: k })} />
                  ))}
                </View>
              </View>
            ) : null}
            <ToggleRow
              title="Hide in recent apps"
              subtitle={
                Platform.OS === 'android'
                  ? 'Blank preview in the app switcher. Also blocks screenshots and screen recording.'
                  : 'Blurs the app-switcher preview and blocks screen recording.'
              }
              value={prefs.hideInRecents}
              onChange={(v) => setLockPrefs({ ...prefs, hideInRecents: v })}
            />
          </>
        )}
      </Card>

      <SectionHeader title="Where your data lives" />
      <Card style={{ gap: space.sm }}>
        <T>Everything you enter is stored in a database on this phone. The app works fully offline.</T>
        <T muted variant="small">
          {!auth.configured
            ? 'Sync isn’t set up in this build, so Hisaab sends nothing anywhere unless you export or share it.'
            : auth.user
              ? 'You’re signed in to sync: a copy goes to the Supabase project this app is set up with, and to nothing else. Friends only see groups you share with them.'
              : 'If you sign in to sync, a copy goes to the Supabase project this app is set up with, and to nothing else.'}
        </T>
        <T muted variant="small">
          Bank messages are read on this phone. Hisaab keeps what it reads from one, like the amount and who was paid, but never its words.
        </T>
        {Platform.OS === 'android' ? (
          <T muted variant="small">
            If Android’s own backup is on, Google keeps a copy of the app’s data for you, to bring it back on a new phone. The photo for shared pictures, messages Hisaab hasn’t read yet and the app’s log are left out. You turn it on or off in Android’s settings.
          </T>
        ) : null}
        <T muted variant="small">
          Group chat messages and expense comments sync to the members of that group, like its expenses. A deleted message is removed from everyone’s phone on their next sync.
        </T>
      </Card>

      <SectionHeader title="Blocked people" />
      <Card style={{ gap: space.sm }}>
        {blocked.length === 0 ? (
          <T muted variant="small">
            Nobody. Block someone from a chat message to hide their messages and comments on this phone.
          </T>
        ) : (
          blocked.map((b) => (
            <View key={b.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
              <T style={{ flex: 1 }} numberOfLines={1}>
                {b.name}
              </T>
              <Chip label="Unblock" onPress={() => unblockPerson(getDb().db, b.id)} accessibilityLabel={`Unblock ${b.name}`} />
            </View>
          ))
        )}
        <T muted variant="small">
          Blocking only changes what you see. They aren’t told, and shared expenses and balances are unchanged.
        </T>
      </Card>

      <SectionHeader title="What Hisaab never does" />
      <Card style={{ gap: space.xs }}>
        <T>• No ads, no analytics, no tracking SDKs.</T>
        <T>• No account needed. Sign-in is only for sync.</T>
        <T>• No paywalls or upsells: every feature is free.</T>
        <T muted variant="small" style={{ marginTop: space.xs }}>
          Network use: exchange rates from the European Central Bank (only when you use another currency) and, if you sign in, your own sync server.
        </T>
      </Card>

      <SectionHeader title="Erase" />
      <Card style={{ gap: space.sm }}>
        <T>Delete every group, expense, settle-up, income, bill and rule on this phone. This can’t be undone.</T>
        {auth.user ? (
          <T color={t.owe} variant="small">
            You’re signed in: you’ll be signed out first. Your synced copy stays on your sync server; sign in again later to download it.
          </T>
        ) : (
          <T muted variant="small">
            Export a backup first (You & settings → Your data) if you might want it back.
          </T>
        )}
        <Field
          label="Type ERASE to confirm"
          accessibilityLabel="Type ERASE to confirm"
          autoCapitalize="characters"
          autoCorrect={false}
          value={eraseText}
          onChangeText={setEraseText}
        />
        <Button
          title={erasing ? 'Erasing…' : 'Erase all data on this phone'}
          variant="danger"
          disabled={eraseText.trim() !== 'ERASE' || erasing}
          onPress={() => void erase()}
        />
      </Card>
    </Screen>
  );
}
