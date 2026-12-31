/**
 * One day under Day-wise spending: its total and a bar. A tap opens the expenses that total adds up, so
 * nobody has to look for them in the Expenses tab. The amounts are the whole bills, not my part of them.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { dayExpenses } from '../../db/queries/groupReports';
import { sortEntries } from '../../domain/expenseOrder';
import { formatMoney } from '../../domain/money';
import type { DayTotal } from '../../domain/trip';
import { useDbQuery } from '../../hooks/useDbQuery';
import { Labelled, T } from '../../ui/components';
import { font, space, useTheme } from '../../ui/theme';
import { groupEntries } from './entries';
import { Bar, type GroupCtx } from './shared';

/** Room for ▸ at the right, kept on days without one too, so the amounts stay in one column. */
const ARROW_W = 16;
/** With a minus as wide as a digit: a refund has to stand out in a column of amounts. */
export const dayMoney = (minor: number, currency: string) => formatMoney(minor, currency).replace(/^-/, '−');

export function DayRow({ ctx, day, label, currency, ratio, hasExpenses }: { ctx: GroupCtx; day: DayTotal; label: string; currency: string; ratio: number; hasExpenses: boolean }) {
  const [opened, setOpened] = useState(false);
  // The last expense of an open day can go (deleted, moved to another day, another currency picked).
  const open = opened && hasExpenses;
  const amount = dayMoney(day.amountMinor, currency);
  const content = (
    <>
      <View style={{ flexDirection: 'row' }}>
        <T variant="small" style={{ flex: 1 }}>
          {label}
        </T>
        <T variant="small" muted={!hasExpenses} style={font.money}>
          {amount}
        </T>
        <T variant="small" muted style={{ width: ARROW_W, textAlign: 'right' }}>
          {hasExpenses ? (open ? '▾' : '▸') : ''}
        </T>
      </View>
      <Bar ratio={ratio} style={{ marginTop: 4 }} />
    </>
  );
  if (!hasExpenses) return <View style={{ paddingVertical: 6 }}>{content}</View>;
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${label}, ${amount}`}
        onPress={() => setOpened(!open)}
        style={({ pressed }) => ({ paddingVertical: 6, minHeight: 44, opacity: pressed ? 0.6 : 1 })}
      >
        {content}
      </Pressable>
      {open ? <DayExpenses ctx={ctx} date={day.date} currency={currency} /> : null}
    </View>
  );
}

function DayExpenses({ ctx, date, currency }: { ctx: GroupCtx; date: string; currency: string }) {
  const t = useTheme();
  const groupId = ctx.group.id;
  const expenses = useDbQuery((db, me) => dayExpenses(db, me, groupId, currency, date), [groupId, currency, date]);
  return (
    <View style={{ marginTop: space.xs, marginBottom: space.md, paddingLeft: space.md, borderLeftWidth: 2, borderLeftColor: t.border }}>
      {/* Earliest first, like the days themselves. */}
      {sortEntries(groupEntries(expenses, [], ctx.name), 'oldest').map((e) => (
        <Pressable
          key={e.id}
          accessibilityRole="button"
          accessibilityLabel={[e.title, `${e.who} ${formatMoney(Math.abs(e.amountMinor), currency)}`, e.note].filter(Boolean).join(', ')}
          onPress={() => router.push({ pathname: '/expense/new', params: { id: e.id } })}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48, paddingVertical: space.xs, opacity: pressed ? 0.6 : 1 })}
        >
          <View style={{ width: 24, alignItems: 'center' }}>
            <Labelled text={e.emoji} />
          </View>
          <View style={{ flex: 1 }}>
            <T numberOfLines={2}>{e.title}</T>
            <T variant="small" muted>
              {e.who}
              {e.note ? ` · ${e.note}` : ''}
            </T>
          </View>
          {/* In line with the day's own amount above. */}
          <T style={{ marginRight: ARROW_W, ...font.money }}>{dayMoney(e.amountMinor, currency)}</T>
        </Pressable>
      ))}
    </View>
  );
}
