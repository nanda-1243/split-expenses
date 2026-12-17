import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { getGroup, listGroupMembers } from '../../db/repo/groups';
import { groupBalanceView } from '../../db/repo/ledger';
import { peopleById } from '../../db/repo/people';
import { formatMoney } from '../../domain/money';
import { BalancesTab } from '../../features/group/BalancesTab';
import { ExpensesTab } from '../../features/group/ExpensesTab';
import { SettingsTab } from '../../features/group/SettingsTab';
import { shortDate, type GroupCtx } from '../../features/group/shared';
import { SummaryTab } from '../../features/group/SummaryTab';
import { useDbQuery } from '../../hooks/useDbQuery';
import { Empty, Screen, T } from '../../ui/components';
import { Segmented } from '../../ui/Segmented';
import { space, useTheme } from '../../ui/theme';

type Tab = 'expenses' | 'balances' | 'summary' | 'settings';
const TABS: { key: Tab; label: string }[] = [
  { key: 'expenses', label: 'Expenses' },
  { key: 'balances', label: 'Balances' },
  { key: 'summary', label: 'Summary' },
  { key: 'settings', label: 'Settings' },
];

export default function GroupDetail() {
  const t = useTheme();
  const { id, tab: initialTab } = useLocalSearchParams<{ id: string; tab?: Tab }>();
  const [tab, setTab] = useState<Tab>(TABS.some((x) => x.key === initialTab) ? (initialTab as Tab) : 'expenses');

  const data = useDbQuery(
    (db, me) => {
      const group = getGroup(db, id);
      if (!group || group.deletedAt) return null;
      const people = peopleById(db);
      return {
        me,
        group,
        members: listGroupMembers(db, id),
        people,
        totals: groupBalanceView(db, group).totalSpendByCurrency,
      };
    },
    [id],
  );

  if (!data) return <Empty emoji="🤷" title="Group not found" body="It may have been deleted." />;
  const { me, group, people } = data;
  const ctx: GroupCtx = {
    group,
    me,
    members: data.members,
    people,
    name: (pid) => (pid === me ? 'You' : (people.get(pid)?.displayName ?? 'Someone')),
  };
  const totals = [...data.totals.entries()].map(([c, v]) => formatMoney(v, c)).join(' + ') || formatMoney(0, group.defaultCurrency);
  const dates = group.startOn ? ` · ${shortDate(group.startOn)}${group.endOn && group.endOn !== group.startOn ? ` – ${shortDate(group.endOn)}` : ''}` : '';

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: `${group.emoji ?? ''} ${group.name}`.trim() }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
        <T muted>
          Total spent {totals} · {data.members.length} {data.members.length === 1 ? 'person' : 'people'}
          {dates}
        </T>
        {group.archivedAt ? (
          <T variant="caption" color={t.textMuted} style={{ backgroundColor: t.chip, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 }}>
            ARCHIVED
          </T>
        ) : null}
      </View>

      <Segmented options={TABS} value={tab} onChange={setTab} style={{ marginTop: space.md }} />

      {tab === 'expenses' && <ExpensesTab ctx={ctx} onShowBalances={() => setTab('balances')} />}
      {tab === 'balances' && <BalancesTab ctx={ctx} />}
      {tab === 'summary' && <SummaryTab ctx={ctx} />}
      {tab === 'settings' && <SettingsTab ctx={ctx} />}
    </Screen>
  );
}
