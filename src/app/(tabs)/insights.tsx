/**
 * Insights: every number is computed on-device from SQLite. Free, offline and
 * unlimited, so there is no "x of y insights" meter and nothing is locked.
 *
 *  Spending    true spending (my share), comparisons, daily bars, category
 *              donut with drill-down to search, 6-month trend, forecast,
 *              top merchants, cash out vs consumption.
 *  Money flow  income vs true spending vs what you kept, settlements in/out,
 *              income by category.
 */
import { format, getDaysInMonth, parseISO, subDays, subMonths } from 'date-fns';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  avgDailyLastNDays,
  categoryBreakdown,
  incomeSummary,
  monthDaily,
  monthlyTrend,
  moneyFlow,
  periodSummary,
  sixMonthAverage,
  topMerchants,
} from '../../db/queries/analytics';
import { getSetting } from '../../db/repo/common';
import type { AppDB } from '../../db/types';
import { listIncomes } from '../../db/repo/incomes';
import { forecastMonth, formatPct, pctChange } from '../../domain/forecast';
import { formatMoney } from '../../domain/money';
import { useDbQuery } from '../../hooks/useDbQuery';
import { BarChart, Donut, foldSegments, LineChart } from '../../ui/charts';
import { Button, Card, Empty, Row, SectionHeader, Screen, T } from '../../ui/components';
import { Segmented } from '../../ui/Segmented';
import { font, radius, space, useTheme } from '../../ui/theme';

type Tab = 'spending' | 'flow';

// Module-level helpers keep the clock out of the render body.
const currentYm = () => format(new Date(), 'yyyy-MM');
const today = () => format(new Date(), 'yyyy-MM-dd');
const ymAdd = (ym: string, delta: number) => format(subMonths(parseISO(`${ym}-01`), -delta), 'yyyy-MM');
const monthBounds = (ym: string) => {
  const first = parseISO(`${ym}-01`);
  return { from: `${ym}-01`, to: `${ym}-${String(getDaysInMonth(first)).padStart(2, '0')}` };
};
const dayBefore = (iso: string) => format(subDays(parseISO(iso), 1), 'yyyy-MM-dd');

function loadInsights(db: AppDB, me: string, ym: string) {
  const nowYm = currentYm();
  const todayIso = today();
  const isCurrent = ym === nowYm;
  const range = monthBounds(ym);
  const prevRange = monthBounds(ymAdd(ym, -1));
  const summary = periodSummary(db, me, range);
  const prev = periodSummary(db, me, prevRange);
  const avg6 = sixMonthAverage(db, me, ym);
  const trendFrom = monthBounds(ymAdd(ym, -5)).from;
  const days = monthDaily(db, me, ym);
  const daysInMonth = days.length;
  const forecast = isCurrent
    ? forecastMonth({
        daysElapsed: Number(todayIso.slice(8, 10)),
        daysInMonth,
        spentSoFarMinor: summary.my_share,
        recentDailyAvgMinor: avg6.avgMinor === null ? null : avgDailyLastNDays(db, me, dayBefore(range.from), 30),
        avg6MonthMinor: avg6.avgMinor,
      })
    : null;
  return {
    base: getSetting(db, 'base_currency') ?? 'INR',
    isCurrent,
    todayIso,
    daysCounted: isCurrent ? Number(todayIso.slice(8, 10)) : daysInMonth,
    range,
    summary,
    prevShare: prev.my_share,
    avg6,
    days,
    categories: categoryBreakdown(db, me, range),
    merchants: topMerchants(db, me, range, 5),
    trend: monthlyTrend(db, me, { from: trendFrom, to: range.to }),
    forecast,
    flow: moneyFlow(db, me, range),
    income: incomeSummary(db, range),
    incomes: listIncomes(db, range).slice(0, 5),
  };
}

export default function Insights() {
  const [tab, setTab] = useState<Tab>('spending');
  const [ym, setYm] = useState(currentYm);
  const d = useDbQuery((db, me) => loadInsights(db, me, ym), [ym]);
  const fmt = (v: number) => formatMoney(v, d.base);
  const monthName = format(parseISO(`${ym}-01`), 'MMMM yyyy');

  return (
    <Screen>
      <T variant="h1">Insights</T>
      <T muted style={{ marginBottom: space.md }}>
        Always free and unlimited. Computed on your phone.
      </T>

      <Segmented
        options={[
          { key: 'spending', label: 'Spending' },
          { key: 'flow', label: 'Money flow' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {/* Month stepper */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.md }}>
        <StepButton label="‹" a11y="Previous month" onPress={() => setYm(ymAdd(ym, -1))} />
        <T variant="h3" style={{ flex: 1, textAlign: 'center' }}>
          {monthName}
        </T>
        <StepButton label="›" a11y="Next month" disabled={d.isCurrent} onPress={() => setYm(ymAdd(ym, 1))} />
      </View>

      {tab === 'spending' ? <SpendingTab d={d} fmt={fmt} ym={ym} /> : <FlowTab d={d} fmt={fmt} />}
      <T variant="small" muted style={{ textAlign: 'center', marginTop: space.xl }}>
        All amounts in {d.base}. Group bills count only your share.
      </T>
    </Screen>
  );
}

type Data = ReturnType<typeof loadInsights>;

function SpendingTab({ d, fmt, ym }: { d: Data; fmt: (v: number) => string; ym: string }) {
  const t = useTheme();
  const s = d.summary;
  const netLent = s.cash_outflow - s.my_share;
  const vsPrev = pctChange(s.my_share, d.prevShare);
  const vsAvg = d.avg6.avgMinor === null ? null : pctChange(s.my_share, d.avg6.avgMinor);
  const segments = foldSegments(d.categories.map((c) => ({ key: c.category_id, label: `${c.icon} ${c.name}`, value: c.total, color: c.color })));
  const drill = (categoryId: string) =>
    router.push({ pathname: '/search', params: { ...(categoryId === '__other' ? {} : { categoryId }), from: d.range.from, to: d.range.to } });
  const monthShort = format(parseISO(`${ym}-01`), 'MMM');

  return (
    <>
      {/* Hero: true spending */}
      <Card style={{ marginTop: space.md }}>
        <T muted>True spending · your share</T>
        <T variant="h1" style={font.money}>
          {fmt(s.my_share)}
        </T>
        <View style={{ flexDirection: 'row', gap: space.lg, marginTop: space.sm }}>
          <Delta label="vs last month" pct={vsPrev} />
          <Delta label={`vs ${d.avg6.monthsCounted || 6}-month avg`} pct={vsAvg} />
        </View>
        <T variant="small" muted style={{ marginTop: space.sm }}>
          Personal {fmt(s.personal_share)} · Shared {fmt(s.shared_share)} · {s.expense_count} expenses
        </T>
      </Card>

      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm }}>
        <Tile label="Per day" value={fmt(Math.round(s.my_share / Math.max(1, d.daysCounted)))} hint={`over ${d.daysCounted} days`} />
        <Tile label="Cash out" value={fmt(s.cash_outflow)} hint="paid + settled" />
        <Tile label={netLent >= 0 ? 'Net lent' : 'Net borrowed'} value={fmt(Math.abs(netLent))} color={netLent >= 0 ? t.owed : t.owe} />
      </View>

      {d.forecast && d.forecast.method !== 'actual' && d.forecast.method !== 'none' ? (
        <Card style={{ marginTop: space.sm }}>
          <T muted>Forecast for {monthShort}</T>
          <T variant="h2" style={font.money}>
            ≈ {fmt(d.forecast.projectedMinor)}
          </T>
          <T variant="small" muted>
            Likely {fmt(d.forecast.low)} – {fmt(d.forecast.high)}
            {d.forecast.method === 'blended' ? ' · this month’s pace blended with your usual' : d.forecast.method === 'run-rate' ? ' · based on this month’s pace' : ' · based on your usual months'}
            {d.forecast.confidence === 'low' ? ' · early estimate' : ''}
          </T>
        </Card>
      ) : null}

      <SectionHeader title="Daily spending" />
      <Card>
        <BarChart
          data={d.days.map((x) => ({ key: x.day, label: String(Number(x.day.slice(8))), longLabel: format(parseISO(x.day), 'd MMM'), value: x.total }))}
          highlightKey={d.isCurrent ? d.todayIso : null}
          emptyAfterKey={d.isCurrent ? d.todayIso : null}
          formatValue={fmt}
        />
      </Card>

      <SectionHeader title="By category" />
      {d.categories.length === 0 ? (
        <Empty emoji="📊" title="No spending this month" body="Add expenses and your breakdown shows up instantly." />
      ) : (
        <Card>
          <Donut segments={segments} centerTitle="Spent" centerValue={fmt(s.my_share)} formatValue={fmt} />
          <View style={{ marginTop: space.md }}>
            {d.categories.map((c) => (
              <Pressable
                key={c.category_id}
                onPress={() => drill(c.category_id)}
                accessibilityRole="button"
                accessibilityLabel={`${c.name} ${fmt(c.total)}, ${Math.round((c.total / Math.max(1, s.my_share)) * 100)} percent. Show expenses`}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, gap: space.sm, opacity: pressed ? 0.6 : 1 })}
              >
                <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: c.color }} />
                <T style={{ flex: 1 }} numberOfLines={1}>
                  {c.icon} {c.name}
                </T>
                <T style={font.money}>{fmt(c.total)}</T>
                <T muted variant="small" style={{ width: 40, textAlign: 'right', ...font.money }}>
                  {Math.round((c.total / Math.max(1, s.my_share)) * 100)}%
                </T>
                <T muted>›</T>
              </Pressable>
            ))}
          </View>
        </Card>
      )}

      <SectionHeader title="Last 6 months" />
      <Card>
        <LineChart
          points={d.trend.map((m) => ({
            key: m.ym,
            label: format(parseISO(`${m.ym}-01`), 'MMM'),
            longLabel: format(parseISO(`${m.ym}-01`), 'MMMM yyyy'),
            value: m.my_share,
          }))}
          average={d.avg6.avgMinor}
          selectedKey={ym}
          formatValue={fmt}
        />
        <T variant="small" muted style={{ marginTop: space.sm }}>
          Dashed line: your average over the {d.avg6.monthsCounted || 'previous'} month{d.avg6.monthsCounted === 1 ? '' : 's'} before {monthShort}.
        </T>
      </Card>

      {d.merchants.length > 0 && (
        <>
          <SectionHeader title="Top merchants" />
          <Card>
            {d.merchants.map((m, i) => (
              <View key={m.merchant + i} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 }}>
                <T numberOfLines={1} style={{ flex: 1 }}>
                  {i + 1}. {m.merchant}
                </T>
                <T muted style={font.money}>
                  {fmt(m.total)} · {m.count}×
                </T>
              </View>
            ))}
          </Card>
        </>
      )}
    </>
  );
}

function FlowTab({ d, fmt }: { d: Data; fmt: (v: number) => string }) {
  const t = useTheme();
  const f = d.flow;
  const savingsRate = f.incomeMinor > 0 ? Math.round((f.netMinor / f.incomeMinor) * 100) : null;
  const maxBar = Math.max(1, f.incomeMinor, f.spendMinor);
  return (
    <>
      <Card style={{ marginTop: space.md }}>
        <T muted>{f.netMinor >= 0 ? 'You kept' : 'You spent more than you earned by'}</T>
        <T variant="h1" color={f.netMinor >= 0 ? t.owed : t.owe} style={font.money}>
          {fmt(Math.abs(f.netMinor))}
        </T>
        {savingsRate !== null ? (
          <T variant="small" muted>
            Savings rate {savingsRate}%
          </T>
        ) : (
          <T variant="small" muted>
            Add your income to see how much you keep each month.
          </T>
        )}
        <View style={{ marginTop: space.md, gap: space.sm }}>
          <FlowBar label="Income" value={f.incomeMinor} max={maxBar} color={t.owed} fmt={fmt} />
          <FlowBar label="True spending" value={f.spendMinor} max={maxBar} color={t.owe} fmt={fmt} />
        </View>
      </Card>

      <Button title="＋ Add income" variant="secondary" onPress={() => router.push('/income/new')} style={{ marginTop: space.sm }} />

      <SectionHeader title="Settle-ups" />
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T>Friends paid you back</T>
          <T style={font.money}>{fmt(f.settlementsInMinor)}</T>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space.sm }}>
          <T>You paid friends back</T>
          <T style={font.money}>{fmt(f.settlementsOutMinor)}</T>
        </View>
        <T variant="small" muted style={{ marginTop: space.sm }}>
          Settle-ups move money but aren’t income or spending, so they’re kept separate.
        </T>
      </Card>

      <SectionHeader title="Income by category" />
      {d.income.byCategory.length === 0 ? (
        <Empty emoji="💰" title="No income this month" body="Salary, freelance, refunds: add them to see your money flow." />
      ) : (
        <Card>
          {d.income.byCategory.map((c) => (
            <View key={c.category_id} style={{ marginBottom: space.md }} accessibilityLabel={`${c.name} ${fmt(c.total)}`}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T>
                  {c.icon} {c.name}
                </T>
                <T style={font.money}>{fmt(c.total)}</T>
              </View>
              <View style={{ height: 6, backgroundColor: t.chip, borderRadius: radius.pill, marginTop: 4 }}>
                <View style={{ width: `${(c.total / Math.max(1, d.income.total)) * 100}%`, height: 6, backgroundColor: c.color, borderRadius: radius.pill }} />
              </View>
            </View>
          ))}
        </Card>
      )}

      {d.incomes.length > 0 && (
        <>
          <SectionHeader title="Recent income" />
          <Card style={{ paddingVertical: 0 }}>
            {d.incomes.map(({ income, categoryIcon }) => (
              <Row
                key={income.id}
                left={<T variant="h3">{categoryIcon}</T>}
                title={income.description}
                subtitle={format(parseISO(income.receivedOn), 'd MMM')}
                right={
                  <T color={t.owed} style={font.money}>
                    +{formatMoney(income.amountMinor, income.currency)}
                  </T>
                }
                onPress={() => router.push({ pathname: '/income/new', params: { id: income.id } })}
              />
            ))}
          </Card>
        </>
      )}
    </>
  );
}

function StepButton({ label, a11y, onPress, disabled }: { label: string; a11y: string; onPress: () => void; disabled?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled: !!disabled }}
      hitSlop={10}
      style={{ width: 44, height: 36, borderRadius: radius.md, backgroundColor: t.chip, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.35 : 1 }}
    >
      <T variant="h2">{label}</T>
    </Pressable>
  );
}

function Delta({ label, pct }: { label: string; pct: number | null }) {
  const t = useTheme();
  // Spending more than before reads as a warning (orange), less as good (green).
  const color = pct === null || Math.round(pct) === 0 ? t.textMuted : pct > 0 ? t.owe : t.owed;
  return (
    <View>
      <T variant="h3" color={color} style={font.money}>
        {formatPct(pct)}
      </T>
      <T variant="small" muted>
        {label}
      </T>
    </View>
  );
}

function FlowBar({ label, value, max, color, fmt }: { label: string; value: number; max: number; color: string; fmt: (v: number) => string }) {
  const t = useTheme();
  return (
    <View accessibilityLabel={`${label} ${fmt(value)}`}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <T>{label}</T>
        <T style={font.money}>{fmt(value)}</T>
      </View>
      <View style={{ height: 8, backgroundColor: t.chip, borderRadius: radius.pill, marginTop: 4 }}>
        <View style={{ width: `${(value / max) * 100}%`, height: 8, backgroundColor: color, borderRadius: radius.pill }} />
      </View>
    </View>
  );
}

function Tile({ label, value, hint, color }: { label: string; value: string; hint?: string; color?: string }) {
  return (
    <Card style={{ flex: 1, padding: space.md }}>
      <T variant="small" muted>
        {label}
      </T>
      <T variant="h3" color={color} style={font.money} numberOfLines={1}>
        {value}
      </T>
      {hint ? (
        <T variant="caption" muted>
          {hint}
        </T>
      ) : null}
    </Card>
  );
}
