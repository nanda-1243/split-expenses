import { formatDistanceToNowStrict } from 'date-fns';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { eq, sql } from 'drizzle-orm';
import { categoryBreakdown, incomeSummary, periodSummary } from '../../db/queries/analytics';
import { getSetting } from '../../db/repo/common';
import { listGroups } from '../../db/repo/groups';
import { dashboard, recentActivity } from '../../db/repo/ledger';
import { peopleById } from '../../db/repo/people';
import { drafts } from '../../db/schema';
import { formatPct, pctChange } from '../../domain/forecast';
import { formatMoney } from '../../domain/money';
import { useDbQuery } from '../../hooks/useDbQuery';
import { monthRange, todayIso } from '../../lib/dates';
import { Avatar, balancePhrase, Button, Card, Empty, Money, Row, SectionHeader, Screen, T } from '../../ui/components';
import { font, radius, space, useTheme } from '../../ui/theme';

const ACTION_ICON = { create: '➕', update: '✏️', delete: '🗑️', restore: '↩️' } as const;

export default function Home() {
  const t = useTheme();
  const data = useDbQuery((db, me) => {
    const thisMonth = monthRange(0);
    const lastMonth = monthRange(1);
    const today = todayIso();
    return {
      base: getSetting(db, 'base_currency') ?? 'INR',
      dash: dashboard(db, me),
      people: peopleById(db),
      now: periodSummary(db, me, thisMonth),
      prev: periodSummary(db, me, lastMonth),
      today: periodSummary(db, me, { from: today, to: today }),
      income: incomeSummary(db, thisMonth).total,
      topCategory: categoryBreakdown(db, me, thisMonth)[0],
      monthLabel: thisMonth.label,
      activity: recentActivity(db, { limit: 8 }),
      hasGroups: listGroups(db, { includeDirect: true }).length > 0,
      inbox: db.select({ n: sql<number>`count(*)` }).from(drafts).where(eq(drafts.status, 'pending')).get()?.n ?? 0,
    };
  });

  const { dash, people } = data;
  const fmt = (v: number) => formatMoney(v, data.base);
  // Stat tiles are a third of the screen wide: whole rupees fit, paise get cut off ("₹85,000....").
  const fmtTile = (v: number) => formatMoney(v, data.base, { compact: true });
  const totals = [...dash.totals.entries()];
  const friends = [...dash.friends.entries()].sort(
    (a, b) => Math.abs([...b[1].values()][0] ?? 0) - Math.abs([...a[1].values()][0] ?? 0),
  );
  const change = pctChange(data.now.my_share, data.prev.my_share);
  const monthShort = data.monthLabel.split(' ')[0].slice(0, 3); // "Dec spend" fits a third-width tile

  return (
    <Screen>
      {/* Header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: space.lg }}>
        <T variant="h1" header style={{ flex: 1 }}>
          Hisaab
        </T>
        <IconButton icon="🔍" label="Search" onPress={() => router.push('/search')} />
        <IconButton icon="⚙️" label="Settings" onPress={() => router.push('/settings')} />
      </View>

      {/* Overall net balance */}
      <Card>
        {totals.length === 0 ? (
          <View accessibilityLabel="You are all settled up">
            <T muted>Overall</T>
            <T variant="h1" color={t.settled}>
              All settled up 🎉
            </T>
          </View>
        ) : (
          totals.map(([cur, v]) => {
            const net = v.owedToMe - v.iOwe;
            return (
              <View key={cur} style={{ marginBottom: space.sm }}>
                <T muted>{net >= 0 ? 'Overall, you are owed' : 'Overall, you owe'}</T>
                <Money minor={net} currency={cur} variant="h1" />
                <View style={{ flexDirection: 'row', marginTop: space.md, gap: space.md }}>
                  <View style={{ flex: 1 }}>
                    <T variant="small" muted>
                      You will get
                    </T>
                    <Money minor={v.owedToMe} currency={cur} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <T variant="small" muted>
                      You will pay
                    </T>
                    <Money minor={-v.iOwe} currency={cur} />
                  </View>
                </View>
              </View>
            );
          })
        )}
      </Card>

      {/* This month at a glance */}
      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm }}>
        <Stat
          label={`${monthShort} spend`}
          value={fmtTile(data.now.my_share)}
          hint={change === null ? 'your share' : `${formatPct(change)} vs last month`}
          onPress={() => router.navigate('/insights')}
          a11y={`${data.monthLabel} spend ${fmt(data.now.my_share)}. Open insights`}
        />
        <Stat
          label={`${monthShort} income`}
          value={fmtTile(data.income)}
          valueColor={data.income > 0 ? t.owed : undefined}
          hint={data.income > 0 ? `kept ${fmtTile(Math.max(0, data.income - data.now.my_share))}` : 'tap to add'}
          onPress={() => (data.income > 0 ? router.navigate('/insights') : router.push('/income/new'))}
          a11y={`${data.monthLabel} income ${fmt(data.income)}`}
        />
        <Stat label="Today" value={fmtTile(data.today.my_share)} a11y={`Today ${fmt(data.today.my_share)}`} hint={data.topCategory ? `Top: ${data.topCategory.icon} ${data.topCategory.name}` : 'spent today'} />
      </View>

      {/* Primary actions */}
      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
        <Button title="Add expense" onPress={() => router.push('/expense/new')} style={{ flex: 1 }} accessibilityLabel="Add expense" />
        <Button title="Add income" variant="secondary" onPress={() => router.push('/income/new')} style={{ flex: 1 }} accessibilityLabel="Add income" />
      </View>

      {/* Quick actions */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space.md }}>
        <QuickAction icon="📥" label="Bills inbox" badge={data.inbox} onPress={() => router.navigate('/bills')} />
        <QuickAction icon="🔍" label="Search" onPress={() => router.push('/search')} />
        <QuickAction icon="⚖️" label="Balances" onPress={() => router.push('/balances')} />
        <QuickAction icon="🔁" label="Recurring" onPress={() => router.navigate({ pathname: '/bills', params: { tab: 'recurring' } })} />
      </View>

      <SectionHeader
        title="Friends"
        right={
          <Pressable onPress={() => router.push('/balances')} accessibilityRole="button" accessibilityLabel="See all balances" hitSlop={10}>
            <T variant="small" color={t.primary}>
              See all ›
            </T>
          </Pressable>
        }
      />
      {friends.length === 0 && data.hasGroups ? (
        <T muted>You’re all square with everyone. ✓</T>
      ) : friends.length === 0 ? (
        <Empty
          emoji="🤝"
          title="No balances yet"
          body="Create a group or add an expense with a friend, and balances show up here."
          action={<Button title="Create a group" onPress={() => router.push('/group/new')} style={{ marginTop: space.md }} />}
        />
      ) : (
        <Card style={{ paddingVertical: 0 }}>
          {friends.slice(0, 5).map(([personId, perCur]) => {
            const name = people.get(personId)?.displayName ?? 'Unknown';
            const [cur, amount] = [...perCur.entries()][0];
            const biggest = dash.myDebts
              .filter((d) => d.from === personId || d.to === personId)
              .sort((a, b) => b.amountMinor - a.amountMinor)[0];
            return (
              <Row
                key={personId}
                left={<Avatar name={name} />}
                title={name}
                subtitle={perCur.size > 1 ? `+${perCur.size - 1} more currencies` : undefined}
                accessibilityLabel={`${name} ${balancePhrase(amount, cur)}`}
                onPress={biggest ? () => router.push(`/group/${biggest.groupId}`) : undefined}
                right={
                  <View style={{ alignItems: 'flex-end' }}>
                    <T variant="small" muted>
                      {amount > 0 ? 'owes you' : 'you owe'}
                    </T>
                    <Money minor={amount} currency={cur} />
                  </View>
                }
              />
            );
          })}
          {friends.length > 5 ? (
            <Row title={`See all ${friends.length} balances`} onPress={() => router.push('/balances')} right={<T muted>›</T>} />
          ) : null}
        </Card>
      )}

      <SectionHeader title="Recent activity" />
      {data.activity.length === 0 ? (
        <T muted>Nothing yet. Tap ＋ to add your first expense.</T>
      ) : (
        <Card style={{ paddingVertical: 0 }}>
          {data.activity.map((a) => (
            <Row
              key={a.id}
              left={<T variant="h3">{a.entityType === 'settlement' ? '💸' : a.entityType === 'income' ? '💰' : ACTION_ICON[a.action]}</T>}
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

function IconButton({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: t.chip, marginLeft: space.sm, opacity: pressed ? 0.6 : 1 })}
    >
      <T variant="h3">{icon}</T>
    </Pressable>
  );
}

function Stat({ label, value, hint, onPress, a11y, valueColor }: { label: string; value: string; hint?: string; onPress?: () => void; a11y?: string; valueColor?: string }) {
  const t = useTheme();
  const body = (
    <>
      <T variant="small" muted numberOfLines={1}>
        {label}
      </T>
      <T variant="h3" color={valueColor} style={font.money} numberOfLines={1}>
        {value}
      </T>
      {hint ? (
        <T variant="caption" muted numberOfLines={1} style={{ fontWeight: '400', letterSpacing: 0 }}>
          {hint}
        </T>
      ) : null}
    </>
  );
  const style = { flex: 1, backgroundColor: t.card, borderRadius: radius.lg, borderWidth: 1, borderColor: t.border, padding: space.md };
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y ?? `${label} ${value}`} style={({ pressed }) => [style, { opacity: pressed ? 0.7 : 1 }]}>
      {body}
    </Pressable>
  ) : (
    <View style={style} accessibilityLabel={a11y ?? `${label} ${value}`}>
      {body}
    </View>
  );
}

function QuickAction({ icon, label, onPress, badge }: { icon: string; label: string; onPress: () => void; badge?: number }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={badge ? `${label}, ${badge} waiting` : label}
      style={({ pressed }) => ({ flex: 1, alignItems: 'center', paddingVertical: space.sm, opacity: pressed ? 0.6 : 1 })}
    >
      <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: t.chip, alignItems: 'center', justifyContent: 'center' }}>
        <T variant="h2">{icon}</T>
        {badge ? (
          <View style={{ position: 'absolute', top: -2, right: -4, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: t.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
            <T variant="caption" color={t.primaryText} style={{ fontSize: 10, letterSpacing: 0 }}>
              {badge > 99 ? '99+' : badge}
            </T>
          </View>
        ) : null}
      </View>
      <T variant="small" style={{ marginTop: 4 }} numberOfLines={1}>
        {label}
      </T>
    </Pressable>
  );
}
