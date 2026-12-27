/**
 * Invite links: hisaab://join?t=<token> (expo-router maps it to this route).
 * A friend added you to a group by name; joining links that placeholder to
 * your account so you see the group and your balance on your own phone.
 * Opened without a token (Groups → Join with an invite), it takes a pasted invite instead.
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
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

  const join = async () => {
    const transport = getTransport();
    if (!transport) return setError('Sync isn’t ready yet. Try again in a moment.');
    setError(null);
    setBusy(true);
    try {
      const res = await transport.claimInvite(token);
      await syncNow().catch(() => undefined); // pull the group now; the group screen also updates when sync lands
      router.replace(`/group/${res.group_id}`);
    } catch (e) {
      setError(claimErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  const acceptPaste = () => {
    const found = parseInvite(text);
    setError(found ? null : 'There’s no invite in that text. Copy the whole message your friend sent and paste it here.');
    setPasted(found);
  };

  let body;
  if (!auth.configured) {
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
          {token ? 'You’re invited 👋' : 'Join with an invite'}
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
