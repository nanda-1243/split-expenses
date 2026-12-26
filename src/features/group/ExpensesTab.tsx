import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { getDb } from '../../db/client';
import { changeDepositBackToExpense } from '../../db/repo/deposits';
import { listExpenses } from '../../db/repo/expenses';
import { getGroup } from '../../db/repo/groups';
import { groupBalanceView } from '../../db/repo/ledger';
import { deleteSettlement, listSettlements } from '../../db/repo/settlements';
import { formatMoney } from '../../domain/money';
import { useDbQuery } from '../../hooks/useDbQuery';
import { prettyDate } from '../../lib/dates';
import { Button, Card, Chip, Empty, Row, SectionHeader, T } from '../../ui/components';
import { radius, space, useTheme } from '../../ui/theme';
import { confirmAction, type GroupCtx } from './shared';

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
  const timeline = [
    ...expenses.map((e) => ({ kind: 'expense' as const, date: e.spentOn, e })),
    ...settlements.map((s) => ({ kind: 'settlement' as const, date: s.settledOn, s })),
  ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const debts = data.view.debts;
  // Debts involving me first: that's what the user acts on.
  const glance = [...debts].sort((a, b) => Number(b.from === me || b.to === me) - Number(a.from === me || a.to === me)).slice(0, GLANCE_DEBTS);

  return (
    <View>
      {/* Balances at a glance */}
      <Card style={{ marginTop: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <T variant="h3">Balances</T>
          {debts.length > 0 && (
            <Pressable accessibilityRole="button" accessibilityLabel="Balance details" onPress={onShowBalances} hitSlop={12}>
              <T color={t.primary} variant="small">
                Details ›
              </T>
            </Pressable>
          )}
        </View>
        {debts.length === 0 ? (
          <T color={t.settled} style={{ marginTop: space.sm }}>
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
            {debts.length > GLANCE_DEBTS && (
              <Pressable accessibilityRole="button" onPress={onShowBalances} style={{ paddingTop: space.sm }}>
                <T variant="small" color={t.primary}>
                  +{debts.length - GLANCE_DEBTS} more in Balances
                </T>
              </Pressable>
            )}
          </>
        )}
      </Card>

      <Button
        title="＋ Add expense"
        onPress={() => router.push({ pathname: '/expense/new', params: { groupId } })}
        style={{ marginTop: space.md }}
      />
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push({ pathname: '/expense/new', params: { groupId, discount: '1' } })}
        style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: space.xs }}
      >
        <T color={t.primary}>Add a discount or refund</T>
      </Pressable>

      {/* Search: opens the full search screen scoped to this group */}
      <Pressable
        accessibilityRole="search"
        accessibilityLabel="Search expenses in this group"
        onPress={() => router.push({ pathname: '/search', params: { groupId } })}
        style={{
          marginTop: space.lg,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.sm,
          backgroundColor: t.card,
          borderWidth: 1,
          borderColor: t.inputBorder,
          borderRadius: radius.md,
          paddingHorizontal: space.md,
          paddingVertical: 12,
        }}
      >
        <T>🔍</T>
        <T muted>{'Search “paid by Asha this month”, “food”, “>500”…'}</T>
      </Pressable>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: space.md }}>
        {FILTERS.map((f) => (
          <Chip key={f.key} label={f.label} active={filter === f.key} onPress={() => setFilter(f.key)} />
        ))}
      </View>

      <SectionHeader title={filter === 'all' ? 'Expenses & payments' : FILTERS.find((f) => f.key === filter)!.label} />
      {timeline.length === 0 ? (
        data.expenses.length === 0 && data.settlements.length === 0 ? (
          <Empty emoji="🧾" title="No expenses yet" body="Add the first bill above. Everyone’s share and who owes whom update instantly." />
        ) : (
          <Empty emoji="🔍" title="Nothing matches this filter" body="Switch back to All to see every expense and payment." />
        )
      ) : (
        <Card style={{ paddingVertical: 0 }}>
          {timeline.map((item) =>
            item.kind === 'expense' ? (
              <Row
                key={item.e.id}
                left={<T variant="h2">{item.e.amountMinor < 0 ? '🏷️' : item.e.categoryIcon}</T>}
                title={item.e.description}
                subtitle={`${prettyDate(item.e.spentOn)} · ${item.e.payerIds.length > 1 ? `${item.e.payerIds.length} people` : name(item.e.payerIds[0])} ${item.e.amountMinor < 0 ? 'got back' : 'paid'} ${formatMoney(Math.abs(item.e.amountMinor), item.e.currency)}`}
                onPress={() => router.push({ pathname: '/expense/new', params: { id: item.e.id } })}
                right={
                  <View style={{ alignItems: 'flex-end' }}>
                    <T variant="small" muted>
                      {item.e.myNetMinor > 0 ? (item.e.amountMinor < 0 ? 'you get' : 'you lent') : item.e.myNetMinor < 0 ? (item.e.amountMinor < 0 ? 'you owe' : 'you borrowed') : 'not involved'}
                    </T>
                    {item.e.myNetMinor !== 0 && (
                      <T color={item.e.myNetMinor > 0 ? t.owed : t.owe} variant="h3">
                        {formatMoney(Math.abs(item.e.myNetMinor), item.e.currency)}
                      </T>
                    )}
                  </View>
                }
              />
            ) : item.s.kind === 'deposit' ? (
              <Row
                key={item.s.id}
                left={<T variant="h2">🤝</T>}
                title={`${name(item.s.fromPersonId)} gave ${name(item.s.toPersonId)} a deposit`}
                subtitle={`${prettyDate(item.s.settledOn)} · tap to ${item.s.sourceExpenseId ? 'undo' : 'delete'}${item.s.note ? ` · ${item.s.note}` : ''}`}
                right={<T variant="h3">{formatMoney(item.s.amountMinor, item.s.currency)}</T>}
                onPress={() =>
                  item.s.sourceExpenseId
                    ? confirmAction(
                        'Change back to an expense?',
                        'It will count as spending again. Who owes whom stays the same.',
                        'Change back',
                        () => changeDepositBackToExpense(getDb().db, item.s.sourceExpenseId!),
                      )
                    : confirmAction('Delete this deposit?', 'Balances will be recalculated.', 'Delete', () => deleteSettlement(getDb().db, item.s.id))
                }
              />
            ) : (
              <Row
                key={item.s.id}
                left={<T variant="h2">💸</T>}
                title={`${name(item.s.fromPersonId)} paid ${name(item.s.toPersonId)}`}
                subtitle={`${prettyDate(item.s.settledOn)} · ${item.s.method.toUpperCase()} · tap to delete`}
                right={<T variant="h3">{formatMoney(item.s.amountMinor, item.s.currency)}</T>}
                onPress={() =>
                  confirmAction('Delete this payment?', 'Balances will be recalculated.', 'Delete', () => deleteSettlement(getDb().db, item.s.id))
                }
              />
            ),
          )}
        </Card>
      )}
    </View>
  );
}
