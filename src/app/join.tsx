/**
 * Invite links: hisaab://join?t=<token> (expo-router maps it to this route).
 * A friend added you to a group by name; joining links that placeholder to
 * your account so you see the group and your balance on your own phone.
 * Opened without a token (Groups → Join with an invite), it takes a pasted invite instead.
 *
 * Joining merges you into that placeholder, so your name becomes the friend's spelling of it. If you
 * already had a name of your own, you choose which of the two everyone sees; the choice syncs.
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { getDb } from '../db/client';
import { getSelfPersonId } from '../db/repo/common';
import { NameChoice } from '../features/profile/NameChoice';
import { compareSelfName, selfName, setSelfName } from '../features/profile/selfName';
import { maskEmail } from '../sync/account';
import { useAuth } from '../sync/auth';
import { getTransport, syncNow } from '../sync/index';
import { claimErrorText, parseInvite } from '../features/sync/inviteText';
import { Button, Card, Field, Screen, T } from '../ui/components';
import { space, useTheme } from '../ui/theme';

export default function JoinScreen() {
  const t = useTheme();
  const auth = useAuth();
  const raw = useLocalSearchParams<{ t?: string }>();
  const [pasted, setPasted] = useState<string | null>(null);
  const [text, setText] = useState('');
  const token = pasted ?? (Array.isArray(raw.t) ? raw.t[0] : raw.t)?.trim() ?? '';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Your name before joining, kept across retries: a background sync may do the merge in between. */
  const nameBefore = useRef<string | null | undefined>(undefined);
  const [naming, setNaming] = useState<{ groupId: string; mine: string; offered: string } | null>(null);
  const [name, setName] = useState<string | null>(null);

  const join = async () => {
    const transport = getTransport();
    if (!transport) return setError('Sync isn’t ready yet. Try again in a moment.');
    setError(null);
    setBusy(true);
    try {
      if (nameBefore.current === undefined) nameBefore.current = selfName(getDb().db);
      const res = await transport.claimInvite(token);
      await syncNow(); // pull the group now; never rejects
      const { db } = getDb();
      if (getSelfPersonId(db) !== res.person_id) {
        // Joined on the server, but the group isn't on this phone yet. Claiming again is harmless.
        return setError('You’ve joined, but the group couldn’t be downloaded. Check your connection and tap Join group again.');
      }
      const mine = nameBefore.current;
      const offered = selfName(db);
      if (mine && offered && compareSelfName(mine, offered) === 'ask') return setNaming({ groupId: res.group_id, mine, offered });
      if (mine && !offered) setSelfName(db, mine);
      router.replace(`/group/${res.group_id}`);
    } catch (e) {
      setError(claimErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  const finish = () => {
    if (!naming || !name) return;
    setSelfName(getDb().db, name);
    void syncNow(); // tell the group; if this fails, the scheduler retries
    router.replace(`/group/${naming.groupId}`);
  };

  const acceptPaste = () => {
    const found = parseInvite(text);
    setError(found ? null : 'There’s no invite in that text. Copy the whole message your friend sent and paste it here.');
    setPasted(found);
  };

  let body;
  if (naming) {
    body = (
      <>
        <T>You’re in. Your friend added you under a different name.</T>
        <NameChoice mine={naming.mine} offered={naming.offered} from="From the invite" value={name} onChange={setName} />
        <Button title="Open the group" onPress={finish} disabled={!name} style={{ marginTop: space.md }} />
      </>
    );
  } else if (!auth.configured) {
    body = <T>This version of the app can’t join shared groups: sync isn’t set up in this build.</T>;
  } else if (!token) {
    body = (
      <>
        <T style={{ marginBottom: space.md }}>Paste the message your friend sent you.</T>
        <Field accessibilityLabel="Invite message or link" placeholder="hisaab://join?t=…" value={text} onChangeText={(v) => {
            setText(v);
            setError(null);
          }} multiline autoCapitalize="none" autoCorrect={false} style={{ minHeight: 88, textAlignVertical: 'top' }} />
        <Button title="Continue" onPress={acceptPaste} disabled={!text.trim()} />
      </>
    );
  } else if (!auth.ready) {
    body = <T muted>Checking your account…</T>;
  } else if (!auth.user) {
    body = (
      <>
        <T>Sign in to join. Your friend’s group and your balance will show up on this phone, and stay in sync.</T>
        <Button
          title="Sign in to join"
          onPress={() => router.push({ pathname: '/account', params: { next: `/join?t=${encodeURIComponent(token)}` } })}
          style={{ marginTop: space.md }}
        />
      </>
    );
  } else if (auth.blocked) {
    body = (
      <>
        <T>This phone’s data belongs to {maskEmail(auth.blocked.boundEmail)}. Sort out the account first, then open the link again.</T>
        <Button title="Open Account & sync" onPress={() => router.push('/account')} style={{ marginTop: space.md }} />
      </>
    );
  } else {
    body = (
      <>
        <T>You were invited to a shared group. Joining links you to the person your friend added, so their expenses with you appear here.</T>
        <Button title="Join group" onPress={join} loading={busy} style={{ marginTop: space.md }} />
      </>
    );
  }

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: 'Join group' }} />
      <Card>
        <T variant="h3" style={{ marginBottom: space.sm }}>
          {naming ? 'Your name in the group' : token ? 'You’re invited' : 'Join with an invite'}
        </T>
        {body}
      </Card>
      {error ? (
        <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ marginTop: space.md }}>
          <T color={t.danger}>{error}</T>
        </View>
      ) : null}
    </Screen>
  );
}
