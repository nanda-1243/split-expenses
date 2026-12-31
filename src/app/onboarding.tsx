import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { getDb } from '../db/client';
import { getSelfPersonId } from '../db/repo/common';
import { getPerson, updatePerson } from '../db/repo/people';
import { isValidVpa } from '../domain/upi';
import { DEFAULT_SELF_NAME, markOnboarded } from '../features/onboarding/gate';
import { hapticSuccess } from '../lib/haptics';
import { isSyncConfigured } from '../lib/supabase';
import { Button, Card, Field, Labelled, Screen, T } from '../ui/components';
import { chooseLook, getLook } from '../ui/look';
import { LookPicker } from '../ui/LookPicker';
import { space, useTheme } from '../ui/theme';

type Step = 0 | 1 | 2 | 3;
const STEPS = 4;

/** Leave onboarding for Home, optionally opening a first screen on top of it. */
function finish(next?: '/group/new' | '/balances?add=1' | '/join' | '/tutorial') {
  markOnboarded(getDb().db);
  router.replace('/');
  if (next) router.push(next);
}

export default function Onboarding() {
  const t = useTheme();
  const db = getDb().db;
  const [step, setStep] = useState<Step>(0);
  const [selfId] = useState(() => getSelfPersonId(db));
  const [name, setName] = useState(() => {
    const n = getPerson(db, selfId)?.displayName ?? '';
    return n === DEFAULT_SELF_NAME ? '' : n;
  });
  const [upi, setUpi] = useState(() => getPerson(db, selfId)?.upiVpa ?? '');
  const upiBad = !!upi.trim() && !isValidVpa(upi.trim());

  const saveProfile = () => {
    const trimmed = name.trim();
    if (trimmed || upi.trim()) {
      updatePerson(db, selfId, { displayName: trimmed || DEFAULT_SELF_NAME, upiVpa: upi.trim() || null, phone: getPerson(db, selfId)?.phone ?? null });
      hapticSuccess();
    }
    setStep(3);
  };

  return (
    <Screen edges={['top', 'bottom']}>
      {/* No coloured band here: the clock sits on the page itself. */}
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.xl }}>
        <Progress step={step} />
        <Pressable
          onPress={() => finish()}
          accessibilityRole="button"
          accessibilityLabel="Skip setup"
          hitSlop={12}
          style={{ paddingVertical: space.sm, paddingHorizontal: space.md }}
        >
          <T color={t.primary} style={{ fontWeight: '600' }}>
            Skip
          </T>
        </Pressable>
      </View>

      {step === 0 && (
        <View style={{ gap: space.lg }}>
          <View
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            style={{ width: 72, height: 72, borderRadius: t.radius.lg, backgroundColor: t.chipActive, alignItems: 'center', justifyContent: 'center' }}
          >
            <T variant="h1">₹</T>
          </View>
          <T variant="h1" header>
            Your money, your ledger
          </T>
          <T muted>Track what you spend, split bills with friends and see where it all goes.</T>
          <Card style={{ gap: space.md }}>
            <Point emoji="🆓" title="Free, all of it" body="Insights, exports, search and splitting. No ads, no plans, no limits." />
            <Point emoji="📴" title="Works offline" body="Everything is saved on this phone first. No account needed." />
            <Point emoji="🔒" title="Stays on your phone" body="Hisaab uploads nothing unless you turn on sync to share groups." />
          </Card>
          <Button title="Get started" onPress={() => setStep(1)} />
        </View>
      )}

      {step === 1 && (
        <View style={{ gap: space.md }}>
          <T variant="h1" header>
            Pick a look
          </T>
          <T muted>You can change it any time in Settings.</T>
          <LookPicker />
          <Button
            title="Use this look"
            onPress={() => {
              chooseLook(db, getLook());
              setStep(2);
            }}
          />
        </View>
      )}

      {step === 2 && (
        <View style={{ gap: space.sm }}>
          <T variant="h1" header>
            What should friends call you?
          </T>
          <T muted style={{ marginBottom: space.md }}>
            Shown in shared groups and on payment requests.
          </T>
          <Field label="Your name" placeholder="e.g. Priya" value={name} onChangeText={setName} autoFocus autoCapitalize="words" returnKeyType="next" />
          <Field
            label="UPI ID (optional)"
            placeholder="name@okicici"
            value={upi}
            onChangeText={setUpi}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
          />
          {upiBad ? (
            <T color={t.danger} accessibilityLiveRegion="polite">
              That doesn’t look like a UPI ID (format: name@bank).
            </T>
          ) : (
            <T variant="small" muted>
              With a UPI ID, friends can pay you back in one tap.
            </T>
          )}
          <Button title="Continue" onPress={saveProfile} disabled={upiBad} style={{ marginTop: space.lg }} />
        </View>
      )}

      {step === 3 && (
        <View style={{ gap: space.md }}>
          <T variant="h1" header>
            {name.trim() ? `Hi ${name.trim().split(/\s+/)[0]}, where to start?` : 'Where to start?'}
          </T>
          <T muted>You can do all of these later from Home.</T>
          <Choice emoji="✨" title="Show me how it works" body="A two-minute practice trip. Nothing in it is saved." onPress={() => finish('/tutorial')} />
          {isSyncConfigured() ? <Choice emoji="💌" title="Join with an invite" body="A friend sent you a message with a link to their group." onPress={() => finish('/join')} /> : null}
          <Choice emoji="👥" title="Create a group" body="A trip, your flat, a dinner: split costs with several people." onPress={() => finish('/group/new')} />
          <Choice emoji="🤝" title="Add a friend" body="Keep a running balance with one person." onPress={() => finish('/balances?add=1')} />
          <Choice emoji="📒" title="Just track my own spending" body="Personal expenses, income, budgets and insights." onPress={() => finish()} />
        </View>
      )}
    </Screen>
  );
}

function Progress({ step }: { step: Step }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={`Step ${step + 1} of ${STEPS}`} style={{ flexDirection: 'row', gap: 6 }}>
      {Array.from({ length: STEPS }, (_, i) => (
        <View key={i} style={{ width: i === step ? 24 : 8, height: 8, borderRadius: 4, backgroundColor: i <= step ? t.primary : t.chip }} />
      ))}
    </View>
  );
}

function Point({ emoji, title, body }: { emoji: string; title: string; body: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: space.md }} accessible accessibilityLabel={`${title}. ${body}`}>
      <Labelled variant="h2" text={emoji} />
      <View style={{ flex: 1 }}>
        <T variant="h3">{title}</T>
        <T variant="small" muted>
          {body}
        </T>
      </View>
    </View>
  );
}

function Choice({ emoji, title, body, onPress }: { emoji: string; title: string; body: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${body}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        padding: space.lg,
        borderRadius: t.radius.lg,
        borderWidth: 1,
        borderColor: t.inputBorder,
        backgroundColor: t.form.groups === 'block' ? t.panel : 'transparent',
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Labelled variant="h1" text={emoji} />
      <View style={{ flex: 1 }}>
        <T variant="h3">{title}</T>
        <T variant="small" muted>
          {body}
        </T>
      </View>
      <T muted>›</T>
    </Pressable>
  );
}
