/**
 * Invite links: hisaab://join?t=<token> (expo-router maps it to this route).
 * A friend added you to a group by name; joining links that name to your account, so you see the
 * group and your balance on your own phone. The link is one person's invite or the whole group's.
 * Opened without a token (Groups → Join with an invite), it takes a pasted message instead.
 *
 * This screen gets you signed in; src/features/sync/InviteSteps.tsx says whose invite it is and joins.
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { InviteSteps } from '../features/sync/InviteSteps';
import { parseInvite } from '../features/sync/inviteText';
import { maskEmail } from '../sync/account';
import { useAuth } from '../sync/auth';
import { Button, Card, Field, Screen, T } from '../ui/components';
import { space, useTheme } from '../ui/theme';

export default function JoinScreen() {
  const t = useTheme();
  const auth = useAuth();
  const raw = useLocalSearchParams<{ t?: string }>();
  const [pasted, setPasted] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const token = pasted ?? (Array.isArray(raw.t) ? raw.t[0] : raw.t)?.trim() ?? '';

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
        <T>Sign in first. Then you’ll see who this invite is for, before you join anything.</T>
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
  }

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: 'Join group' }} />
      {body ? (
        <Card>
          <T variant="h3" header style={{ marginBottom: space.sm }}>
            {token ? 'You’re invited' : 'Join with an invite'}
          </T>
          {body}
        </Card>
      ) : (
        // key: another invite opened on top of this one starts over
        <InviteSteps key={token} token={token} />
      )}
      {error ? (
        <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ marginTop: space.md }}>
          <T color={t.danger}>{error}</T>
        </View>
      ) : null}
    </Screen>
  );
}
