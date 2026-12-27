/**
 * Account & sync. Optional: the app works fully without an account. Signing in
 * (email + a code sent to it) adds backup, multi-phone sync and shared groups.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { maskEmail } from '../sync/account';
import { deleteAccount, eraseAndUseCurrentAccount, isValidEmail, sendEmailCode, signOut, useAuth, verifyEmailCode, type AuthError } from '../sync/auth';
import { syncNow, useSyncStatus } from '../sync/index';
import { syncStatusLine } from '../features/sync/statusText';
import { useNow } from '../features/sync/useNow';
import { Button, Card, Field, SectionHeader, Screen, T } from '../ui/components';
import { confirmAction, notify } from '../ui/confirm';
import { space, useTheme } from '../ui/theme';

const ERROR_TEXT: Record<AuthError, string> = {
  not_configured: 'Sync isn’t set up in this build.',
  invalid_email: 'That doesn’t look like an email address.',
  invalid_code: 'That code didn’t work. Check the latest email and try again.',
  expired_code: 'That code has expired. Send a new one.',
  rate_limited: 'Too many attempts. Wait a minute, then try again.',
  network: 'Can’t reach the server. Check your connection and try again.',
  unknown: 'Something went wrong. Please try again.',
};

const ERASE_WORD = 'ERASE';
const DELETE_WORD = 'DELETE';
/** Supabase projects send codes of 6 to 10 digits, depending on their settings. */
const MAX_CODE = 10;

export default function AccountScreen() {
  const auth = useAuth();
  const params = useLocalSearchParams<{ next?: string }>();

  if (!auth.configured) return <NotConfigured />;
  if (!auth.ready) {
    return (
      <Screen edges={['bottom']}>
        <T muted>Checking your account…</T>
      </Screen>
    );
  }
  if (!auth.user) return <SignIn next={typeof params.next === 'string' ? params.next : undefined} />;
  if (auth.blocked) return <Blocked boundEmail={auth.blocked.boundEmail} email={auth.user.email ?? null} />;
  return <SignedIn email={auth.user.email ?? null} />;
}

function NotConfigured() {
  return (
    <Screen edges={['bottom']}>
      <Card>
        <T variant="h3">Sync isn’t set up in this build</T>
        <T muted style={{ marginTop: space.sm }}>
          Everything works offline: your groups, expenses, insights and exports live on this phone. Sync adds backup, using
          the app on more than one phone, and friends seeing your shared groups.
        </T>
        <T variant="small" muted style={{ marginTop: space.md }}>
          To turn it on, build the app with EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY pointing at your own
          free Supabase project (see the README).
        </T>
      </Card>
    </Screen>
  );
}

function SignIn({ next }: { next?: string }) {
  const t = useTheme();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const send = async () => {
    setError(null);
    setInfo(null);
    if (!isValidEmail(email)) return setError(ERROR_TEXT.invalid_email);
    setBusy(true);
    const res = await sendEmailCode(email);
    setBusy(false);
    if (!res.ok) return setError(ERROR_TEXT[res.error]);
    setStep('code');
    setCode('');
    setInfo(`We sent a code to ${email.trim()}. It can take a minute; check spam too.`);
  };

  const verify = async () => {
    setError(null);
    setBusy(true);
    const res = await verifyEmailCode(email, code);
    setBusy(false);
    if (!res.ok) return setError(ERROR_TEXT[res.error]);
    // Came here from an invite link: go back and finish joining.
    if (next?.startsWith('/')) router.replace(next as never);
  };

  return (
    <Screen edges={['bottom']}>
      <Card>
        <T variant="h3">Back up and share, if you want</T>
        <T muted style={{ marginTop: space.sm }}>
          Sign in to back up your ledger, use it on more than one phone, and let friends see the groups you share. Without an
          account, everything keeps working on this phone.
        </T>
        <T variant="small" muted style={{ marginTop: space.sm }}>
          Synced data is stored on the server run by Hisaab’s developer. Friends see only the groups they share with you, never
          your personal expenses or income.
        </T>
      </Card>

      <SectionHeader title={step === 'email' ? 'Sign in with email' : 'Enter the code'} />
      {step === 'email' ? (
        <>
          <Field
            accessibilityLabel="Email address"
            placeholder="you@example.com"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            onSubmitEditing={send}
            returnKeyType="send"
          />
          <Button title="Email me a code" onPress={send} loading={busy} disabled={!email.trim()} />
          <T variant="small" muted style={{ marginTop: space.sm }}>
            No password. We only use your email to sign you in.
          </T>
        </>
      ) : (
        <>
          {info ? <T style={{ marginBottom: space.sm }}>{info}</T> : null}
          <Field
            accessibilityLabel="Code from the email"
            placeholder="123456"
            value={code}
            onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, MAX_CODE))}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            maxLength={MAX_CODE}
            onSubmitEditing={verify}
          />
          <Button title="Verify" onPress={verify} loading={busy} disabled={code.length < 6} />
          <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm }}>
            <Button title="Send a new code" variant="ghost" onPress={send} disabled={busy} style={{ flex: 1 }} />
            <Button
              title="Different email"
              variant="ghost"
              onPress={() => {
                setStep('email');
                setError(null);
                setInfo(null);
              }}
              style={{ flex: 1 }}
            />
          </View>
        </>
      )}
      {error ? (
        <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ marginTop: space.sm }}>
          <T color={t.danger}>{error}</T>
        </View>
      ) : null}
    </Screen>
  );
}

function SignedIn({ email }: { email: string | null }) {
  const t = useTheme();
  const status = useSyncStatus();
  const now = useNow();
  const [busy, setBusy] = useState(false);

  const sync = async () => {
    setBusy(true);
    try {
      await syncNow();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen edges={['bottom']}>
      <Card>
        <T variant="small" muted>
          Signed in as
        </T>
        <T variant="h3">{email ?? 'your account'}</T>
        <View accessibilityLiveRegion="polite" style={{ marginTop: space.md }}>
          <T>{syncStatusLine(status, now)}</T>
        </View>
        {status.lastError && (status.phase === 'error' || status.rejected > 0) ? (
          <T variant="small" color={t.danger} style={{ marginTop: space.xs }}>
            {status.lastError}
          </T>
        ) : null}
        {status.rejected > 0 ? (
          <T variant="small" muted style={{ marginTop: space.xs }}>
            They stay on this phone and are retried on every sync.
          </T>
        ) : null}
      </Card>
      <Button title="Sync now" onPress={sync} loading={busy || status.phase === 'syncing'} style={{ marginTop: space.md }} />

      <SectionHeader title="What syncs" />
      <Card>
        <T muted>
          Groups, people, expenses, settle-ups, receipts, chat, income, budgets, rules, recurring bills and custom categories.
          Bank SMS and payment notifications stay on this phone and are never uploaded.
        </T>
      </Card>

      <Button
        title="Sign out"
        variant="ghost"
        style={{ marginTop: space.lg }}
        onPress={() =>
          confirmAction('Sign out?', 'Your data stays on this phone. Sign in again any time to resume syncing.', 'Sign out', () => {
            void signOut();
          })
        }
      />
      <DeleteAccount />
    </Screen>
  );
}

function DeleteAccount() {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setError(null);
    setBusy(true);
    const res = await deleteAccount();
    setBusy(false);
    if (!res.ok) return setError(res.error === 'network' ? ERROR_TEXT.network : 'Couldn’t delete the account. Nothing was changed on this phone. Please try again.');
    notify('Account deleted', 'Your account and personal data are gone from the server. This phone keeps its own copy.');
  };

  if (!open) return <Button title="Delete account…" variant="ghost" onPress={() => setOpen(true)} />;
  return (
    <Card style={{ marginTop: space.md }}>
      <T color={t.danger} variant="h3">
        Delete your account?
      </T>
      <T muted style={{ marginTop: space.xs }}>
        Deleted from the server for good: your sign-in, personal expenses, income, budgets, rules, chat messages, and groups no
        friend has joined.
      </T>
      <T muted style={{ marginTop: space.sm }}>
        Kept for your friends: the bills in groups they joined, because their balances depend on them. You appear there by name
        only, without your phone, email or UPI ID.
      </T>
      <T muted style={{ marginTop: space.sm, marginBottom: space.sm }}>
        This phone keeps its own copy of everything. Type {DELETE_WORD} to confirm.
      </T>
      <Field accessibilityLabel={`Type ${DELETE_WORD} to confirm`} value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} />
      <Button title="Delete account" variant="danger" loading={busy} disabled={typed.trim() !== DELETE_WORD} onPress={run} />
      <Button
        title="Cancel"
        variant="ghost"
        disabled={busy}
        onPress={() => {
          setOpen(false);
          setTyped('');
          setError(null);
        }}
        style={{ marginTop: space.xs }}
      />
      {error ? (
        <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ marginTop: space.sm }}>
          <T color={t.danger}>{error}</T>
        </View>
      ) : null}
    </Card>
  );
}

function Blocked({ boundEmail, email }: { boundEmail: string | null; email: string | null }) {
  const t = useTheme();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');

  return (
    <Screen edges={['bottom']}>
      <Card>
        <T variant="h3">This phone belongs to another account</T>
        <T muted style={{ marginTop: space.sm }}>
          The data on this phone is synced with {maskEmail(boundEmail)}. You signed in as {email ?? 'a different account'}. To
          keep two people’s money separate, Hisaab won’t mix them.
        </T>
      </Card>

      <SectionHeader title="Choose one" />
      <Button title="Sign out and use the other account" onPress={() => void signOut()} />
      <T variant="small" muted style={{ marginTop: space.xs, marginBottom: space.lg }}>
        Nothing is changed. Sign back in as {maskEmail(boundEmail)} to keep syncing.
      </T>

      {!confirming ? (
        <Button title="Erase this phone’s data…" variant="ghost" onPress={() => setConfirming(true)} />
      ) : (
        <Card>
          <T color={t.danger} variant="h3">
            Erase everything on this phone?
          </T>
          <T muted style={{ marginTop: space.xs, marginBottom: space.sm }}>
            Groups, expenses, income, drafts and settings on this phone are deleted. Anything already synced to{' '}
            {maskEmail(boundEmail)} stays in that account. Then {email ?? 'this account'} starts fresh here. Type {ERASE_WORD} to
            confirm.
          </T>
          <Field accessibilityLabel={`Type ${ERASE_WORD} to confirm`} value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} />
          <Button title="Erase and continue" variant="danger" disabled={typed.trim() !== ERASE_WORD} onPress={eraseAndUseCurrentAccount} />
          <Button
            title="Cancel"
            variant="ghost"
            onPress={() => {
              setConfirming(false);
              setTyped('');
            }}
            style={{ marginTop: space.xs }}
          />
        </Card>
      )}
    </Screen>
  );
}
