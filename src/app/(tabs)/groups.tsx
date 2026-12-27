import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { listGroups, membersByGroup } from '../../db/repo/groups';
import { unreadByGroup } from '../../db/repo/messages';
import { groupListPreview, type GroupPreview, type PreviewLine } from '../../db/repo/ledger';
import { peopleById } from '../../db/repo/people';
import type { Group, GroupType } from '../../db/schema';
import { formatMoney } from '../../domain/money';
import { useDbQuery } from '../../hooks/useDbQuery';
import { isSyncConfigured } from '../../lib/supabase';
import { Button, Card, Chip, Empty, Money, Screen, T } from '../../ui/components';
import { radius, space, useTheme } from '../../ui/theme';

type Filter = 'all' | Exclude<GroupType, 'direct'> | 'friends' | 'archived';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'trip', label: '🧳 Trip' },
  { key: 'home', label: '🏠 Home' },
  { key: 'couple', label: '💑 Couple' },
  { key: 'event', label: '🎉 Event' },
  { key: 'other', label: '👥 Other' },
  { key: 'friends', label: '👤 Friends' },
  { key: 'archived', label: 'Archived' },
];

export default function Groups() {
  const t = useTheme();
  const [filter, setFilter] = useState<Filter>('all');
  const data = useDbQuery((db, me) => {
    const groups = listGroups(db, { includeDirect: true, includeArchived: true });
    const people = peopleById(db);
    return {
      me,
      groups,
      members: membersByGroup(db, groups.map((g) => g.id)),
      previews: groupListPreview(db, me),
      unread: unreadByGroup(db),
      names: new Map([...people].map(([id, p]) => [id, id === me ? 'You' : p.displayName])),
    };
  });
  const name = (pid: string) => data.names.get(pid) ?? 'Someone';

  const active = data.groups.filter((g) => !g.archivedAt);
  const counts = new Map<Filter, number>([
    ['all', active.length],
    ['friends', active.filter((g) => g.type === 'direct').length],
    ['archived', data.groups.length - active.length],
  ]);
  for (const g of active) if (g.type !== 'direct') counts.set(g.type, (counts.get(g.type) ?? 0) + 1);
  // Hide empty type filters (except All) so the chip row stays short.
  const chips = FILTERS.filter((f) => f.key === 'all' || (counts.get(f.key) ?? 0) > 0 || f.key === filter);

  const shown = data.groups.filter((g) => {
    if (filter === 'archived') return !!g.archivedAt;
    if (g.archivedAt) return false;
    if (filter === 'all') return true;
    if (filter === 'friends') return g.type === 'direct';
    return g.type === filter;
  });
  const regular = shown.filter((g) => g.type !== 'direct');
  const direct = shown.filter((g) => g.type === 'direct');

  const lineText = (l: PreviewLine) => {
    const amt = formatMoney(l.amountMinor, l.currency);
    if (l.direction === 'in') return `${name(l.fromId)} pays you ${amt}`;
    if (l.direction === 'out') return `You pay ${name(l.toId)} ${amt}`;
    return `${name(l.fromId)} pays ${name(l.toId)} ${amt}`;
  };

  const card = (g: Group) => {
    const p: GroupPreview | undefined = data.previews.get(g.id);
    const myNet = [...(p?.myNet ?? new Map<string, number>()).entries()];
    const memberCount = data.members.get(g.id)?.length ?? 0;
    return (
      <Pressable
        key={g.id}
        accessibilityRole="button"
        onPress={() => router.push(data.unread.get(g.id) ? `/group/${g.id}?tab=chat` : `/group/${g.id}`)}
        style={({ pressed }) => ({
          backgroundColor: t.card,
          borderRadius: radius.lg,
          borderWidth: 1,
          borderColor: t.border,
          padding: space.lg,
          marginTop: space.md,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View style={{ width: 44, height: 44, borderRadius: radius.md, backgroundColor: t.chip, alignItems: 'center', justifyContent: 'center' }}>
            <T variant="h2">{g.emoji ?? '👥'}</T>
          </View>
          <View style={{ flex: 1 }}>
            <T variant="h3" numberOfLines={1}>
              {g.name}
            </T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <T variant="small" muted>
                {g.type === 'direct' ? '1:1' : `${memberCount} ${memberCount === 1 ? 'person' : 'people'}`}
              </T>
              {data.unread.get(g.id) ? (
                // A label, not a button: the whole card is already the button (no nested controls).
                <View
                  accessibilityLabel={`${data.unread.get(g.id)} unread ${data.unread.get(g.id) === 1 ? 'message' : 'messages'}`}
                  style={{ backgroundColor: t.primary, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 1 }}
                >
                  <T variant="caption" color={t.primaryText} style={{ fontWeight: '700' }}>
                    💬 {data.unread.get(g.id)}
                  </T>
                </View>
              ) : null}
            </View>
          </View>
          {myNet.length === 0 ? (
            <T color={t.settled}>{p && !p.settled ? 'you’re settled' : 'settled up'}</T>
          ) : (
            <View style={{ alignItems: 'flex-end' }}>
              <T variant="small" muted>
                {myNet[0][1] > 0 ? 'you are owed' : 'you owe'}
              </T>
              <Money minor={myNet[0][1]} currency={myNet[0][0]} />
              {myNet.length > 1 ? (
                <T variant="small" muted>
                  +{myNet.length - 1} more {myNet.length === 2 ? 'currency' : 'currencies'}
                </T>
              ) : null}
            </View>
          )}
        </View>
        {p && p.lines.length > 0 && (
          <View style={{ marginTop: space.sm, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: t.border, gap: 2 }}>
            {p.lines.map((l) => (
              <T key={`${l.currency}${l.fromId}${l.toId}`} variant="small" color={l.direction === 'in' ? t.owed : l.direction === 'out' ? t.owe : t.textMuted}>
                {lineText(l)}
              </T>
            ))}
            {p.more > 0 ? (
              <T variant="small" muted>
                +{p.more} more
              </T>
            ) : null}
          </View>
        )}
      </Pressable>
    );
  };

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <T variant="h1" header>Groups</T>
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button title="Balances" variant="ghost" onPress={() => router.push('/balances')} style={{ paddingVertical: 8, paddingHorizontal: space.sm }} />
          <Button title="＋" accessibilityLabel="New group" onPress={() => router.push('/group/new')} style={{ paddingVertical: 8, paddingHorizontal: 14 }} />
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: space.md, marginHorizontal: -space.lg }} contentContainerStyle={{ paddingHorizontal: space.lg }}>
        {chips.map((f) => (
          <Chip key={f.key} label={f.key === 'all' ? f.label : `${f.label} ${counts.get(f.key) ?? 0}`} active={filter === f.key} onPress={() => setFilter(f.key)} />
        ))}
      </ScrollView>

      {data.groups.length === 0 ? (
        <Empty
          emoji="🧳"
          title="No groups yet"
          body="Trips, flatmates, couples, events: create one and add people by name. They don’t need the app."
          action={<Button title="Create a group" onPress={() => router.push('/group/new')} style={{ marginTop: space.md }} />}
        />
      ) : shown.length === 0 ? (
        <T muted style={{ marginTop: space.lg }}>
          {filter === 'archived' ? 'No archived groups. Archive a finished trip from its Settings tab.' : 'No groups here yet.'}
        </T>
      ) : (
        <>
          {regular.map(card)}
          {direct.length > 0 && (
            <T variant="caption" muted style={{ marginTop: space.xl }}>
              FRIENDS (1:1)
            </T>
          )}
          {direct.map(card)}
        </>
      )}

      {filter === 'all' && isSyncConfigured() ? (
        <Card style={{ marginTop: space.xl }}>
          <T muted>Did a friend send you an invite to their group?</T>
          <Button title="Join with an invite" variant="secondary" onPress={() => router.push('/join')} style={{ marginTop: space.sm }} />
        </Card>
      ) : null}

      {filter === 'all' || filter === 'friends' ? (
        <Card style={{ marginTop: space.xl }}>
          <T muted>Split a one-off bill with a single person without making a group.</T>
          <Button title="+ Add friend" variant="secondary" onPress={() => router.push('/group/new?direct=1')} style={{ marginTop: space.sm }} />
        </Card>
      ) : null}
    </Screen>
  );
}
