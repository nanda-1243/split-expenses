import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Share, View } from 'react-native';
import { getDb } from '../../db/client';
import { getGroup, setSimplifyDebts } from '../../db/repo/groups';
import { groupBalanceView } from '../../db/repo/ledger';
import type { Debt } from '../../domain/balances';
import { formatMoney } from '../../domain/money';
import { buildReminderText } from '../../domain/remind';
import { useDbQuery } from '../../hooks/useDbQuery';
import { Avatar, Card, Money, SectionHeader, T, Toggle } from '../../ui/components';
import { usePeopleColors } from '../../ui/peopleColors';
import { space, useTheme } from '../../ui/theme';
import { debtSentence, memberBalancePhrase, SmallButton, type GroupCtx } from './shared';

export function BalancesTab({ ctx }: { ctx: GroupCtx }) {
  const t = useTheme();
  const colorOf = usePeopleColors();
  const { me, name, people, group } = ctx;
  const [showHow, setShowHow] = useState(false);
  const view = useDbQuery((db) => groupBalanceView(db, getGroup(db, group.id)!), [group.id]);

  const myNet = [...view.net.entries()].map(([cur, m]) => [cur, m.get(me) ?? 0] as const).filter(([, v]) => v !== 0);
  const memberIds = [...new Set([...ctx.members.map((m) => m.id), ...[...view.net.values()].flatMap((m) => [...m.keys()])])];
  const others = memberIds
    .filter((pid) => pid !== me)
    .map((pid) => ({ pid, nets: [...view.net.entries()].map(([cur, m]) => [cur, m.get(pid) ?? 0] as const).filter(([, v]) => v !== 0) }))
    .sort((a, b) => b.nets.length - a.nets.length || name(a.pid).localeCompare(name(b.pid)));

  const remind = (d: Debt) => {
    const creditor = people.get(d.to);
    const debtor = people.get(d.from);
    const message = buildReminderText({
      fromName: debtor?.displayName ?? name(d.from),
      toName: creditor?.displayName ?? name(d.to),
      amountMinor: d.amountMinor,
      currency: d.currency,
      groupName: group.type === 'direct' ? null : group.name,
      upiVpa: creditor?.upiVpa,
      payeeName: creditor?.displayName,
      senderIsPayee: d.to === me,
    });
    void Share.share({ message });
  };

  return (
    <View>
      {/* My position */}
      <Card style={{ marginTop: space.md }}>
        <T variant="small" muted>
          Your balance in this group
        </T>
        {myNet.length === 0 ? (
          <T variant="h2" color={t.settled} style={{ marginTop: 4 }}>
            You’re settled up
          </T>
        ) : (
          myNet.map(([cur, v]) => (
            <View key={cur} style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm, marginTop: 4 }}>
              <T variant="h3">{v > 0 ? 'You get back' : 'You owe'}</T>
              {/* Shrinks rather than runs out of the block. */}
              <View style={{ flexShrink: 1 }}>
                <Money minor={v} currency={cur} variant="h1" />
              </View>
            </View>
          ))
        )}
      </Card>

      {group.type !== 'direct' && (
        <Card style={{ marginTop: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <T variant="h3">Simplify debts</T>
              <T variant="small" muted>
                Fewest payments to settle everyone. Totals never change.
              </T>
            </View>
            <Toggle accessibilityLabel="Simplify debts" value={group.simplifyDebts} onValueChange={(v) => setSimplifyDebts(getDb().db, group.id, v)} />
          </View>
          <Pressable accessibilityRole="button" onPress={() => setShowHow((s) => !s)} style={{ marginTop: space.sm }}>
            <T variant="small" color={t.primary}>
              {showHow ? 'Hide' : 'How it works'}
            </T>
          </Pressable>
          {showHow && (
            <T variant="small" muted style={{ marginTop: space.xs }}>
              Hisaab adds up what each person paid and owes across every expense, then suggests the smallest set of payments that brings everyone to zero.
              Example: if Asha owes Ravi ₹500 and Ravi owes you ₹500, Asha simply pays you ₹500. Off shows debts exactly as recorded, per expense.
            </T>
          )}
        </Card>
      )}

      <SectionHeader title={group.simplifyDebts && group.type !== 'direct' ? 'Suggested payments' : 'Who owes whom'} />
      {view.debts.length === 0 ? (
        <T color={t.settled}>Everyone is settled up ✓</T>
      ) : (
        <Card style={{ paddingVertical: space.xs }}>
          {view.debts.map((d) => {
            const involvesMe = d.from === me || d.to === me;
            const sentence = debtSentence(name(d.from), name(d.to), d.from === me, d.to === me);
            return (
              <View
                key={`${d.currency}${d.from}${d.to}`}
                accessibilityLabel={`${sentence} ${formatMoney(d.amountMinor, d.currency)}`}
                style={{ paddingVertical: space.md, gap: space.sm }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                  <Avatar name={name(d.from)} size={36} color={colorOf(d.from)} />
                  <View style={{ flex: 1 }}>
                    <T variant="h3">{sentence}</T>
                  </View>
                  <T variant="h3" color={d.to === me ? t.owed : d.from === me ? t.owe : t.text}>
                    {formatMoney(d.amountMinor, d.currency)}
                  </T>
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}>
                  {d.from !== me && (
                    <SmallButton
                      title="Remind"
                      accessibilityLabel={`Remind ${name(d.from)}`}
                      onPress={() => remind(d)}
                    />
                  )}
                  <SmallButton
                    title="Settle"
                    tone={involvesMe ? 'primary' : 'secondary'}
                    accessibilityLabel={`Settle: ${sentence}`}
                    onPress={() =>
                      router.push({
                        pathname: '/settle',
                        params: { groupId: group.id, from: d.from, to: d.to, amount: String(d.amountMinor), currency: d.currency },
                      })
                    }
                  />
                </View>
              </View>
            );
          })}
        </Card>
      )}

      {others.length > 0 && (
        <>
          <SectionHeader title="Everyone’s balance" />
          <Card style={{ paddingVertical: space.xs }}>
            {others.map(({ pid, nets }) => (
              <View key={pid} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
                <Avatar name={name(pid)} size={36} color={colorOf(pid)} />
                <T variant="h3" style={{ flex: 1 }} numberOfLines={1}>
                  {name(pid)}
                </T>
                <View style={{ alignItems: 'flex-end' }}>
                  {nets.length === 0 ? (
                    <T color={t.settled}>settled up</T>
                  ) : (
                    nets.map(([cur, v]) => (
                      <T key={cur} color={v > 0 ? t.owed : t.owe}>
                        {memberBalancePhrase(v, cur, false)}
                      </T>
                    ))
                  )}
                </View>
              </View>
            ))}
          </Card>
        </>
      )}
    </View>
  );
}
