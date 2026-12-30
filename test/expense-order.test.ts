/** Sorting a group's list: the rules (pure), and the choice this phone keeps. */
import { describe, expect, it } from 'vitest';
import { listExpenses, saveExpense } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers } from '../src/db/repo/groups';
import { listSettlements, recordSettlement } from '../src/db/repo/settlements';
import { getSortChoice, setSortChoice } from '../src/db/repo/sortChoice';
import { expenseOrders, settings } from '../src/db/schema';
import { sortEntries, type Sortable } from '../src/domain/expenseOrder';
import { groupEntries } from '../src/features/group/entries';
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
    expect(ids(sortEntries(list, 'newest'))).toEqual(['26a', '25b', '25a', '24a']);
    expect(ids(sortEntries(list, 'oldest'))).toEqual(['24a', '25a', '25b', '26a']);
    expect(ids(list)).toEqual(['24a', '26a', '25b', '25a']); // the input is left alone
  });

  it('a bill added today for a past day sits on that day, not on top', () => {
    const late = { ...item('22z'), createdAt: '2026-12-30T10:00:00.000Z' };
    expect(ids(sortEntries([item('25a'), late, item('21a')], 'newest'))).toEqual(['25a', '22z', '21a']);
  });

  it('within a day the time decides, the ones without a time come before it, and the list agrees with listExpenses', () => {
    const at = (id: string, time: string | null) => ({ ...item(id), time });
    const list = [at('25a', '21:30'), at('25b', null), at('25c', '08:05'), at('25d', null), at('26a', null)];
    expect(ids(sortEntries(list, 'newest'))).toEqual(['26a', '25a', '25c', '25d', '25b']);
    expect(ids(sortEntries(list, 'oldest'))).toEqual(['25b', '25d', '25c', '25a', '26a']);

    const { db, me } = makeDb();
    const g = createGroup(db, { name: 'Trek', type: 'trip', newMembers: [] });
    for (const [description, spentOn, spentTime] of [['Tea', '2026-12-25', '08:05'], ['Cab', '2026-12-25', null], ['Dinner', '2026-12-25', '21:30'], ['Snacks', '2026-12-24', '23:59']] as const)
      expect(saveExpense(db, { groupId: g, description, categoryId: 'cat_food', currency: 'INR', amountMinor: 100, spentOn, spentTime, payers: [{ personId: me, amountMinor: 100 }], splitType: 'equal', splitInputs: [{ personId: me }] }).ok).toBe(true);
    const rows = listExpenses(db, me, { groupId: g });
    const lines = sortEntries(groupEntries(rows, [], () => 'You'), 'newest');
    expect(lines.map((x) => x.title)).toEqual(['Dinner', 'Tea', 'Cab', 'Snacks']);
    expect(ids(lines)).toEqual(ids(rows));
  });

  it('by amount: biggest first, equal ones newest first, discounts last', () => {
    const list = [item('24a', 500), item('25a', 900), item('26a', 500), item('23a', -900), item('22a', 1)];
    expect(ids(sortEntries(list, 'amount'))).toEqual(['25a', '26a', '24a', '22a', '23a']);
  });

  it('gives every phone the same list, whatever order the rows come in', () => {
    const rnd = mulberry32(7);
    const list = [...items('24a', '24b', '25a', '25b', '26a'), { ...item('25c'), createdAt: item('25a').createdAt }, item('23a', 900)];
    for (const by of ['newest', 'oldest', 'amount'] as const) {
      const want = ids(sortEntries(list, by));
      for (let i = 0; i < 20; i++) expect(ids(sortEntries(shuffled(list, rnd), by))).toEqual(want);
    }
  });

  it('payments stand between the expenses by their time', () => {
    const { db, me } = makeDb();
    const g = createGroup(db, { name: 'Trek', type: 'trip', newMembers: [{ displayName: 'Asha' }] });
    const asha = listGroupMembers(db, g).find((m) => m.id !== me)!.id;
    const pay = (settledTime: string | null) => recordSettlement(db, { groupId: g, fromPersonId: asha, toPersonId: me, amountMinor: 100, currency: 'INR', method: 'cash', settledOn: '2026-12-25', settledTime });
    const bill = (spentTime: string | null) => {
      const r = saveExpense(db, { groupId: g, description: 'Tea', categoryId: 'cat_food', currency: 'INR', amountMinor: 100, spentOn: '2026-12-25', spentTime, payers: [{ personId: me, amountMinor: 100 }], splitType: 'equal', splitInputs: [{ personId: me }] });
      return r.ok ? r.value.id : '';
    };
    const want = [bill(null), pay('08:00'), bill('09:00'), pay('21:30')];
    const lines = sortEntries(groupEntries(listExpenses(db, me, { groupId: g }), listSettlements(db, g), () => 'x'), 'oldest');
    expect(ids(lines)).toEqual(want);
    expect(lines.map((x) => x.note)).toEqual([undefined, '8:00 am', '9:00 am', '9:30 pm']);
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
    const list = sortEntries(groupEntries(listExpenses(db, me, { groupId }), [], () => 'x'), 'amount');
    expect(list.map((e) => e.title)).toEqual(['$100', '₹5,000', '$10', '₹9,000 back']);
  });
});

describe('the sort this phone shows', () => {
  it('is kept per group, newest first until another one is picked', () => {
    const { db } = makeDb();
    const [goa, flat] = ['Goa', 'Flat'].map((name) => createGroup(db, { name, type: 'other', newMembers: [] }));
    for (const by of ['amount', 'oldest', 'newest', 'oldest'] as const) {
      setSortChoice(db, goa, by);
      expect([getSortChoice(db, goa), getSortChoice(db, flat)]).toEqual([by, 'newest']);
    }
  });

  it('build 31’s custom order is ignored: a phone that showed it, or gets one from a friend, is on newest first', () => {
    const { db } = makeDb();
    const g = createGroup(db, { name: 'Goa', type: 'trip', newMembers: [] });
    db.insert(expenseOrders).values({ id: g, entryIds: '["x"]' }).run();
    expect(getSortChoice(db, g)).toBe('newest');
    db.insert(settings).values({ key: `sort:${g}`, value: 'custom' }).run(); // no build wrote this, but nothing may break on it
    expect(getSortChoice(db, g)).toBe('newest');
  });
});
