import { formatDistanceToNowStrict } from 'date-fns';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { eq, sql } from 'drizzle-orm';
import { categoryBreakdown, incomeSummary, periodSummary } from '../../db/queries/analytics';
import { getDb } from '../../db/client';
import { getSetting } from '../../db/repo/common';
import { listGroups } from '../../db/repo/groups';
import { dashboard, recentActivity } from '../../db/repo/ledger';
import { peopleById } from '../../db/repo/people';
import { drafts } from '../../db/schema';
import { formatPct, pctChange } from '../../domain/forecast';
import { formatMoney } from '../../domain/money';
import { Standing, type FriendLine } from '../../features/home/Standing';
import { useDbQuery } from '../../hooks/useDbQuery';
import { monthRange, todayIso } from '../../lib/dates';
import { Button, Card, Empty, Row, SectionHeader, Screen, T } from '../../ui/components';
import { Icon, type IconName } from '../../ui/Icon';
import { chooseLook, getLook, hasChosenLook } from '../../ui/look';
import { font, space, useTheme } from '../../ui/theme';

const ACTION_ICON: Record<'create' | 'update' | 'delete' | 'restore', IconName> = { create: 'plus', update: 'pencil-simple', delete: 'trash', restore: 'arrow-u-up-left' };

export default function Home() {
  const t = useTheme();
  const data = useDbQuery((db, me) => {
    const thisMonth = monthRange(0);
    const today = todayIso();
    const groups = listGroups(db, { includeDirect: true, includeArchived: true });
    return {
      base: getSetting(db, 'base_currency') ?? 'INR',
      dash: dashboard(db, me),
      people: peopleById(db),
      now: periodSummary(db, me, thisMonth),
      prev: periodSummary(db, me, monthRange(1)),
      today: periodSummary(db, me, { from: today, to: today }),
      income: incomeSummary(db, thisMonth).total,
      categories: categoryBreakdown(db, me, thisMonth),
      monthLabel: thisMonth.label,
      activity: recentActivity(db, { limit: 8 }),
      groupNames: new Map(groups.map((g) => [g.id, g.type === 'direct' ? '1:1' : g.name])),
      hasGroups: groups.length > 0,
      inbox: db.select({ n: sql<number>`count(*)` }).from(drafts).where(eq(drafts.status, 'pending')).get()?.n ?? 0,
      offerLook: !hasChosenLook(db),
    };
  });

  const { dash, people } = data;
  const fmt = (v: number) => formatMoney(v, data.base);
  const friends: FriendLine[] = [...dash.friends.entries()]
    .map(([personId, perCur]) => {
      const [currency, minor] = [...perCur.entries()][0];
      const biggest = dash.myDebts.filter((d) => d.from === personId || d.to === personId).sort((a, b) => b.amountMinor - a.amountMinor)[0];
      return { personId, name: people.get(personId)?.displayName ?? 'Unknown', minor, currency, more: perCur.size - 1, groupId: biggest?.groupId ?? null, groupName: biggest ? (data.groupNames.get(biggest.groupId) ?? null) : null };
    })
    .sort((a, b) => Math.abs(b.minor) - Math.abs(a.minor));
  const change = pctChange(data.now.my_share, data.prev.my_share);
  const month = data.monthLabel.split(' ')[0];

  return (
    <Screen header={<Standing data={{ totals: [...dash.totals.entries()].map(([currency, v]) => ({ currency, ...v })), friends }} />}>
      {data.offerLook ? <LookOffer /> : null}

      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button title="Add expense" onPress={() => router.push('/expense/new')} style={{ flex: 1 }} />
        <Button title="Add income" variant="secondary" onPress={() => router.push('/income/new')} style={{ flex: 1 }} />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm, marginTop: space.md }}>
        <Shortcut icon="tray" label="Bills inbox" badge={data.inbox} onPress={() => router.navigate('/bills')} />
        <Shortcut icon="scales" label="Balances" onPress={() => router.push('/balances')} />
        <Shortcut icon="repeat" label="Recurring" onPress={() => router.navigate({ pathname: '/bills', params: { tab: 'recurring' } })} />
      </View>

      {!data.hasGroups && friends.length === 0 ? (
        <Empty
          emoji="🤝"
          title="No balances yet"
          body="Create a group or add an expense with a friend, and balances show up here."
          action={<Button title="Create a group" onPress={() => router.push('/group/new')} style={{ marginTop: space.md }} />}
        />
      ) : null}

      <SectionHeader
        title={`${month} spending`}
        right={
          <Pressable onPress={() => router.navigate('/insights')} accessibilityRole="button" accessibilityLabel={`${data.monthLabel} spend ${fmt(data.now.my_share)}. Open insights`} hitSlop={12}>
            <T variant="h2" style={font.money}>
              {fmt(data.now.my_share)}
            </T>
          </Pressable>
        }
      />
      <CategoryStrip rows={data.categories} fmt={fmt} />
      <T muted style={{ marginTop: space.sm }}>
        {[
          `Today ${fmt(data.today.my_share)}`,
          change === null ? null : `${formatPct(change)} vs last month`,
          data.income > 0 ? `Income ${fmt(data.income)}, kept ${fmt(Math.max(0, data.income - data.now.my_share))}` : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </T>

      <SectionHeader title="Latest" />
      {data.activity.length === 0 ? (
        <T muted>Nothing yet. Tap Add expense to start.</T>
      ) : (
        <Card style={{ paddingVertical: 0 }}>
          {data.activity.map((a) => (
            <Row
              key={a.id}
              left={<Icon name={a.entityType === 'settlement' ? 'hand-coins' : a.entityType === 'income' ? 'coins' : ACTION_ICON[a.action]} color={t.textMuted} />}
              title={a.summary}
              subtitle={formatDistanceToNowStrict(new Date(a.createdAt), { addSuffix: true })}
              onPress={
                a.groupId
                  ? () => router.push(`/group/${a.groupId}`)
                  : a.entityType === 'income' && a.action !== 'delete'
                    ? () => router.push({ pathname: '/income/new', params: { id: a.entityId } })
                    : a.entityType === 'expense' && a.action !== 'delete'
                      ? () => router.push({ pathname: '/expense/new', params: { id: a.entityId } })
                      : undefined
              }
            />
          ))}
        </Card>
      )}
    </Screen>
  );
}

/** Where the month went: one bar, shaded from most to least, and the top four in words. */
function CategoryStrip({ rows, fmt }: { rows: { category_id: string; name: string; total: number }[]; fmt: (v: number) => string }) {
  const t = useTheme();
  const spent = rows.filter((r) => r.total > 0);
  if (!spent.length) return null;
  const top = spent.slice(0, 4);
  const rest = spent.slice(4).reduce((a, r) => a + r.total, 0);
  const shade = [1, 0.68, 0.45, 0.28, 0.14];
  const parts = [...top.map((r) => r.total), ...(rest > 0 ? [rest] : [])];
  const end = Math.min(12, t.radius.sm);
  return (
    <View accessible accessibilityLabel={`Top categories: ${top.map((r) => `${r.name} ${fmt(r.total)}`).join(', ')}`}>
      <View style={{ flexDirection: 'row', gap: 3, height: 26 }}>
        {parts.map((v, i) => (
          <View
            key={i}
            style={{ flex: v, minWidth: 4, backgroundColor: t.text, opacity: shade[i], borderTopLeftRadius: i ? 2 : end, borderBottomLeftRadius: i ? 2 : end, borderTopRightRadius: i < parts.length - 1 ? 2 : end, borderBottomRightRadius: i < parts.length - 1 ? 2 : end }}
          />
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: space.sm }}>
        {top.map((r, i) => (
          <View key={r.category_id} style={{ width: '50%', flexDirection: 'row', alignItems: 'center', gap: 7, paddingRight: i % 2 ? 0 : space.md, paddingLeft: i % 2 ? space.sm : 0, minHeight: 26 }}>
            <View style={{ width: 11, height: 11, borderRadius: 3, backgroundColor: t.text, opacity: shade[i] }} />
            <T variant="small" numberOfLines={1} style={{ flex: 1 }}>
              {r.name}
            </T>
            <T variant="small" style={font.money}>
              {fmt(r.total).replace(/\.00$/, '')}
            </T>
          </View>
        ))}
      </View>
    </View>
  );
}

function Shortcut({ icon, label, onPress, badge }: { icon: IconName; label: string; onPress: () => void; badge?: number }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={badge ? `${label}, ${badge} waiting` : label}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 44, flexShrink: 1, opacity: pressed ? 0.6 : 1 })}
    >
      <Icon name={icon} size={21} color={t.primary} />
      {/* Shrinks a little on a narrow phone, where a waiting count would push the last one off the screen. */}
      <T fit color={t.primary} style={{ fontWeight: '600', flexShrink: 1 }}>
        {label}
      </T>
      {badge ? (
        <View style={{ minWidth: 21, height: 21, borderRadius: 11, backgroundColor: t.selBg, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 }}>
          <T variant="caption" color={t.selText}>
            {badge > 99 ? '99+' : badge}
          </T>
        </View>
      ) : null}
    </Pressable>
  );
}

/** Shown until a look has been picked on this phone. */
function LookOffer() {
  return (
    <Card style={{ marginBottom: space.lg }}>
      <T variant="h3">Hisaab has seven looks now</T>
      <T style={{ marginTop: 2 }}>Pick the one you like. You can change it any time in Settings.</T>
      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
        <Button title="See the looks" onPress={() => router.push('/look')} style={{ flex: 1, paddingVertical: 8 }} />
        <Button title="Keep this one" variant="secondary" onPress={() => chooseLook(getDb().db, getLook())} style={{ flex: 1, paddingVertical: 8 }} />
      </View>
    </Card>
  );
}
