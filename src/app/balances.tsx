import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, Share, View } from 'react-native';
import { getDb } from '../db/client';
import { getOrCreateDirectGroup } from '../db/repo/groups';
import { friendBalances, pickSettleTarget, type FriendBalance, type FriendStatus } from '../db/repo/ledger';
import { createPerson, getPerson } from '../db/repo/people';
import { formatMoney } from '../domain/money';
import { buildReminderText } from '../domain/remind';
import { isValidVpa } from '../domain/upi';
import { useDbQuery } from '../hooks/useDbQuery';
import { Avatar, Button, Card, Empty, Field, Labelled, Screen, T } from '../ui/components';
import { usePeopleColors } from '../ui/peopleColors';
import { space, useTheme } from '../ui/theme';

type Filter = 'total' | 'will_pay' | 'will_get' | 'settled';

export default function Balances() {
  const t = useTheme();
  const [filter, setFilter] = useState<Filter>('total');
  // ?add=1 (from onboarding) opens the add-friend form straight away.
  const { add } = useLocalSearchParams<{ add?: string }>();
  const [adding, setAdding] = useState(add === '1');
  const [friendName, setFriendName] = useState('');
  const [friendUpi, setFriendUpi] = useState('');
  const [addError, setAddError] = useState<string | null>(null);

  const { me, friends } = useDbQuery((db, me) => ({ me, friends: friendBalances(db, me) }));

  // Tiles are per currency; the main currency is the one with the most money at stake.
  const totals = new Map<string, { get: number; pay: number }>();
  for (const f of friends) {
    for (const [cur, v] of f.net) {
      const x = totals.get(cur) ?? { get: 0, pay: 0 };
      if (v > 0) x.get += v;
      else x.pay += -v;
      totals.set(cur, x);
    }
  }
  const [mainCur, main] = [...totals.entries()].sort((a, b) => b[1].get + b[1].pay - (a[1].get + a[1].pay))[0] ?? ['INR', { get: 0, pay: 0 }];
  const otherCurrencies = [...totals.keys()].filter((c) => c !== mainCur);

  const matches = (f: FriendBalance, k: Filter) =>
    k === 'total' ? f.status !== 'settled' : k === 'settled' ? f.status === 'settled' : f.status === k || (f.status === 'mixed' && f.net.size > 0);
  const count = (k: Filter) => friends.filter((f) => matches(f, k)).length;
  const shown = friends.filter((f) => matches(f, filter));

  const remind = (f: FriendBalance) => {
    const self = getPerson(getDb().db, me);
    // Remind about what they owe me, in the currency with the largest amount.
    const [cur, v] = [...f.net.entries()].filter(([, x]) => x > 0).sort((a, b) => b[1] - a[1])[0] ?? [];
    if (!cur || !v) return;
    const groups = [...new Set(f.debts.filter((d) => d.to === me && d.currency === cur).map((d) => d.groupName))];
    void Share.share({
      message: buildReminderText({
        fromName: f.name,
        toName: self?.displayName ?? 'me',
        amountMinor: v,
        currency: cur,
        groupName: groups.length === 1 ? groups[0] : null,
        upiVpa: self?.upiVpa,
        payeeName: self?.displayName,
      }),
    });
  };

  const settle = (f: FriendBalance) => {
    const target = pickSettleTarget(f, me);
    if (!target) return;
    router.push({
      pathname: '/settle',
      params: { groupId: target.groupId, from: target.from, to: target.to, amount: String(target.amountMinor), currency: target.currency },
    });
  };

  const addFriend = () => {
    setAddError(null);
    const name = friendName.trim();
    if (!name) return;
    if (friendUpi.trim() && !isValidVpa(friendUpi)) {
      setAddError(`“${friendUpi.trim()}” doesn’t look like a UPI ID.`);
      return;
    }
    try {
      const { db } = getDb();
      const personId = createPerson(db, { displayName: name, upiVpa: friendUpi.trim() || null });
      const groupId = getOrCreateDirectGroup(db, personId);
      setFriendName('');
      setFriendUpi('');
      setAdding(false);
      router.push(`/group/${groupId}`);
    } catch (e) {
      setAddError(e instanceof Error ? e.message : String(e));
    }
  };

  const tiles: { key: Filter; label: string; value: string; color: string }[] = [
    { key: 'total', label: 'Total', value: formatMoney(main.get - main.pay, mainCur, { showSign: true }), color: main.get - main.pay > 0 ? t.owed : main.get - main.pay < 0 ? t.owe : t.settled },
    { key: 'will_pay', label: 'You’ll pay', value: formatMoney(main.pay, mainCur), color: main.pay ? t.owe : t.settled },
    { key: 'will_get', label: 'You’ll get', value: formatMoney(main.get, mainCur), color: main.get ? t.owed : t.settled },
    { key: 'settled', label: 'Settled', value: String(count('settled')), color: t.text },
  ];

  return (
    <Screen edges={[]}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {tiles.map((tile) => {
          const active = filter === tile.key;
          return (
            <Pressable
              key={tile.key}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${tile.label}: ${tile.value}, ${count(tile.key)} people`}
              onPress={() => setFilter(tile.key)}
              style={{
                flexBasis: '47%',
                flexGrow: 1,
                padding: space.md,
                borderRadius: t.radius.lg,
                backgroundColor: active ? t.chipActive : t.card,
                borderWidth: 1,
                borderColor: active ? t.primary : t.border,
              }}
            >
              <T variant="small" muted>
                {tile.label} · {count(tile.key)}
              </T>
              <T variant="h2" fit color={tile.color} style={{ marginTop: 2 }}>
                {tile.value}
              </T>
            </Pressable>
          );
        })}
      </View>
      {otherCurrencies.length > 0 && (
        <T variant="small" muted style={{ marginTop: space.sm }}>
          Totals are in {mainCur}. Balances in {otherCurrencies.join(', ')} are shown per person.
        </T>
      )}

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.xl }}>
        <T variant="caption" muted>
          {filter === 'total' ? 'OPEN BALANCES' : filter === 'will_pay' ? 'YOU’LL PAY' : filter === 'will_get' ? 'YOU’LL GET' : 'SETTLED'}
        </T>
        <Button title={adding ? 'Close' : '＋ Friend'} variant="ghost" accessibilityLabel={adding ? 'Close add friend' : 'Add friend'} onPress={() => setAdding((a) => !a)} style={{ paddingVertical: 4 }} />
      </View>

      {adding && (
        <Card style={{ marginBottom: space.md }}>
          <Field label="Friend’s name" placeholder="Name" value={friendName} onChangeText={setFriendName} autoFocus accessibilityLabel="Friend’s name" />
          <Field
            label="UPI ID (optional)"
            placeholder="name@okicici"
            value={friendUpi}
            onChangeText={setFriendUpi}
            autoCapitalize="none"
            keyboardType="email-address"
            accessibilityLabel="Friend’s UPI ID"
          />
          {addError ? <T color={t.danger}>{addError}</T> : null}
          <Button title="Add & open" disabled={!friendName.trim()} onPress={addFriend} />
        </Card>
      )}

      {shown.length === 0 ? (
        <Empty
          emoji={filter === 'settled' ? '🤝' : '✨'}
          title={friends.length === 0 ? 'No one here yet' : filter === 'settled' ? 'No settled friends yet' : 'You’re all square'}
          body={friends.length === 0 ? 'Add a friend or create a group to start splitting.' : filter === 'settled' ? undefined : 'Nobody owes anybody. Nice.'}
        />
      ) : (
        <Card style={{ paddingVertical: space.xs }}>
          {shown.map((f) => (
            <FriendRow key={f.personId} f={f} onRemind={() => remind(f)} onSettle={() => settle(f)} />
          ))}
        </Card>
      )}
    </Screen>
  );
}

function FriendRow({ f, onRemind, onSettle }: { f: FriendBalance; onRemind: () => void; onSettle: () => void }) {
  const t = useTheme();
  const colorOf = usePeopleColors();
  const nets = [...f.net.entries()];
  const groupNames = [...new Set(f.debts.map((d) => d.groupName))];
  const owesMe = nets.some(([, v]) => v > 0);
  const status: Record<FriendStatus, string> = { will_get: 'owes you', will_pay: 'you owe', settled: 'settled up', mixed: 'mixed currencies' };
  return (
    <View style={{ paddingVertical: space.md, gap: space.sm, borderBottomWidth: 1, borderBottomColor: t.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <Avatar name={f.name} size={40} color={colorOf(f.personId)} />
        <View style={{ flex: 1 }}>
          <T variant="h3" numberOfLines={1}>
            {f.name}
          </T>
          <T variant="small" muted numberOfLines={1}>
            {groupNames.length > 0
              ? `in ${groupNames.slice(0, 2).join(', ')}${groupNames.length > 2 ? ` +${groupNames.length - 2}` : ''}`
              : `${f.sharedGroupIds.length} shared ${f.sharedGroupIds.length === 1 ? 'group' : 'groups'}`}
          </T>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <T variant="small" muted>
            {status[f.status]}
          </T>
          {nets.length === 0 ? (
            <Labelled color={t.settled} text="✓" />
          ) : (
            nets.map(([cur, v]) => (
              <T key={cur} variant="h3" color={v > 0 ? t.owed : t.owe}>
                {formatMoney(Math.abs(v), cur)}
              </T>
            ))
          )}
        </View>
      </View>
      {f.status !== 'settled' && (
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}>
          {owesMe && <Button title="Remind" variant="secondary" accessibilityLabel={`Remind ${f.name}`} onPress={onRemind} style={{ paddingVertical: 8 }} />}
          <Button
            title={f.debts.length > 1 ? `Settle up (${f.debts.length} groups)` : 'Settle up'}
            accessibilityLabel={`Settle up with ${f.name}`}
            onPress={onSettle}
            style={{ paddingVertical: 8 }}
          />
        </View>
      )}
      {f.debts.length > 1 && f.status !== 'settled' && (
        <T variant="small" muted>
          Opens the group with the biggest balance first; the rest stay here until settled.
        </T>
      )}
    </View>
  );
}
