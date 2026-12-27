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
import { format, parseISO } from 'date-fns';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  avgDailyLastNDays,
  categoryBreakdown,
  categoryMonthMatrix,
  dailySpend,
  incomeSummary,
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
import { BudgetSummaryCard } from '../../features/budgets/BudgetSummaryCard';
import { PeriodPicker } from '../../features/reports/PeriodPicker';
import {
  addDays,
  bucketSeries,
  comparisonLabel,
  daysInRange,
  elapsedDays,
  granularityFor,
  monthLong,
  monthRangeOf,
  monthShort,
  previousPeriod,
  selectionLabel,
  selectionRange,
  ymAdd,
  type Selection,
} from '../../features/reports/range';
import { stackCategoryMonths, OTHER_COLOR } from '../../features/reports/stacked';
import { BarChart, Donut, foldSegments, LineChart, StackedBars } from '../../ui/charts';
import { Button, Card, Empty, Labelled, PageHeader, Row, Screen, SectionHeader, T } from '../../ui/components';
import { Segmented } from '../../ui/Segmented';
import { font, space, useTheme, type Theme } from '../../ui/theme';

type Tab = 'spending' | 'flow';

// Module-level helpers keep the clock out of the render body.
const currentYm = () => format(new Date(), 'yyyy-MM');
const today = () => format(new Date(), 'yyyy-MM-dd');

function loadInsights(db: AppDB, me: string, sel: Selection) {
  const nowYm = currentYm();
  const todayIso = today();
  const isMonth = sel.kind === 'month';
  const isCurrent = isMonth && sel.ym === nowYm;
  const range = selectionRange(sel);
  const summary = periodSummary(db, me, range);
  const prev = periodSummary(db, me, previousPeriod(sel));
  // The 6-month baseline only makes sense for a calendar month.
  const avg6 = isMonth ? sixMonthAverage(db, me, sel.ym) : { avgMinor: null, monthsCounted: 0 };
  const granularity = granularityFor(range);
  const buckets = bucketSeries(dailySpend(db, me, range), range, granularity);
  // Charts that show months end at the selected month, or at the range's last month.
  const endYm = isMonth ? sel.ym : range.to.slice(0, 7);
  const months = Array.from({ length: 6 }, (_, i) => ymAdd(endYm, i - 5));
  const windowRange = { from: monthRangeOf(months[0]).from, to: monthRangeOf(endYm).to };
  const forecast = isCurrent
    ? forecastMonth({
        daysElapsed: Number(todayIso.slice(8, 10)),
        daysInMonth: daysInRange(range),
        spentSoFarMinor: summary.my_share,
        recentDailyAvgMinor: avg6.avgMinor === null ? null : avgDailyLastNDays(db, me, addDays(range.from, -1), 30),
        avg6MonthMinor: avg6.avgMinor,
      })
    : null;
  return {
    base: getSetting(db, 'base_currency') ?? 'INR',
    isMonth,
    isCurrent,
    todayIso,
    daysCounted: Math.max(1, elapsedDays(range, todayIso)),
    range,
    granularity,
    buckets,
    summary,
    prevShare: prev.my_share,
    avg6,
    endYm,
    categories: categoryBreakdown(db, me, range),
    merchants: topMerchants(db, me, range, 5),
    trend: monthlyTrend(db, me, windowRange),
    stacked: stackCategoryMonths(categoryMonthMatrix(db, me, windowRange), months),
    forecast,
    flow: moneyFlow(db, me, range),
    income: incomeSummary(db, range),
    incomes: listIncomes(db, range).slice(0, 5),
  };
}

export default function Insights() {
  const [tab, setTab] = useState<Tab>('spending');
  const [sel, setSel] = useState<Selection>(() => ({ kind: 'month', ym: currentYm() }));
  const d = useDbQuery((db, me) => loadInsights(db, me, sel), [sel]);
  const fmt = (v: number) => formatMoney(v, d.base);
  const period = d.isMonth ? 'this month' : 'this period';

  return (
    <Screen header={<PageHeader title="Insights" />}>
      <Segmented
        options={[
          { key: 'spending', label: 'Spending' },
          { key: 'flow', label: 'Money flow' },
        ]}
        value={tab}
        onChange={setTab}
      />

      <PeriodPicker sel={sel} onChange={setSel} />

      {tab === 'spending' ? (
        <SpendingTab d={d} fmt={fmt} sel={sel} period={period} onPickMonth={(ym) => setSel({ kind: 'month', ym })} />
      ) : (
        <FlowTab d={d} fmt={fmt} period={period} />
      )}

      <Button
        title="📄 Download statement (PDF)"
        variant="secondary"
        onPress={() => router.push({ pathname: '/statement', params: { from: d.range.from, to: d.range.to } })}
        style={{ marginTop: space.xl }}
        accessibilityLabel={`Download statement for ${selectionLabel(sel)}`}
      />
      <T variant="small" muted style={{ textAlign: 'center', marginTop: space.md }}>
        All amounts in {d.base}. Group bills count only your share.
      </T>
    </Screen>
  );
}

type Data = ReturnType<typeof loadInsights>;

function SpendingTab({ d, fmt, sel, period, onPickMonth }: { d: Data; fmt: (v: number) => string; sel: Selection; period: string; onPickMonth: (ym: string) => void }) {
  const t = useTheme();
  const s = d.summary;
  const netLent = s.cash_outflow - s.my_share;
  const vsPrev = pctChange(s.my_share, d.prevShare);
  const vsAvg = d.avg6.avgMinor === null ? null : pctChange(s.my_share, d.avg6.avgMinor);
  // Biggest first, in the look's own chart colours.
  const segments = foldSegments(d.categories.map((c, i) => ({ key: c.category_id, label: c.name, value: c.total, color: sliceColor(t, i) }))).map((x) => (x.color === OTHER_COLOR ? { ...x, color: sliceColor(t, 99) } : x));
  const drill = (categoryId: string) =>
    router.push({ pathname: '/search', params: { ...(categoryId === '__other' ? {} : { categoryId }), from: d.range.from, to: d.range.to } });
  const endShort = monthShort(d.endYm);
  const selectedYm = sel.kind === 'month' ? sel.ym : null;
  const dailyTitle = d.granularity === 'day' ? 'Daily spending' : d.granularity === 'week' ? 'Weekly spending' : 'Monthly spending';

  return (
    <>
      {/* Hero: true spending */}
      <Card style={{ marginTop: space.md }}>
        <T muted>True spending · your share</T>
        <T variant="h1" style={font.money}>
          {fmt(s.my_share)}
        </T>
        <View style={{ flexDirection: 'row', gap: space.lg, marginTop: space.sm }}>
          <Delta label={comparisonLabel(sel)} pct={vsPrev} />
          {d.isMonth ? <Delta label={`vs ${d.avg6.monthsCounted || 6}-month avg`} pct={vsAvg} /> : null}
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
          <T muted>Forecast for {endShort}</T>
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

      {/* Budgets are monthly, so they only appear when one calendar month is selected. */}
      {selectedYm ? <BudgetSummaryCard month={selectedYm} limit={4} /> : null}

      <SectionHeader title={dailyTitle} />
      <Card>
        <BarChart
          data={d.buckets.map((b) => ({ key: b.key, label: b.label, longLabel: b.longLabel, value: b.value }))}
          highlightKey={d.granularity === 'day' && d.todayIso >= d.range.from && d.todayIso <= d.range.to ? d.todayIso : null}
          emptyAfterKey={d.granularity === 'day' && d.todayIso >= d.range.from && d.todayIso < d.range.to ? d.todayIso : null}
          tickEvery={d.granularity === 'day' ? 7 : d.granularity === 'week' ? 4 : 3}
          formatValue={fmt}
        />
      </Card>

      <SectionHeader title="By category" />
      {d.categories.length === 0 ? (
        <Empty emoji="📊" title={`No spending ${period}`} body="Add expenses and your breakdown shows up instantly." />
      ) : (
        <Card>
          <Donut segments={segments} centerTitle="Spent" centerValue={fmt(s.my_share)} formatValue={fmt} />
          <View style={{ marginTop: space.md }}>
            {d.categories.map((c, i) => (
              <Pressable
                key={c.category_id}
                onPress={() => drill(c.category_id)}
                accessibilityRole="button"
                accessibilityLabel={`${c.name} ${fmt(c.total)}, ${Math.round((c.total / Math.max(1, s.my_share)) * 100)} percent. Show expenses`}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, gap: space.sm, opacity: pressed ? 0.6 : 1 })}
              >
                <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: sliceColor(t, i) }} />
                <Labelled style={{ flex: 1 }} numberOfLines={1} text={`${c.icon} ${c.name}`} />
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
          selectedKey={selectedYm ?? d.endYm}
          formatValue={fmt}
        />
        {d.isMonth ? (
          <T variant="small" muted style={{ marginTop: space.sm }}>
            Dashed line: your average over the {d.avg6.monthsCounted || 'previous'} month{d.avg6.monthsCounted === 1 ? '' : 's'} before {endShort}.
          </T>
        ) : null}
      </Card>

      <SectionHeader title="Categories by month" />
      <Card>
        {d.stacked.series.length === 0 ? (
          <T muted>No spending in these six months yet.</T>
        ) : (
          <>
            <StackedBars data={d.stacked} labelFor={monthShort} longLabelFor={monthLong} selectedYm={selectedYm} onPressMonth={onPickMonth} formatValue={fmt} />
            <T variant="small" muted style={{ marginTop: space.sm }}>
              Your top {Math.min(5, d.stacked.series.length)} categories over six months. Tap a month to open it.
            </T>
          </>
        )}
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

function FlowTab({ d, fmt, period }: { d: Data; fmt: (v: number) => string; period: string }) {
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
        <Empty emoji="💰" title={`No income ${period}`} body="Salary, freelance, refunds: add them to see your money flow." />
      ) : (
        <Card>
          {d.income.byCategory.map((c) => (
            <View key={c.category_id} style={{ marginBottom: space.md }} accessibilityLabel={`${c.name} ${fmt(c.total)}`}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Labelled text={`${c.icon} ${c.name}`} />
                <T style={font.money}>{fmt(c.total)}</T>
              </View>
              <View style={{ height: 6, backgroundColor: t.chip, borderRadius: t.radius.pill, marginTop: 4 }}>
                <View style={{ width: `${(c.total / Math.max(1, d.income.total)) * 100}%`, height: 6, backgroundColor: t.owed, borderRadius: t.radius.pill }} />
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
                left={<Labelled variant="h3" text={categoryIcon} />}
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

const sliceColor = (t: Theme, i: number) => t.chart[Math.min(i, t.chart.length - 1)];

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
      <View style={{ height: 8, backgroundColor: t.chip, borderRadius: t.radius.pill, marginTop: 4 }}>
        <View style={{ width: `${(value / max) * 100}%`, height: 8, backgroundColor: color, borderRadius: t.radius.pill }} />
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
