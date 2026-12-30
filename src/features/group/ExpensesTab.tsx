import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { getDb } from '../../db/client';
import { changeDepositBackToExpense } from '../../db/repo/deposits';
import { listExpenses } from '../../db/repo/expenses';
import { getGroup } from '../../db/repo/groups';
import { groupBalanceView } from '../../db/repo/ledger';
import { deleteSettlement, listSettlements } from '../../db/repo/settlements';
import { formatClock } from '../../domain/clock';
import { formatMoney } from '../../domain/money';
import { useDbQuery } from '../../hooks/useDbQuery';
import { Button, Card, Chip, Empty, IconButton, Row, SectionHeader, T } from '../../ui/components';
import { space, useTheme } from '../../ui/theme';
import { confirmAction, type GroupCtx } from './shared';
import { Timeline, type Entry } from './Timeline';

type Filter = 'all' | 'lent' | 'borrowed' | 'none';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'lent', label: 'You lent' },
  { key: 'borrowed', label: 'You borrowed' },
  { key: 'none', label: 'Not involved' },
];
/** How many debts the at-a-glance card shows before pointing to the Balances tab. */
const GLANCE_DEBTS = 3;

export function ExpensesTab({ ctx, onShowBalances }: { ctx: GroupCtx; onShowBalances: () => void }) {
  const t = useTheme();
  const { me, name } = ctx;
  const groupId = ctx.group.id;
  const [filter, setFilter] = useState<Filter>('all');

  const data = useDbQuery(
    (db, self) => {
      const group = getGroup(db, groupId)!;
      return {
        view: groupBalanceView(db, group),
        expenses: listExpenses(db, self, { groupId }),
        settlements: listSettlements(db, groupId),
      };
    },
    [groupId],
  );

  const expenses = data.expenses.filter((e) => {
    if (filter === 'lent') return e.myNetMinor > 0;
    if (filter === 'borrowed') return e.myNetMinor < 0;
    if (filter === 'none') return e.myNetMinor === 0;
    return true;
  });
  // Payments only make sense in the unfiltered timeline.
  const settlements = filter === 'all' ? data.settlements : [];
  const person = (id: string | undefined) => (id ? { id, name: name(id) } : null);
  const timeline: Entry[] = [
    ...expenses.map((e): Entry => {
      const off = e.amountMinor < 0;
      return {
        key: e.id,
        date: e.spentOn,
        title: e.description,
        who: `${e.payerIds.length > 1 ? `${e.payerIds.length} people` : name(e.payerIds[0])} ${off ? 'got back' : 'paid'}`,
        note: e.spentTime ? formatClock(e.spentTime) : undefined,
        amountMinor: e.amountMinor,
        currency: e.currency,
        mineMinor: e.myNetMinor,
        mineWords: e.myNetMinor > 0 ? (off ? 'you get' : 'you lent') : e.myNetMinor < 0 ? (off ? 'you owe' : 'you borrowed') : 'not involved',
        emoji: off ? '🏷️' : e.categoryIcon,
        person: e.payerIds.length === 1 ? person(e.payerIds[0]) : null,
        onPress: () => router.push({ pathname: '/expense/new', params: { id: e.id } }),
      };
    }),
    ...settlements.map((s): Entry => {
      const deposit = s.kind === 'deposit';
      return {
        key: s.id,
        date: s.settledOn,
        title: deposit ? `${name(s.fromPersonId)} gave ${name(s.toPersonId)} a deposit` : `${name(s.fromPersonId)} paid ${name(s.toPersonId)}`,
        who: deposit ? 'Deposit' : `${s.method === 'other' ? '' : `${s.method === 'upi' ? 'UPI' : s.method === 'cash' ? 'Cash' : 'Bank'} `}payment`.replace(/^p/, 'P'),
        note: deposit ? (s.note ?? undefined) : `tap to delete`,
        amountMinor: s.amountMinor,
        currency: s.currency,
        mineMinor: null,
        mineWords: '',
        emoji: deposit ? '🤝' : '💸',
        person: null,
        onPress: () =>
          deposit && s.sourceExpenseId
            ? confirmAction('Change back to an expense?', 'It will count as spending again. Who owes whom stays the same.', 'Change back', () => changeDepositBackToExpense(getDb().db, s.sourceExpenseId!))
            : confirmAction(deposit ? 'Delete this deposit?' : 'Delete this payment?', 'Balances will be recalculated.', 'Delete', () => deleteSettlement(getDb().db, s.id)),
      };
    }),
  ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const debts = data.view.debts;
  // What the user acts on: their own debts. Only when they have none, one of the others'.
  const mine = debts.filter((d) => d.from === me || d.to === me);
  const glance = (mine.length ? mine : debts.slice(0, 1)).slice(0, GLANCE_DEBTS);

  return (
    <View>
      {/* Balances at a glance */}
      <Card style={{ paddingTop: space.sm, paddingBottom: space.md }}>
        {debts.length === 0 ? (
          <T variant="h3" color={t.settled}>
            Everyone is settled up ✓
          </T>
        ) : (
          <>
            {glance.map((d) => (
              <Row
                key={`${d.currency}${d.from}${d.to}`}
                title={`${name(d.from)} → ${name(d.to)}`}
                subtitle={formatMoney(d.amountMinor, d.currency)}
                accessibilityLabel={`${name(d.from)} ${d.from === me ? 'owe' : 'owes'} ${name(d.to)} ${formatMoney(d.amountMinor, d.currency)}`}
                right={
                  <Button
                    title="Settle"
                    variant={d.from === me || d.to === me ? 'primary' : 'secondary'}
                    style={{ paddingVertical: 8 }}
                    onPress={() =>
                      router.push({
                        pathname: '/settle',
                        params: { groupId, from: d.from, to: d.to, amount: String(d.amountMinor), currency: d.currency },
                      })
                    }
                  />
                }
              />
            ))}
            <Pressable accessibilityRole="button" accessibilityLabel="Balance details" onPress={onShowBalances} style={{ minHeight: 40, justifyContent: 'flex-end' }}>
              <T color={t.primary}>{debts.length > glance.length ? `${debts.length - glance.length} more in Balances ›` : 'All balances ›'}</T>
            </Pressable>
          </>
        )}
      </Card>

      <SectionHeader
        title={filter === 'all' ? 'Expenses & payments' : FILTERS.find((f) => f.key === filter)!.label}
        right={
          <View style={{ marginVertical: -9, marginRight: -8 }}>
            <IconButton icon="magnifying-glass" label="Search expenses in this group" onPress={() => router.push({ pathname: '/search', params: { groupId } })} />
          </View>
        }
      />
      {data.expenses.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.lg }} contentContainerStyle={{ paddingHorizontal: space.lg }}>
          {FILTERS.map((f) => (
            <Chip key={f.key} label={f.label} active={filter === f.key} onPress={() => setFilter(f.key)} />
          ))}
        </ScrollView>
      ) : null}
      {timeline.length === 0 ? (
        data.expenses.length === 0 && data.settlements.length === 0 ? (
          <Empty emoji="🧾" title="No expenses yet" body="Add the first bill below. Everyone’s share and who owes whom update instantly." />
        ) : (
          <Empty emoji="🔍" title="Nothing matches this filter" body="Switch back to All to see every expense and payment." />
        )
      ) : (
        <Timeline entries={timeline} />
      )}
    </View>
  );
}
