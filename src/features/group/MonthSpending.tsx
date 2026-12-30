/**
 * What the group spent, on top of the Summary tab: all time, or one month beside the two before it.
 * Each bar is the group's month with my share at its foot; the figures under it carry the same two
 * colours. A bar is one button that reads out both amounts, so nothing depends on colour.
 */
import { format } from 'date-fns';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { groupMonths, type GroupMonth } from '../../db/queries/groupReports';
import { formatMoney } from '../../domain/money';
import { useDbQuery } from '../../hooks/useDbQuery';
import { Card, T } from '../../ui/components';
import { Segmented } from '../../ui/Segmented';
import { font, space, useTheme } from '../../ui/theme';
import { StepButton } from '../reports/PeriodPicker';
import { monthLong, monthShort, ymAdd } from '../reports/range';
import { monthBars, monthBounds, shareOfTotal, shownMonth } from './months';

export type SpendingView = 'all' | 'month';

// Module-level helper keeps the clock out of the render body.
const currentYm = () => format(new Date(), 'yyyy-MM');

export function MonthSpending({ groupId, me, currency, view, onView }: { groupId: string; me: string; currency: string; view: SpendingView; onView: (v: SpendingView) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const months = useDbQuery((db) => groupMonths(db, groupId, currency, me), [groupId, currency, me]);
  const thisYm = currentYm();
  const ym = shownMonth(months, thisYm, picked);
  const { first, last } = monthBounds(months, thisYm);
  const bars = monthBars(months, ym);
  const all = months.reduce((a, m) => ({ totalMinor: a.totalMinor + m.totalMinor, shareMinor: a.shareMinor + m.shareMinor, expenseCount: a.expenseCount + m.expenseCount }), { totalMinor: 0, shareMinor: 0, expenseCount: 0 });
  // Nothing to step through before the first bill.
  const byMonth = view === 'month' && months.length > 0;
  const d = byMonth ? bars[bars.length - 1] : all;
  const percent = shareOfTotal(d.shareMinor, d.totalMinor);

  return (
    <View style={{ marginTop: space.md }}>
      {months.length > 0 ? (
        <Segmented<SpendingView>
          options={[
            { key: 'all', label: 'All time' },
            { key: 'month', label: 'By month' },
          ]}
          value={view}
          onChange={onView}
          style={{ marginBottom: space.md }}
        />
      ) : null}
      <Card>
        {byMonth ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <StepButton label="‹" a11y="Previous month" disabled={ym <= first} onPress={() => setPicked(ymAdd(ym, -1))} />
              <T variant="h3" accessibilityLiveRegion="polite" style={{ flex: 1, textAlign: 'center' }}>
                {monthLong(ym)}
              </T>
              <StepButton label="›" a11y="Next month" disabled={ym >= last} onPress={() => setPicked(ymAdd(ym, 1))} />
            </View>
            <Bars bars={bars} ym={ym} first={first} currency={currency} onPick={setPicked} />
          </>
        ) : null}
        <Amount label="Total spent" minor={d.totalMinor} currency={currency} swatch={byMonth ? 'rest' : undefined} />
        <View style={{ height: space.md }} />
        <Amount label="Your share" minor={d.shareMinor} currency={currency} swatch={byMonth ? 'share' : undefined} />
        {percent ? <T muted>{percent}</T> : null}
        <T variant="small" muted style={{ marginTop: space.md }}>
          {d.expenseCount} {d.expenseCount === 1 ? 'expense' : 'expenses'} · deposits and settle-up payments aren’t spending, so they’re not counted
        </T>
      </Card>
    </View>
  );
}

/** My share in the look's first chart colour, everyone else's part in a tint of it. */
const TINT = 0.55;

function Amount({ label, minor, currency, swatch }: { label: string; minor: number; currency: string; swatch?: 'share' | 'rest' }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel={`${label} ${formatMoney(minor, currency)}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {swatch ? <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: t.chart[0], opacity: swatch === 'share' ? 1 : TINT }} /> : null}
        <T variant="small" muted>
          {label}
        </T>
      </View>
      <T variant="h1" fit style={font.money}>
        {formatMoney(minor, currency)}
      </T>
    </View>
  );
}

const BAR_AREA = 150;

function Bars({ bars, ym, first, currency, onPick }: { bars: GroupMonth[]; ym: string; first: string; currency: string; onPick: (ym: string) => void }) {
  const t = useTheme();
  const max = Math.max(1, ...bars.map((b) => b.totalMinor));
  return (
    <View style={{ marginTop: space.md, marginBottom: space.lg }}>
      <View style={{ flexDirection: 'row' }}>
        {bars.map((b) => {
          const selected = b.ym === ym;
          const height = b.totalMinor > 0 ? Math.max(3, (b.totalMinor / max) * BAR_AREA) : 0;
          const foot = b.totalMinor > 0 ? Math.max(0, Math.min(1, b.shareMinor / b.totalMinor)) * height : 0;
          return (
            <Pressable
              key={b.ym}
              onPress={() => onPick(b.ym)}
              // Before the first bill there is nothing to open.
              disabled={b.ym < first}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled: b.ym < first }}
              accessibilityLabel={`${monthLong(b.ym)}, total spent ${formatMoney(b.totalMinor, currency)}, your share ${formatMoney(b.shareMinor, currency)}`}
              style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.7 : 1 })}
            >
              <View style={{ height: BAR_AREA + 24, justifyContent: 'flex-end', alignItems: 'center' }}>
                <T variant="small" muted={!selected} fit style={{ marginBottom: 3, paddingHorizontal: 2, ...font.money }}>
                  {formatMoney(b.totalMinor, currency, { compact: true })}
                </T>
                <View style={{ width: 46, height, opacity: selected ? 1 : 0.4 }}>
                  <View style={{ height: height - foot, backgroundColor: t.chart[0], opacity: TINT, borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
                  <View style={{ height: foot, backgroundColor: t.chart[0] }} />
                </View>
              </View>
              <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.textMuted, opacity: 0.6 }} />
              <T variant="caption" muted={!selected} style={{ textAlign: 'center', marginTop: 4, fontWeight: selected ? '700' : '400' }}>
                {monthShort(b.ym)}
              </T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
