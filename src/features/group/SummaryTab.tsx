import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { getDb } from '../../db/client';
import { groupSummary, type MemberStatement } from '../../db/queries/groupReports';
import { getTripChecklist, setTripChecklistItem } from '../../db/repo/groups';
import { formatMoney } from '../../domain/money';
import { dayWiseTotals, DEFAULT_TRIP_CHECKLIST, validateTripDates, type DayRange, type TripDatesError } from '../../domain/trip';
import { useDbQuery } from '../../hooks/useDbQuery';
import { todayIso } from '../../lib/dates';
import { Card, Chip, Field, Labelled, Money, SectionHeader, T } from '../../ui/components';
import { Segmented } from '../../ui/Segmented';
import { usePeopleColors } from '../../ui/peopleColors';
import { space, useTheme } from '../../ui/theme';
import { MonthSpending, type SpendingView } from './MonthSpending';
import { Bar, CheckRow, dayLabel, memberBalancePhrase, type GroupCtx } from './shared';
import { depositNote, spendingRows } from './spendingShare';

type RangeKind = DayRange['kind'];
const RANGE_ERROR: Record<TripDatesError, string> = {
  INVALID_START: '“From” should look like 2026-12-01.',
  INVALID_END: '“To” should look like 2026-12-31.',
  END_BEFORE_START: '“To” is before “From”.',
  END_WITHOUT_START: 'Add a “From” date.',
  TOO_LONG: 'Pick a range of at most a year.',
};
/** "All time" can span years; show the most recent days unless expanded. */
const ALL_TIME_VISIBLE_DAYS = 31;

export function SummaryTab({ ctx }: { ctx: GroupCtx }) {
  const t = useTheme();
  const { group, me, name } = ctx;
  // A trip is one story: it opens on its whole cost. A flat is lived in month by month.
  const [view, setView] = useState<SpendingView>(ctx.group.type === 'trip' ? 'all' : 'month');
  const [currency, setCurrency] = useState<string | undefined>(undefined);
  const hasTripDates = !!group.startOn;
  const [pickedKind, setRangeKind] = useState<RangeKind>(hasTripDates ? 'trip' : 'all');
  // Trip dates can be cleared in Settings while this tab remembers 'trip'.
  const rangeKind: RangeKind = pickedKind === 'trip' && !hasTripDates ? 'all' : pickedKind;
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [showAllDays, setShowAllDays] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const data = useDbQuery(
    (db) => ({ summary: groupSummary(db, group.id, currency), checklist: getTripChecklist(db, group.id) }),
    [group.id, currency],
  );
  const s = data.summary;
  if (!s) return null;
  const cur = s.currency;

  // Trip range: start..end; an open-ended trip runs to today (or just the start day if it hasn't begun).
  const tripTo = group.endOn ?? (todayIso() > (group.startOn ?? '') ? todayIso() : group.startOn);
  const customError = rangeKind === 'custom' && (from || to) ? validateTripDates(from, to || null) : null;
  const range: DayRange =
    rangeKind === 'trip'
      ? { kind: 'trip', from: group.startOn, to: tripTo }
      : rangeKind === 'custom'
        ? { kind: 'custom', from: customError ? null : from, to: customError ? null : to || from }
        : { kind: 'all' };
  const days = dayWiseTotals(s.dayRows, range);
  const visibleDays = rangeKind === 'all' && !showAllDays ? days.slice(-ALL_TIME_VISIBLE_DAYS) : days;
  const maxDay = Math.max(1, ...days.map((d) => d.amountMinor));
  const rangeTotal = days.reduce((a, d) => a + d.amountMinor, 0);
  const mine = s.members.find((m) => m.personId === me);
  const others = s.members.filter((m) => m.personId !== me);
  // With a month on top, the totals further down say that they still cover everything.
  const allTime = view === 'month' && s.expenseCount > 0 ? <T variant="small" muted>All time</T> : undefined;
  const maxCat = Math.max(1, ...s.byCategory.map((c) => c.amountMinor));

  return (
    <View>
      {s.currencies.length > 1 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: space.md }}>
          {s.currencies.map((c) => (
            <Chip key={c} label={c} active={c === cur} onPress={() => setCurrency(c)} />
          ))}
        </View>
      )}

      <MonthSpending groupId={group.id} me={me} currency={cur} view={view} onView={setView} />

      {/* Day-wise totals */}
      <SectionHeader title="Day-wise spending" />
      <Segmented<RangeKind>
        options={[...(hasTripDates ? [{ key: 'trip' as const, label: 'Trip days' }] : []), { key: 'all', label: 'All time' }, { key: 'custom', label: 'Custom' }]}
        value={rangeKind}
        onChange={(k) => {
          setRangeKind(k);
          setShowAllDays(false);
        }}
      />
      {rangeKind === 'custom' && (
        <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
          <View style={{ flex: 1 }}>
            <Field label="From" placeholder="YYYY-MM-DD" value={from} onChangeText={setFrom} autoCapitalize="none" accessibilityLabel="From date" />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="To" placeholder="YYYY-MM-DD" value={to} onChangeText={setTo} autoCapitalize="none" accessibilityLabel="To date" />
          </View>
        </View>
      )}
      {customError && (from.length >= 10 || to.length >= 10) ? <T color={t.danger}>{RANGE_ERROR[customError]}</T> : null}
      <Card style={{ marginTop: space.md }}>
        {days.length === 0 ? (
          <T muted>{rangeKind === 'custom' ? 'Pick a date range to see daily totals.' : 'No spending yet.'}</T>
        ) : (
          <>
            <T variant="small" muted style={{ marginBottom: space.sm }}>
              {formatMoney(rangeTotal, cur)} over {days.length} {days.length === 1 ? 'day' : 'days'}
            </T>
            {visibleDays.map((d, i) => (
              <View key={d.date} style={{ paddingVertical: 6 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <T variant="small">{rangeKind === 'trip' ? `Day ${i + 1} · ${dayLabel(d.date)}` : dayLabel(d.date)}</T>
                  <T variant="small" muted={d.amountMinor === 0}>
                    {formatMoney(d.amountMinor, cur)}
                  </T>
                </View>
                <Bar ratio={d.amountMinor / maxDay} style={{ marginTop: 4 }} />
              </View>
            ))}
            {rangeKind === 'all' && days.length > ALL_TIME_VISIBLE_DAYS && (
              <Pressable accessibilityRole="button" onPress={() => setShowAllDays((v) => !v)} style={{ paddingTop: space.sm }}>
                <T variant="small" color={t.primary}>
                  {showAllDays ? 'Show recent days only' : `Show all ${days.length} days`}
                </T>
              </Pressable>
            )}
          </>
        )}
      </Card>

      {/* Everyone's totals, visible to every member (with sync, each member's app shows the same). */}
      {s.members.length > 0 && (
        <>
          <SectionHeader title="Cost per member" right={allTime} />
          {t.form.people ? <CostBars rows={spendingRows(s.members, me)} currency={cur} /> : null}
          <Card style={{ paddingVertical: 0 }}>
            <View style={{ flexDirection: 'row', paddingTop: t.form.list === 'sheet' ? space.md : 0, paddingBottom: space.xs, borderBottomWidth: Math.max(1, t.rule), borderBottomColor: t.border }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <T variant="caption" muted style={{ flex: 1 }}>
                Member
              </T>
              <T variant="caption" muted style={{ width: 104, textAlign: 'right' }}>
                Total cost
              </T>
              <T variant="caption" muted style={{ width: 104, textAlign: 'right' }}>
                Paid
              </T>
            </View>
            {spendingRows(s.members, me).map((r) => (
              <View
                key={r.personId}
                accessible
                accessibilityLabel={`${r.isMe ? 'You' : r.name}: total cost ${formatMoney(r.shareMinor, cur)}, paid ${formatMoney(r.paidMinor, cur)}${depositNote(r, cur) ? `, ${depositNote(r, cur)}` : ''}`}
                style={{ paddingVertical: space.sm, borderBottomWidth: Math.max(1, t.rule), borderBottomColor: t.border }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <T style={{ flex: 1 }}>{r.isMe ? 'You' : r.name}</T>
                  <T variant="h3" style={{ width: 104, textAlign: 'right' }}>
                    {formatMoney(r.shareMinor, cur)}
                  </T>
                  <T muted style={{ width: 104, textAlign: 'right' }}>
                    {formatMoney(r.paidMinor, cur)}
                  </T>
                </View>
                {depositNote(r, cur) && (
                  <T variant="small" muted>
                    {depositNote(r, cur)}
                  </T>
                )}
              </View>
            ))}
            <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 40 }} accessible accessibilityLabel={`Group total ${formatMoney(s.totalSpendMinor, cur)}`}>
              <T variant="h3" style={{ flex: 1 }}>
                Total
              </T>
              <T variant="h3" style={{ width: 104, textAlign: 'right' }}>
                {formatMoney(s.totalSpendMinor, cur)}
              </T>
              <T muted style={{ width: 104, textAlign: 'right' }}>
                {formatMoney(s.members.reduce((a, m) => a + m.paidMinor, 0), cur)}
              </T>
            </View>
            <T variant="small" muted style={{ marginTop: space.sm }}>
              Total cost is each person’s share of the expenses, whoever paid. Paid is what they paid for expenses. Discounts are taken off both. A deposit is money given to another member, so it’s nobody’s cost.
            </T>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Share cost per member"
              onPress={() => router.push({ pathname: '/group/share-cost', params: { id: group.id, currency: cur } })}
              style={{ marginTop: space.sm, minHeight: 44, justifyContent: 'center' }}
            >
              <T variant="h3" color={t.primary}>
                Share with the group
              </T>
            </Pressable>
          </Card>
        </>
      )}

      {/* Your statement */}
      {mine && (
        <>
          <SectionHeader title="Your spending" right={allTime} />
          <Card>
            <Statement m={mine} currency={cur} isMe />
          </Card>
        </>
      )}

      {others.length > 0 && (
        <>
          <SectionHeader title="Others’ spending" right={allTime} />
          <Card style={{ paddingVertical: space.xs }}>
            {others.map((m) => {
              const open = expanded === m.personId;
              return (
                <View key={m.personId} style={{ paddingVertical: space.sm }}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: open }}
                    accessibilityLabel={`${name(m.personId)}, ${memberBalancePhrase(m.finalBalanceMinor, cur, false)}`}
                    onPress={() => setExpanded(open ? null : m.personId)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 }}
                  >
                    <T variant="h3" style={{ flex: 1 }} numberOfLines={1}>
                      {m.name}
                      {m.isMember ? '' : ' (left)'}
                    </T>
                    <T color={m.finalBalanceMinor > 0 ? t.owed : m.finalBalanceMinor < 0 ? t.owe : t.settled}>
                      {memberBalancePhrase(m.finalBalanceMinor, cur, false)}
                    </T>
                    <T muted>{open ? '▾' : '▸'}</T>
                  </Pressable>
                  {open && (
                    <View style={{ marginTop: space.sm }}>
                      <Statement m={m} currency={cur} isMe={false} />
                    </View>
                  )}
                </View>
              );
            })}
          </Card>
        </>
      )}

      {/* Categories */}
      <SectionHeader title="By category" right={allTime} />
      <Card>
        {s.byCategory.length === 0 ? (
          <T muted>No spending yet.</T>
        ) : (
          s.byCategory.map((c) => (
            <View key={c.categoryId} style={{ paddingVertical: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <Labelled style={{ flex: 1 }} numberOfLines={1} text={`${c.emoji} ${c.name}`} />
                <T variant="small" muted>
                  {s.totalSpendMinor > 0 ? `${Math.round((c.amountMinor / s.totalSpendMinor) * 100)}%` : ''}
                </T>
                <T variant="h3">{formatMoney(c.amountMinor, cur)}</T>
              </View>
              <Bar ratio={c.amountMinor / maxCat} style={{ marginTop: 4 }} />
            </View>
          ))
        )}
      </Card>

      {group.type === 'trip' && (
        <>
          <SectionHeader title={`Trip checklist · ${data.checklist.size}/${DEFAULT_TRIP_CHECKLIST.length}`} />
          <Card style={{ paddingVertical: space.sm }}>
            {DEFAULT_TRIP_CHECKLIST.map((item) => (
              <CheckRow
                key={item.id}
                label={item.label}
                checked={data.checklist.has(item.id)}
                onToggle={() => setTripChecklistItem(getDb().db, group.id, item.id, !data.checklist.has(item.id))}
              />
            ))}
          </Card>
        </>
      )}
    </View>
  );
}

/** A − B + C − D statement, the parts of one person's balance. */
function Statement({ m, currency, isMe }: { m: MemberStatement; currency: string; isMe: boolean }) {
  const t = useTheme();
  const who = isMe ? 'You' : m.name;
  const lines: [string, string, number, string][] = [
    ['A', `${who} paid for the group`, m.paidMinor, '+'],
    ['B', `${isMe ? 'Your' : `${m.name}’s`} share of expenses`, m.shareMinor, '−'],
    ['C', `Deposits & settle-ups ${isMe ? 'you' : 'they'} paid`, m.settledPaidMinor, '+'],
    ['D', `Deposits & settle-ups ${isMe ? 'you' : 'they'} received`, m.settledReceivedMinor, '−'],
  ];
  return (
    <View>
      {lines.map(([k, label, v, sign]) => (
        <View key={k} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 4, gap: space.sm }}>
          <T variant="caption" muted style={{ width: 16 }}>
            {k}
          </T>
          <T style={{ flex: 1 }} variant="small">
            {label}
          </T>
          <T variant="small" muted={v === 0}>
            {sign} {formatMoney(v, currency)}
          </T>
        </View>
      ))}
      <View style={{ height: 1, backgroundColor: t.border, marginVertical: space.sm }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <T variant="h3" style={{ flex: 1 }}>
          Final balance (A − B + C − D)
        </T>
        <Money minor={m.finalBalanceMinor} currency={currency} signed />
      </View>
      <T variant="small" muted style={{ marginTop: 2 }}>
        {who} {memberBalancePhrase(m.finalBalanceMinor, currency, isMe)}
      </T>
    </View>
  );
}

/** Each member's cost as a bar in their colour (Faces look). The table below has the figures for screen readers. */
function CostBars({ rows, currency }: { rows: { personId: string; name: string; isMe: boolean; shareMinor: number }[]; currency: string }) {
  const colorOf = usePeopleColors();
  const shown = rows.filter((r) => r.shareMinor > 0).slice(0, 8);
  const max = Math.max(1, ...shown.map((r) => r.shareMinor));
  if (shown.length < 2) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginBottom: space.md }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {shown.map((r) => (
        <View key={r.personId} style={{ flex: 1, alignItems: 'center' }}>
          <T fit style={{ fontWeight: '700', fontSize: shown.length > 6 ? 11.5 : 13.5 }}>
            {formatMoney(r.shareMinor, currency, { compact: true }).replace(/^\D+/, '')}
          </T>
          <View style={{ alignSelf: 'stretch', height: Math.max(6, (r.shareMinor / max) * 130), backgroundColor: colorOf(r.personId), borderTopLeftRadius: 11, borderTopRightRadius: 11, borderBottomLeftRadius: 4, borderBottomRightRadius: 4, marginVertical: 5 }} />
          <T variant="small" numberOfLines={1} style={{ fontWeight: '600' }}>
            {r.isMe ? 'You' : r.name.split(' ')[0]}
          </T>
        </View>
      ))}
    </View>
  );
}
