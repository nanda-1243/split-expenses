import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { getGroup, listGroupMembers } from '../../db/repo/groups';
import { groupBalanceView } from '../../db/repo/ledger';
import { peopleById } from '../../db/repo/people';
import { formatMoney } from '../../domain/money';
import { BalancesTab } from '../../features/group/BalancesTab';
import { ChatTab } from '../../features/group/ChatTab';
import { unreadCount } from '../../db/repo/messages';
import { GroupHeader } from '../../features/group/GroupHeader';
import { ExpensesTab } from '../../features/group/ExpensesTab';
import { SettingsTab } from '../../features/group/SettingsTab';
import { tripDates, type GroupCtx } from '../../features/group/shared';
import { SummaryTab } from '../../features/group/SummaryTab';
import { setActiveGroup } from '../../features/notifications/changes';
import { useDbQuery } from '../../hooks/useDbQuery';
import { useSyncStatus } from '../../sync/index';
import { goBack } from '../../lib/nav';
import { Button, Empty, Screen } from '../../ui/components';
import { space } from '../../ui/theme';

type Tab = 'expenses' | 'balances' | 'chat' | 'summary' | 'settings';
const TABS: { key: Tab; label: string }[] = [
  { key: 'expenses', label: 'Expenses' },
  { key: 'balances', label: 'Balances' },
  { key: 'chat', label: 'Chat' },
  { key: 'summary', label: 'Summary' },
  { key: 'settings', label: 'Settings' },
];

export default function GroupDetail() {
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

  // Just joined from an invite: the group exists, it's only not on this phone yet.
  const sync = useSyncStatus();
  const arriving = sync.phase === 'syncing' || sync.phase === 'error';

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

  if (!data)
    return (
      <Screen>
        <Empty
          emoji={arriving ? '👥' : '🤷'}
          title={arriving ? 'Getting the group…' : 'Group not found'}
          body={arriving ? 'It appears here as soon as it has arrived. On a slow connection this can take a minute.' : 'It may have been deleted.'} action={<Button title="Go back" variant="secondary" onPress={goBack} />} />
      </Screen>
    );
  const { me, group, people } = data;
  const ctx: GroupCtx = {
    group,
    me,
    members: data.members,
    people,
    name: (pid) => (pid === me ? 'You' : (people.get(pid)?.displayName ?? 'Someone')),
  };
  const totals = [...data.totals.entries()].map(([c, v]) => formatMoney(v, c).replace(/\.00$/, '')).join(' + ') || formatMoney(0, group.defaultCurrency);
  const dates = group.startOn ? `${tripDates(group.startOn, group.endOn)}, ` : '';

  const chat = tab === 'chat';
  const tabs = TABS.map((x) => (x.key === 'chat' && !chat && data.unread ? { ...x, badge: data.unread } : x));

  const facts = `${dates}${data.members.length} ${data.members.length === 1 ? 'person' : 'people'}`;
  const header = (
    <GroupHeader name={group.name} type={group.type} facts={facts} spent={totals} archived={!!group.archivedAt} tabs={tabs} tab={tab} onTab={setTab} compact={chat} />
  );

  // The chat owns its own (inverted) list and keeps the composer above the keyboard, so it gets a
  // fixed-height page instead of the scrolling one the other tabs share.
  return chat ? (
    <Screen edges={['bottom']} scroll={false} padded={false} header={header}>
      <View style={{ flex: 1, paddingHorizontal: space.lg, paddingBottom: space.sm }}>
        <ChatTab ctx={ctx} initialExpenseId={commentOn} />
      </View>
    </Screen>
  ) : (
    <Screen
      edges={[]}
      header={header}
      footer={
        tab === 'expenses' ? (
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button title="＋ Add expense" accessibilityLabel="Add expense" onPress={() => router.push({ pathname: '/expense/new', params: { groupId: group.id } })} style={{ flex: 2 }} />
            <Button title="Discount" variant="secondary" accessibilityLabel="Add a discount or refund" onPress={() => router.push({ pathname: '/expense/new', params: { groupId: group.id, discount: '1' } })} style={{ flex: 1 }} />
          </View>
        ) : undefined
      }
    >
      {tab === 'expenses' && <ExpensesTab ctx={ctx} onShowBalances={() => setTab('balances')} />}
      {tab === 'balances' && <BalancesTab ctx={ctx} />}
      {tab === 'summary' && <SummaryTab ctx={ctx} />}
      {tab === 'settings' && <SettingsTab ctx={ctx} />}
    </Screen>
  );
}
