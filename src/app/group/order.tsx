/** Drag a group's expenses and payments into order. Saving stores the order only: no amount or date changes. */
import { format, parseISO } from 'date-fns';
import { useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { getDb } from '../../db/client';
import { getExpenseOrder, getSortChoice, saveExpenseOrder } from '../../db/repo/expenseOrder';
import { listExpenses } from '../../db/repo/expenses';
import { getGroup, listGroupMembers } from '../../db/repo/groups';
import { peopleById } from '../../db/repo/people';
import { listSettlements } from '../../db/repo/settlements';
import { applyOrder, sortEntries, type SortBy } from '../../domain/expenseOrder';
import { formatClock } from '../../domain/clock';
import { formatMoney } from '../../domain/money';
import { groupEntries, type Entry } from '../../features/group/entries';
import { useDbQuery } from '../../hooks/useDbQuery';
import { hapticSuccess } from '../../lib/haptics';
import { goBack } from '../../lib/nav';
import { Button, Empty, Screen, T } from '../../ui/components';
import { confirmAction } from '../../ui/confirm';
import { DragList, type DragItem } from '../../ui/DragList';
import { font, space } from '../../ui/theme';

/** Dragging further than this by hand makes no sense, and every row costs a little on a slow phone. */
const MAX_ROWS = 500;
const SORTS: readonly string[] = ['newest', 'oldest', 'amount', 'custom'] satisfies SortBy[];

interface Line extends DragItem {
  title: string;
  /** "26 Dec, 9:05 pm · Asha paid ₹1,500" */
  below: string;
}

function toLine(e: Entry): Line {
  const day = parseISO(e.date);
  const year = day.getFullYear() === new Date().getFullYear() ? '' : ' yyyy';
  const at = e.time ? `, ${formatClock(e.time)}` : '';
  const paid = `${e.who} ${formatMoney(Math.abs(e.amountMinor), e.currency).replace(/\.00$/, '')}`;
  return { id: e.id, name: e.title, title: e.title, below: `${format(day, `d MMM${year}`)}${at} · ${paid}`, label: `${e.title}, ${format(day, `d MMMM${year}`)}${at}, ${paid}` };
}

export default function OrderExpenses() {
  const { id, sort } = useLocalSearchParams<{ id: string; sort?: string }>();
  // null until something is moved: the list then still follows its sort.
  const [moved, setMoved] = useState<string[] | null>(null);
  const [leaving, setLeaving] = useState(false);

  const data = useDbQuery(
    (db, me) => {
      const group = id ? getGroup(db, id) : undefined;
      if (!group || group.deletedAt) return null;
      const people = peopleById(db);
      const name = (pid: string) => (pid === me ? 'You' : (people.get(pid)?.displayName ?? 'Someone'));
      const entries = groupEntries(listExpenses(db, me, { groupId: id, limit: 5000 }), listSettlements(db, id), name);
      const by = sort && SORTS.includes(sort) ? (sort as SortBy) : getSortChoice(db, id);
      return { entries, start: sortEntries(entries, by, getExpenseOrder(db, id)), shared: listGroupMembers(db, id).length > 1 };
    },
    [id, sort],
  );

  // A friend's expense that arrives meanwhile takes the place it would get in the saved order.
  const shown = data ? (moved ? applyOrder(data.entries, moved) : data.start) : [];
  const changed = !!data && !!moved && shown.some((e, i) => e.id !== data.start[i].id);
  const allowLeaving = usePreventRemove(changed && !leaving, ({ repeat }) =>
    confirmAction('Discard the new order?', 'The expenses stay in the order they were in.', 'Discard', () => {
      setLeaving(true);
      repeat();
    }),
  );

  const back = `/group/${id}` as const;
  const save = () => {
    saveExpenseOrder(getDb().db, id, shown.map((e) => e.id));
    hapticSuccess();
    setLeaving(true);
    allowLeaving();
    goBack(back);
  };

  const renderItem = useCallback(
    (line: Line) => (
      <>
        <T variant="h3" numberOfLines={2}>
          {line.title}
        </T>
        <T variant="small" muted style={font.money}>
          {line.below}
        </T>
      </>
    ),
    [],
  );

  if (!data || data.entries.length < 2)
    return (
      <Screen edges={['bottom']}>
        <Empty
          emoji={data ? '🧾' : '🤷'}
          title={data ? 'Nothing to put in order yet' : 'Group not found'}
          body={data ? 'Add at least two expenses, then you can drag them into the order you want.' : 'It may have been deleted.'}
          action={<Button title="Go back" variant="secondary" onPress={() => goBack(data ? back : '/groups')} />}
        />
      </Screen>
    );

  const rest = shown.slice(MAX_ROWS).map((e) => e.id);
  return (
    <Screen
      scroll={false}
      padded={false}
      edges={[]}
      footer={
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button title="Cancel" variant="secondary" onPress={() => goBack(back)} style={{ flexGrow: 1 }} />
          <Button title="Save" accessibilityLabel="Save this order" onPress={save} style={{ flexGrow: 2 }} />
        </View>
      }
    >
      <DragList
        items={shown.slice(0, MAX_ROWS).map(toLine)}
        renderItem={renderItem}
        onReorder={(ids) => setMoved([...ids, ...rest])}
        header={
          <T muted style={{ paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm }}>
            Hold the three lines at the right and drag. Or tap an expense to move it with buttons. Dates and amounts stay as they are.
            {data.shared ? ' Everyone in the group sees the order you save.' : ''}
          </T>
        }
        footer={
          rest.length ? (
            <T muted style={{ padding: space.lg }}>
              {`Only the first ${MAX_ROWS} can be moved here. The other ${rest.length} stay below them, in the order they have.`}
            </T>
          ) : null
        }
      />
    </Screen>
  );
}
