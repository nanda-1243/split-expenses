/** Sorting a group's list and the dragged order: the rules (pure), and what is stored on the phone. */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { expensesCsv } from '../src/db/repo/backup';
import { getSetting, setSetting } from '../src/db/repo/common';
import { getExpenseOrder, getSortChoice, MAX_ORDERED, removeExpenseOrder, saveExpenseOrder, setSortChoice } from '../src/db/repo/expenseOrder';
import { deleteExpense, listExpenses, saveExpense } from '../src/db/repo/expenses';
import { createGroup, getGroup, listGroupMembers, updateGroup } from '../src/db/repo/groups';
import { groupBalanceView } from '../src/db/repo/ledger';
import { listSettlements, recordSettlement } from '../src/db/repo/settlements';
import { activityLog, expenseOrders, expensePayers, expenses, expenseSplits, settlements } from '../src/db/schema';
import { applyOrder, moveItem, sortEntries, type Sortable } from '../src/domain/expenseOrder';
import { groupEntries } from '../src/features/group/entries';
import { CHANGES_MARK_KEY, collectChangeNotices } from '../src/features/notifications/changes';
import { DEFAULT_PREFS } from '../src/features/notifications/planner';
import { makeDb, makeDbWithUsdRate, mulberry32 } from './helpers';

/** "25b" = the second entry made for December 25. */
const item = (id: string, value = 100): Sortable => ({ id, date: `2026-12-${id.slice(0, 2)}`, createdAt: `2026-12-${id.slice(0, 2)}T10:00:0${id.charCodeAt(2) - 97 || 0}.000Z`, value });
const items = (...ids: string[]) => ids.map((id) => item(id));
const ids = (list: { id: string }[]) => list.map((x) => x.id);
const shuffled = <T,>(list: readonly T[], rnd: () => number) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

describe('sorting', () => {
  it('newest and oldest go by day, then by when it was entered', () => {
    const list = items('24a', '26a', '25b', '25a');
    expect(ids(sortEntries(list, 'newest', null))).toEqual(['26a', '25b', '25a', '24a']);
    expect(ids(sortEntries(list, 'oldest', null))).toEqual(['24a', '25a', '25b', '26a']);
    expect(ids(list)).toEqual(['24a', '26a', '25b', '25a']); // the input is left alone
  });

  it('a bill added today for a past day sits on that day, not on top', () => {
    const late = { ...item('22z'), createdAt: '2026-12-30T10:00:00.000Z' };
    expect(ids(sortEntries([item('25a'), late, item('21a')], 'newest', null))).toEqual(['25a', '22z', '21a']);
  });

  it('within a day the time decides, the ones without a time come before it, and the list agrees with listExpenses', () => {
    const at = (id: string, time: string | null) => ({ ...item(id), time });
    const list = [at('25a', '21:30'), at('25b', null), at('25c', '08:05'), at('25d', null), at('26a', null)];
    expect(ids(sortEntries(list, 'newest', null))).toEqual(['26a', '25a', '25c', '25d', '25b']);
    expect(ids(sortEntries(list, 'oldest', null))).toEqual(['25b', '25d', '25c', '25a', '26a']);
    // A bill from 9 am joins a dragged order between the ones from 8 and half past 9 at night.
    expect(ids(applyOrder([...list, at('25z', '09:00')], ['26a', '25a', '25c', '25d', '25b']))).toEqual(['26a', '25a', '25z', '25c', '25d', '25b']);

    const { db, me } = makeDb();
    const g = createGroup(db, { name: 'Trek', type: 'trip', newMembers: [] });
    for (const [description, spentOn, spentTime] of [['Tea', '2026-12-25', '08:05'], ['Cab', '2026-12-25', null], ['Dinner', '2026-12-25', '21:30'], ['Snacks', '2026-12-24', '23:59']] as const)
      expect(saveExpense(db, { groupId: g, description, categoryId: 'cat_food', currency: 'INR', amountMinor: 100, spentOn, spentTime, payers: [{ personId: me, amountMinor: 100 }], splitType: 'equal', splitInputs: [{ personId: me }] }).ok).toBe(true);
    const rows = listExpenses(db, me, { groupId: g });
    const lines = sortEntries(groupEntries(rows, [], () => 'You'), 'newest', null);
    expect(lines.map((x) => x.title)).toEqual(['Dinner', 'Tea', 'Cab', 'Snacks']);
    expect(ids(lines)).toEqual(ids(rows));
  });

  it('by amount: biggest first, equal ones newest first, discounts last', () => {
    const list = [item('24a', 500), item('25a', 900), item('26a', 500), item('23a', -900), item('22a', 1)];
    expect(ids(sortEntries(list, 'amount', null))).toEqual(['25a', '26a', '24a', '22a', '23a']);
  });

  it('gives every phone the same list, whatever order the rows come in', () => {
    const rnd = mulberry32(7);
    const list = [...items('24a', '24b', '25a', '25b', '26a'), { ...item('25c'), createdAt: item('25a').createdAt }, item('23a', 900)];
    for (const by of ['newest', 'oldest', 'amount', 'custom'] as const) {
      const want = ids(sortEntries(list, by, ['25a', '26a', '23a']));
      for (let i = 0; i < 20; i++) expect(ids(sortEntries(shuffled(list, rnd), by, ['25a', '26a', '23a']))).toEqual(want);
    }
  });

  it('custom without a saved order is newest first', () => {
    expect(ids(sortEntries(items('24a', '26a'), 'custom', null))).toEqual(['26a', '24a']);
    expect(ids(applyOrder(items('24a', '26a', '25a'), []))).toEqual(['26a', '25a', '24a']);
  });
});

describe('a dragged order', () => {
  it('is kept as it was dragged, also against the dates; gone and repeated ids are skipped', () => {
    expect(ids(applyOrder(items('24a', '25a', '26a'), ['25a', 'gone', '24a', '25a', '26a']))).toEqual(['25a', '24a', '26a']);
  });

  it('a new bill for today lands on top of a list that runs newest first', () => {
    const saved = ['25b', '25a', '24a', '23a'];
    expect(ids(applyOrder(items('23a', '24a', '25a', '25b', '26a'), saved))).toEqual(['26a', ...saved]);
    // Same day as the top one, but entered later.
    expect(ids(applyOrder(items('23a', '24a', '25a', '25b', '25c'), saved))).toEqual(['25c', ...saved]);
  });

  it('a late bill lands on its own day, even with an old one dragged to the top', () => {
    const saved = ['20a', '25a', '24a', '22a', '21a'];
    expect(ids(applyOrder([...items(...saved), item('22b')], saved))).toEqual(['20a', '25a', '24a', '22b', '22a', '21a']);
    expect(ids(applyOrder([...items(...saved), item('23a')], saved))).toEqual(['20a', '25a', '24a', '23a', '22a', '21a']);
    expect(ids(applyOrder([...items(...saved), item('19a')], saved))).toEqual([...saved, '19a']);
  });

  it('in a list that runs oldest first, a new bill lands at the end', () => {
    const saved = ['21a', '22a', '24a', '25a'];
    expect(ids(applyOrder([...items(...saved), item('26a')], saved))).toEqual([...saved, '26a']);
    expect(ids(applyOrder([...items(...saved), item('23a'), item('20a')], saved))).toEqual(['20a', '21a', '22a', '23a', '24a', '25a']);
  });

  it('several new ones keep the direction of the list between them', () => {
    const down = ['25a', '24a', '23a'];
    expect(ids(applyOrder([...items(...down), ...items('26a', '27a', '26b')], down))).toEqual(['27a', '26b', '26a', ...down]);
    const up = ['23a', '24a', '25a'];
    expect(ids(applyOrder([...items(...up), ...items('26a', '27a', '26b')], up))).toEqual([...up, '26a', '26b', '27a']);
  });

  it('never loses, repeats or reshuffles anything (random orders)', () => {
    const rnd = mulberry32(42);
    for (let run = 0; run < 300; run++) {
      const all = Array.from({ length: 1 + Math.floor(rnd() * 25) }, (_, i) => ({ ...item(`${10 + Math.floor(rnd() * 12)}a`), id: `e${i}`, createdAt: `2026-12-28T10:00:${10 + i}.000Z` }));
      const known = shuffled(ids(all), rnd).slice(0, Math.floor(rnd() * (all.length + 1)));
      const list = ids(applyOrder(all, [...known, 'deleted']));
      expect([...list].sort()).toEqual(ids(all).sort());
      expect(list.filter((id) => known.includes(id))).toEqual(known);
      expect(ids(applyOrder(shuffled(all, rnd), known))).toEqual(list);
      // Saving what is on screen changes nothing on screen.
      expect(ids(applyOrder(all, list))).toEqual(list);
    }
  });

  it('moves one item and keeps the rest', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 0, 99)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b', 'c'], 2, -5)).toEqual(['c', 'a', 'b']);
  });
});

function trip() {
  const { db, me } = makeDb();
  const groupId = createGroup(db, { name: 'Goa', type: 'trip', newMembers: [{ displayName: 'Asha' }] });
  const asha = listGroupMembers(db, groupId).find((m) => m.displayName === 'Asha')!.id;
  const add = (description: string, spentOn: string, amountMinor = 10000, extra: { currency?: string; discount?: boolean } = {}) => {
    const r = saveExpense(db, {
      groupId, description, categoryId: 'cat_food', currency: 'INR', amountMinor, spentOn, ...extra,
      payers: [{ personId: me, amountMinor }], splitType: 'equal', splitInputs: [me, asha].map((personId) => ({ personId })),
    });
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    return r.value.id;
  };
  const [cab, dinner, hotel] = [add('Cab', '2026-12-20'), add('Dinner', '2026-12-21', 25000), add('Hotel', '2026-12-22', 90000)];
  const payment = recordSettlement(db, { groupId, fromPersonId: asha, toPersonId: me, amountMinor: 5000, currency: 'INR', method: 'cash', settledOn: '2026-12-21' });
  /** The list as the Expenses tab shows it. */
  const shown = () => ids(sortEntries(groupEntries(listExpenses(db, me, { groupId }), listSettlements(db, groupId), () => 'x'), getSortChoice(db, groupId), getExpenseOrder(db, groupId)));
  const row = () => db.select().from(expenseOrders).where(eq(expenseOrders.id, groupId)).get();
  const log = () => db.select().from(activityLog).where(eq(activityLog.entityId, `${groupId}:order`)).all().map((a) => a.summary);
  return { db, me, asha, groupId, add, cab, dinner, hotel, payment, shown, row, log };
}

describe('the saved order on the phone', () => {
  it('saving shows it, keeps it, and logs it once; saving the same again does nothing', () => {
    const { db, groupId, cab, dinner, hotel, payment, shown, row, log } = trip();
    expect(getExpenseOrder(db, groupId)).toBeNull();
    expect(shown()).toEqual([hotel, payment, dinner, cab]);
    const mine = [dinner, cab, payment, hotel];
    saveExpenseOrder(db, groupId, mine);
    expect(shown()).toEqual(mine);
    expect(getSortChoice(db, groupId)).toBe('custom');
    expect(row()).toMatchObject({ rev: 1, dirty: 1, deletedAt: null });
    saveExpenseOrder(db, groupId, mine);
    expect(row()!.rev).toBe(1);
    expect(log()).toEqual(['Put the expenses in a custom order']);
    saveExpenseOrder(db, groupId, [...mine].reverse());
    expect(row()!.rev).toBe(2);
    expect(log()).toEqual(['Put the expenses in a custom order', 'Changed the order of the expenses']);
  });

  it('a new bill joins it by date, a deleted one leaves it', () => {
    const { db, groupId, add, cab, dinner, hotel, payment, shown } = trip();
    saveExpenseOrder(db, groupId, [hotel, dinner, payment, cab]);
    const today = add('Ferry', '2026-12-23');
    expect(shown()).toEqual([today, hotel, dinner, payment, cab]);
    deleteExpense(db, dinner);
    expect(shown()).toEqual([today, hotel, payment, cab]);
  });

  it('removing it goes back to newest first, and it can be saved again', () => {
    const { db, groupId, cab, dinner, hotel, payment, shown, row } = trip();
    removeExpenseOrder(db, groupId); // nothing saved: nothing written
    expect(row()).toBeUndefined();
    saveExpenseOrder(db, groupId, [cab, dinner, hotel, payment]);
    removeExpenseOrder(db, groupId);
    expect(getExpenseOrder(db, groupId)).toBeNull();
    expect(row()).toMatchObject({ rev: 2, dirty: 1 });
    expect(row()!.deletedAt).not.toBeNull();
    expect(shown()).toEqual([hotel, payment, dinner, cab]);
    saveExpenseOrder(db, groupId, [cab, dinner, hotel, payment]);
    expect(row()).toMatchObject({ rev: 3, deletedAt: null });
    expect(shown()).toEqual([cab, dinner, hotel, payment]);
  });

  it('remembers the sort per group, on this phone only', () => {
    const { db, groupId, cab, dinner, hotel, payment, shown, row } = trip();
    const other = createGroup(db, { name: 'Flat', type: 'home', newMembers: [] });
    setSortChoice(db, groupId, 'amount');
    expect(shown()).toEqual([hotel, dinner, cab, payment]);
    expect(getSortChoice(db, other)).toBe('newest');
    setSortChoice(db, groupId, 'oldest');
    expect(shown()).toEqual([cab, dinner, payment, hotel]);
    expect(row()).toBeUndefined(); // nothing to sync
  });

  it('a phone that never picked a sort shows a friend’s saved order; one that did keeps its own', () => {
    const { db, groupId, cab, dinner, hotel, payment } = trip();
    const friendSaves = (list: string[] | null) => {
      const values = { id: groupId, entryIds: JSON.stringify(list ?? []), deletedAt: list ? null : '2026-12-28T00:00:00.000Z', dirty: 0 };
      db.insert(expenseOrders).values(values).onConflictDoUpdate({ target: expenseOrders.id, set: values }).run();
    };
    setSortChoice(db, groupId, 'oldest');
    setSortChoice(db, groupId, 'newest'); // back to the default is not a choice against a later saved order
    friendSaves([cab, hotel, dinner, payment]);
    expect(getSortChoice(db, groupId)).toBe('custom');
    setSortChoice(db, groupId, 'newest'); // but this is
    friendSaves([hotel, cab, dinner, payment]);
    expect(getSortChoice(db, groupId)).toBe('newest');
    setSortChoice(db, groupId, 'custom');
    expect(getSortChoice(db, groupId)).toBe('custom');
    friendSaves(null);
    expect(getSortChoice(db, groupId)).toBe('newest');
  });

  it('never touches amounts, shares, balances or dates, nor any other list', () => {
    const { db, me, groupId, cab, dinner, hotel, payment } = trip();
    const money = () =>
      JSON.stringify([
        db.select().from(expenses).all(),
        db.select().from(expensePayers).all(),
        db.select().from(expenseSplits).all(),
        db.select().from(settlements).all(),
        [...groupBalanceView(db, getGroup(db, groupId)!).net.entries()].map(([c, m]) => [c, [...m]]),
        listExpenses(db, me),
        expensesCsv(db),
      ]);
    const before = money();
    saveExpenseOrder(db, groupId, [payment, cab, dinner, hotel]);
    for (const by of ['newest', 'oldest', 'amount', 'custom'] as const) setSortChoice(db, groupId, by);
    removeExpenseOrder(db, groupId);
    expect(money()).toBe(before);
  });

  it('a damaged order counts as none, and an over-long one is cut to what the server takes', () => {
    const { db, groupId, cab, row } = trip();
    saveExpenseOrder(db, groupId, [cab, cab]);
    expect(getExpenseOrder(db, groupId)).toEqual([cab]);
    for (const bad of ['{oops', '{"a":1}', 'null']) {
      db.update(expenseOrders).set({ entryIds: bad }).run();
      expect(getExpenseOrder(db, groupId)).toBeNull();
      expect(getSortChoice(db, groupId)).toBe('newest');
    }
    saveExpenseOrder(db, groupId, Array.from({ length: MAX_ORDERED + 5 }, (_, i) => `id${i}`));
    expect(JSON.parse(row()!.entryIds)).toHaveLength(MAX_ORDERED);
  });

  it('sorts by amount across currencies, with discounts below every bill', () => {
    const { db, me } = makeDbWithUsdRate(83);
    const groupId = createGroup(db, { name: 'Goa', type: 'trip', newMembers: [] });
    const add = (description: string, currency: string, amountMinor: number, discount = false) =>
      saveExpense(db, { groupId, description, categoryId: 'cat_food', currency, amountMinor, discount, spentOn: '2026-12-20', payers: [{ personId: me, amountMinor }], splitType: 'equal', splitInputs: [{ personId: me }] });
    add('₹5,000', 'INR', 500000);
    add('$100', 'USD', 10000);
    add('₹9,000 back', 'INR', 900000, true);
    add('$10', 'USD', 1000);
    const list = sortEntries(groupEntries(listExpenses(db, me, { groupId }), [], () => 'x'), 'amount', null);
    expect(list.map((e) => e.title)).toEqual(['$100', '₹5,000', '$10', '₹9,000 back']);
  });

  it('friends hear of a new order next to a rename, not instead of it', () => {
    const { db, me, asha, groupId, cab, dinner } = trip();
    let seq = 0;
    const arriveFrom = (actor: string) => {
      for (const r of db.select().from(activityLog).where(eq(activityLog.dirty, 1)).orderBy(activityLog.createdAt, activityLog.id).all())
        db.update(activityLog).set({ actorPersonId: actor, dirty: 0, serverSeq: ++seq, createdAt: '2026-12-28T10:00:00.000Z' }).where(eq(activityLog.id, r.id)).run();
    };
    const collect = () => collectChangeNotices(db, DEFAULT_PREFS, new Date('2026-12-28T12:00:00'), null);
    arriveFrom(me);
    setSetting(db, CHANGES_MARK_KEY, JSON.stringify({ me, seq }));
    updateGroup(db, groupId, { name: 'Goa 2026' });
    saveExpenseOrder(db, groupId, [cab, dinner]);
    saveExpenseOrder(db, groupId, [dinner, cab]);
    arriveFrom(asha);
    const [n] = collect();
    expect(n.title).toBe('2 changes in Goa 2026');
    expect(n.body).toContain('Asha changed the order of the expenses');
    expect(n.body.split('\n')).toHaveLength(2);
    expect(getSetting(db, `sort:${groupId}`)).toBeUndefined();
  });
});
