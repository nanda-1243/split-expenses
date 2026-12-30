/**
 * Fix timeline: drag a group's expenses and payments into the order they happened, under the day they
 * happened on. Fix then saves dates and times that say so. Which ones, domain/fixTimeline.ts decides; the
 * list shows them before anything is saved.
 */
import { format, parseISO } from 'date-fns';
import { useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { getDb } from '../../db/client';
import { listExpenses } from '../../db/repo/expenses';
import { getGroup, listGroupMembers } from '../../db/repo/groups';
import { peopleById } from '../../db/repo/people';
import { listSettlements } from '../../db/repo/settlements';
import { getSortChoice, setSortChoice } from '../../db/repo/sortChoice';
import { saveTimeline } from '../../db/repo/timeline';
import { clockAt, formatClock } from '../../domain/clock';
import { fixTimeline, placeMoved, rowDay, timelineRows, type TimelineFix } from '../../domain/fixTimeline';
import { formatMoney } from '../../domain/money';
import { tripDays } from '../../domain/trip';
import { groupEntries, type Entry } from '../../features/group/entries';
import { useDbQuery } from '../../hooks/useDbQuery';
import { todayIso } from '../../lib/dates';
import { hapticSuccess } from '../../lib/haptics';
import { goBack } from '../../lib/nav';
import { Button, Empty, Screen, T } from '../../ui/components';
import { confirmAction } from '../../ui/confirm';
import { DragList, type DragItem } from '../../ui/DragList';
import { font, space, useTheme } from '../../ui/theme';

/** A trip longer than this doesn't show its empty days. */
const MAX_TRIP_DAYS = 31;
/** Dragging further than this by hand makes no sense, and every row costs a little on a slow phone. */
const MAX_ROWS = 500;

interface Line extends DragItem {
  title: string;
  /** An entry's time, the new one if it gets one. */
  time?: string;
  /** "Asha paid ₹1,500", or that a day is empty. */
  below?: string;
  /** What Fix changes: "New time, was 9:05 pm". */
  change?: string;
}

const day = (date: string, how: string) => format(parseISO(date), date.startsWith(String(new Date().getFullYear())) ? how : `${how} yyyy`);

function heading(row: string, date: string, empty: boolean): Line {
  const below = empty ? 'Nothing on this day' : undefined;
  return { id: row, fixed: true, name: '', title: day(date, 'EEE d MMM'), below, label: [day(date, 'EEEE d MMMM'), below].filter(Boolean).join(', ') };
}

function toLine(e: Entry, fix: TimelineFix | undefined): Line {
  const at = fix ? fix.time : e.time;
  const time = at ? formatClock(at) : undefined;
  const below = `${e.who} ${formatMoney(Math.abs(e.amountMinor), e.currency).replace(/\.00$/, '')}`;
  const newDate = fix && fix.date !== e.date;
  const newTime = fix && fix.time !== (e.time || null);
  const before = [newDate && day(e.date, 'd MMM'), e.time && formatClock(e.time)].filter(Boolean).join(', ');
  const change = fix && `New ${newDate ? (newTime ? 'date and time' : 'date') : 'time'}, ${before ? `was ${before}` : 'had none'}`;
  return { id: e.id, name: e.title, title: e.title, time, below, change, label: [e.title, time, below, change].filter(Boolean).join(', ') };
}

export default function FixTimeline() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [now] = useState(() => ({ date: todayIso(), time: clockAt() }));
  const [dragged, setDragged] = useState<{ rows: string[]; moved: ReadonlySet<string> }>({ rows: [], moved: new Set() });
  const [leaving, setLeaving] = useState(false);

  const data = useDbQuery(
    (db, me) => {
      const group = id ? getGroup(db, id) : undefined;
      if (!group || group.deletedAt) return null;
      const people = peopleById(db);
      const name = (pid: string) => (pid === me ? 'You' : (people.get(pid)?.displayName ?? 'Someone'));
      const entries = groupEntries(listExpenses(db, me, { groupId: id, limit: 5000 }), listSettlements(db, id), name);
      const trip = tripDays(group.startOn ?? '', group.endOn ?? '');
      return {
        entries: new Map(entries.map((e) => [e.id, e])),
        oldestFirst: getSortChoice(db, id) === 'oldest',
        trip: trip.length <= MAX_TRIP_DAYS ? trip : [],
        shared: listGroupMembers(db, id).length > 1,
      };
    },
    [id],
  );

  // A day that was on screen stays, even when a friend deletes the last entry on it.
  const days = data ? [...data.trip, ...dragged.rows.flatMap((row) => rowDay(row) ?? [])] : [];
  const rows = data ? placeMoved(timelineRows([...data.entries.values()], data.oldestFirst, days), dragged.rows, dragged.moved) : [];
  const fixes = data ? fixTimeline(rows, data.entries, dragged.moved, data.oldestFirst, now) : [];
  const allowLeaving = usePreventRemove(fixes.length > 0 && !leaving, ({ repeat }) =>
    confirmAction('Leave without fixing?', 'All dates and times stay as they were.', 'Leave', () => {
      setLeaving(true);
      repeat();
    }),
  );

  const renderItem = useCallback(
    (line: Line) =>
      line.fixed ? (
        <View style={{ paddingTop: space.lg, paddingBottom: space.xs, borderBottomWidth: Math.max(1, t.rule), borderBottomColor: t.border }}>
          <T variant="h3" color={t.title}>
            {line.title}
          </T>
          {line.below ? (
            <T variant="small" muted>
              {line.below}
            </T>
          ) : null}
        </View>
      ) : (
        <>
          <T variant="h3" numberOfLines={2}>
            {line.title}
          </T>
          <T variant="small" muted style={font.money}>
            {[line.time, line.below].filter(Boolean).join(' · ')}
          </T>
          {line.change ? (
            <T variant="small" color={t.primary} style={font.money}>
              {line.change}
            </T>
          ) : null}
        </>
      ),
    [t],
  );

  const back = `/group/${id}` as const;
  if (!data || data.entries.size < 2)
    return (
      <Screen edges={['bottom']}>
        <Empty
          emoji={data ? '🧾' : '🤷'}
          title={data ? 'Nothing to put in order yet' : 'Group not found'}
          body={data ? 'Add at least two expenses, then you can drag them into the order they happened.' : 'It may have been deleted.'}
          action={<Button title="Go back" variant="secondary" onPress={() => goBack(data ? back : '/groups')} />}
        />
      </Screen>
    );

  const fix = () => {
    const { db } = getDb();
    saveTimeline(db, id, fixes);
    // Sorted by amount, the group's list wouldn't show what this did.
    if (getSortChoice(db, id) === 'amount') setSortChoice(db, id, 'newest');
    hapticSuccess();
    setLeaving(true);
    allowLeaving();
    goBack(back);
  };

  const fixOf = new Map(fixes.map((f) => [f.id, f]));
  const lines = rows.slice(0, MAX_ROWS).map((row, i) => {
    const date = rowDay(row);
    return date ? heading(row, date, i === rows.length - 1 || !!rowDay(rows[i + 1])) : toLine(data.entries.get(row)!, fixOf.get(row));
  });
  const rest = rows.slice(MAX_ROWS);
  const hidden = rest.filter((row) => !rowDay(row)).length;
  return (
    <Screen
      scroll={false}
      padded={false}
      edges={[]}
      footer={
        <View style={{ gap: space.sm }}>
          <T muted accessibilityLiveRegion="polite" style={{ textAlign: 'center' }}>
            {fixes.length ? `${fixes.length === 1 ? '1 entry gets' : `${fixes.length} entries get`} a new date or time` : 'Nothing to fix yet'}
          </T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button title="Cancel" variant="secondary" onPress={() => goBack(back)} style={{ flexGrow: 1 }} />
            <Button title="Fix" accessibilityLabel="Fix the timeline" disabled={!fixes.length} onPress={fix} style={{ flexGrow: 2 }} />
          </View>
        </View>
      }
    >
      <DragList
        items={lines}
        renderItem={renderItem}
        onReorder={(ids, moved) => setDragged({ rows: [...ids, ...rest], moved: new Set([...dragged.moved, moved]) })}
        header={
          <T muted style={{ paddingHorizontal: space.lg, paddingTop: space.lg }}>
            Put everything in the order it happened, under the right day. Hold the three lines at the right and drag, or tap an entry for buttons. Then tap Fix: what you moved gets a date and time that fit. Amounts and balances stay the same.
            {data.shared ? ' Everyone in the group sees the new dates and times.' : ''}
          </T>
        }
        footer={
          hidden ? (
            <T muted style={{ padding: space.lg }}>
              {`Only the first ${MAX_ROWS} lines can be moved here. The other ${hidden} entries stay below them, as they are.`}
            </T>
          ) : null
        }
      />
    </Screen>
  );
}
