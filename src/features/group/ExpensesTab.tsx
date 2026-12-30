import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { getDb } from '../../db/client';
import { changeDepositBackToExpense } from '../../db/repo/deposits';
import { getExpenseOrder, getSortChoice } from '../../db/repo/expenseOrder';
import { listExpenses } from '../../db/repo/expenses';
import { getGroup } from '../../db/repo/groups';
import { groupBalanceView } from '../../db/repo/ledger';
import { deleteSettlement, listSettlements } from '../../db/repo/settlements';
import { sortEntries } from '../../domain/expenseOrder';
import { formatMoney } from '../../domain/money';
import { useDbQuery } from '../../hooks/useDbQuery';
import { Button, Card, Chip, Empty, IconButton, Row, SectionHeader, T } from '../../ui/components';
import { space, useTheme } from '../../ui/theme';
import { groupEntries, type Entry } from './entries';
import { confirmAction, type GroupCtx } from './shared';
import { SortMenu } from './SortMenu';
import { Timeline } from './Timeline';

type Filter = 'all' | 'lent' | 'borrowed' | 'none';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'lent', label: 'You lent' },
  { key: 'borrowed', label: 'You borrowed' },
  { key: 'none', label: 'Not involved' },
];
/** How many debts the at-a-glance card shows before pointing to the Balances tab. */
const GLANCE_DEBTS = 3;
/** Lines drawn at once. All are loaded and sorted first, so "oldest first" starts at the oldest. */
const MAX_LINES = 500;

/** What a tap on a line does. */
function open(e: Entry) {
  if (e.kind === 'expense') router.push({ pathname: '/expense/new', params: { id: e.id } });
  else if (e.kind === 'deposit' && e.sourceExpenseId) {
    const source = e.sourceExpenseId;
    confirmAction('Change back to an expense?', 'It will count as spending again. Who owes whom stays the same.', 'Change back', () => changeDepositBackToExpense(getDb().db, source));
  } else confirmAction(e.kind === 'deposit' ? 'Delete this deposit?' : 'Delete this payment?', 'Balances will be recalculated.', 'Delete', () => deleteSettlement(getDb().db, e.id));
}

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
        expenses: listExpenses(db, self, { groupId, limit: 5000 }),
        settlements: listSettlements(db, groupId),
        sort: getSortChoice(db, groupId),
        saved: getExpenseOrder(db, groupId),
      };
    },
    [groupId],
  );

  // Sort first, then filter: a filter hides lines and never moves one.
  const timeline = sortEntries(groupEntries(data.expenses, data.settlements, name), data.sort, data.saved)
    .filter((e) => {
      if (filter === 'all') return true;
      // Payments only make sense in the unfiltered timeline.
      if (e.mineMinor === null) return false;
      return filter === 'lent' ? e.mineMinor > 0 : filter === 'borrowed' ? e.mineMinor < 0 : e.mineMinor === 0;
    })
    .slice(0, MAX_LINES)
    .map((e) => ({ ...e, onPress: () => open(e) }));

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
      {data.expenses.length + data.settlements.length > 1 ? <SortMenu groupId={groupId} sort={data.sort} saved={!!data.saved} shared={ctx.members.length > 1} /> : null}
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
        <Timeline entries={timeline} byDate={data.sort === 'newest' || data.sort === 'oldest'} />
      )}
    </View>
  );
}
