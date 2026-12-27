import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { getGroup, listGroupMembers } from '../../db/repo/groups';
import { groupBalanceView } from '../../db/repo/ledger';
import { peopleById } from '../../db/repo/people';
import { formatMoney } from '../../domain/money';
import { BalancesTab } from '../../features/group/BalancesTab';
import { ChatTab } from '../../features/group/ChatTab';
import { unreadCount } from '../../db/repo/messages';
import { ExpensesTab } from '../../features/group/ExpensesTab';
import { SettingsTab } from '../../features/group/SettingsTab';
import { shortDate, type GroupCtx } from '../../features/group/shared';
import { SummaryTab } from '../../features/group/SummaryTab';
import { setActiveGroup } from '../../features/notifications/changes';
import { useDbQuery } from '../../hooks/useDbQuery';
import { Empty, Screen, T } from '../../ui/components';
import { Segmented } from '../../ui/Segmented';
import { space, useTheme } from '../../ui/theme';

type Tab = 'expenses' | 'balances' | 'chat' | 'summary' | 'settings';
const TABS: { key: Tab; label: string }[] = [
  { key: 'expenses', label: 'Expenses' },
  { key: 'balances', label: 'Balances' },
  { key: 'chat', label: 'Chat' },
  { key: 'summary', label: 'Summary' },
  { key: 'settings', label: 'Settings' },
];

export default function GroupDetail() {
  const t = useTheme();
  const { id, tab: initialTab, expense: commentOn } = useLocalSearchParams<{ id: string; tab?: Tab; expense?: string }>();
  const [tab, setTab] = useState<Tab>(TABS.some((x) => x.key === initialTab) ? (initialTab as Tab) : 'expenses');

  // While this group is open its changes are already on screen: no notification for them.
  useEffect(() => {
    const follow = (s: string) => setActiveGroup(s === 'active' ? id : null);
    follow(AppState.currentState ?? 'active');
    const sub = AppState.addEventListener('change', follow);
    return () => {
      sub.remove();
      setActiveGroup(null);
    };
  }, [id]);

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
        unread: unreadCount(db, id),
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

  const chat = tab === 'chat';
  const tabs = TABS.map((x) => (x.key === 'chat' && !chat && data.unread ? { ...x, badge: data.unread } : x));

  const body = (
    <>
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

      <Segmented options={tabs} value={tab} onChange={setTab} style={{ marginTop: space.md }} />

      {tab === 'expenses' && <ExpensesTab ctx={ctx} onShowBalances={() => setTab('balances')} />}
      {tab === 'balances' && <BalancesTab ctx={ctx} />}
      {tab === 'summary' && <SummaryTab ctx={ctx} />}
      {tab === 'settings' && <SettingsTab ctx={ctx} />}
      {chat && <ChatTab ctx={ctx} initialExpenseId={commentOn} />}
    </>
  );

  // The chat owns its own (inverted) list and keeps the composer above the keyboard, so it gets a
  // fixed-height page instead of the scrolling one the other tabs share.
  return chat ? (
    <Screen edges={['bottom']} scroll={false} padded={false}>
      <View style={{ flex: 1, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm }}>{body}</View>
    </Screen>
  ) : (
    <Screen edges={[]}>{body}</Screen>
  );
}
