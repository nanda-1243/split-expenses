import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { getDb } from '../../db/client';
import { createGroup, GROUP_TYPE_EMOJI, getOrCreateDirectGroup } from '../../db/repo/groups';
import { createPerson } from '../../db/repo/people';
import { TRIP_DATES_ERROR_TEXT, validateTripDates } from '../../domain/trip';
import { isValidVpa } from '../../domain/upi';
import { Button, Chip, Field, SectionHeader, Screen, T } from '../../ui/components';
import { space, useTheme } from '../../ui/theme';

const TYPES = ['trip', 'home', 'couple', 'event', 'other'] as const;
type Draft = { key: number; displayName: string; upiVpa: string };

export default function NewGroup() {
  const t = useTheme();
  const { direct } = useLocalSearchParams<{ direct?: string }>();
  const isDirect = direct === '1';

  const [name, setName] = useState('');
  const [type, setType] = useState<(typeof TYPES)[number]>('trip');
  const [members, setMembers] = useState<Draft[]>([{ key: 1, displayName: '', upiVpa: '' }]);
  const [startOn, setStartOn] = useState('');
  const [endOn, setEndOn] = useState('');
  const [error, setError] = useState<string | null>(null);

  const update = (key: number, patch: Partial<Draft>) =>
    setMembers((m) => m.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  const filled = members.filter((m) => m.displayName.trim());
  const badUpi = filled.find((m) => m.upiVpa.trim() && !isValidVpa(m.upiVpa));
  const hasDates = !isDirect && (type === 'trip' || type === 'event');
  const datesError = hasDates ? validateTripDates(startOn, endOn) : null;
  // Only complain once a date looks fully typed.
  const showDatesError = !!datesError && (startOn.length >= 10 || endOn.length >= 10);

  const save = () => {
    setError(null);
    try {
      const { db } = getDb();
      if (isDirect) {
        const friend = members[0];
        const personId = createPerson(db, { displayName: friend.displayName, upiVpa: friend.upiVpa || null });
        const groupId = getOrCreateDirectGroup(db, personId);
        router.replace(`/group/${groupId}`);
        return;
      }
      const groupId = createGroup(db, {
        name,
        type,
        newMembers: filled.map((m) => ({ displayName: m.displayName, upiVpa: m.upiVpa || null })),
        startOn: hasDates ? startOn.trim() || null : null,
        endOn: hasDates ? endOn.trim() || null : null,
      });
      router.replace(`/group/${groupId}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const canSave = isDirect ? !!members[0].displayName.trim() && !badUpi : !!name.trim() && !badUpi && !datesError;

  return (
    <Screen edges={['bottom']}>
      {isDirect ? (
        <T variant="h2" style={{ marginBottom: space.lg }}>
          Add a friend
        </T>
      ) : (
        <>
          <Field label="Group name" placeholder="Goa trip, Flat 302, …" value={name} onChangeText={setName} autoFocus />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {TYPES.map((ty) => (
              <Chip key={ty} label={`${GROUP_TYPE_EMOJI[ty]} ${ty[0].toUpperCase()}${ty.slice(1)}`} active={type === ty} onPress={() => setType(ty)} />
            ))}
          </View>
          {hasDates && (
            <>
              <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm }}>
                <View style={{ flex: 1 }}>
                  <Field label="Starts (optional)" placeholder="YYYY-MM-DD" value={startOn} onChangeText={setStartOn} autoCapitalize="none" accessibilityLabel="Start date" />
                </View>
                <View style={{ flex: 1 }}>
                  <Field label="Ends (optional)" placeholder="YYYY-MM-DD" value={endOn} onChangeText={setEndOn} autoCapitalize="none" accessibilityLabel="End date" />
                </View>
              </View>
              {showDatesError && datesError ? <T color={t.danger}>{TRIP_DATES_ERROR_TEXT[datesError]}</T> : null}
              <T variant="small" muted>
                Dates unlock day-by-day totals in the group’s Summary.
              </T>
            </>
          )}
          <SectionHeader title="Members (you’re added automatically)" />
        </>
      )}

      {members.map((m, idx) => (
        <View key={m.key} style={{ marginBottom: space.sm }}>
          <Field
            placeholder={isDirect ? 'Name' : `Person ${idx + 1} name`}
            accessibilityLabel={isDirect ? 'Friend’s name' : `Person ${idx + 1} name`}
            value={m.displayName}
            onChangeText={(v) => update(m.key, { displayName: v })}
            autoFocus={isDirect}
          />
          <Field
            placeholder="UPI ID (optional) e.g. asha@okicici"
            accessibilityLabel={isDirect ? 'Friend’s UPI ID (optional)' : `UPI ID for person ${idx + 1} (optional)`}
            autoCapitalize="none"
            keyboardType="email-address"
            value={m.upiVpa}
            onChangeText={(v) => update(m.key, { upiVpa: v })}
            style={m.upiVpa && !isValidVpa(m.upiVpa) ? { borderColor: t.danger } : undefined}
          />
        </View>
      ))}

      {!isDirect && (
        <Pressable onPress={() => setMembers((m) => [...m, { key: Date.now(), displayName: '', upiVpa: '' }])} style={{ paddingVertical: space.sm }}>
          <T color={t.primary}>+ Add another person</T>
        </Pressable>
      )}

      {badUpi ? <T color={t.danger}>“{badUpi.upiVpa}” doesn’t look like a UPI ID.</T> : null}
      {error ? <T color={t.danger}>{error}</T> : null}

      <Button title={isDirect ? 'Add friend' : 'Create group'} onPress={save} disabled={!canSave} style={{ marginTop: space.xl }} />
    </Screen>
  );
}
