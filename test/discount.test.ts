import { describe, expect, it } from 'vitest';
import { categoryBreakdown, periodSummary, topMerchants } from '../src/db/queries/analytics';
import { groupCsv, groupSummary } from '../src/db/queries/groupReports';
import { depositPairs } from '../src/db/repo/deposits';
import { getExpense, listExpenses, saveExpense } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers } from '../src/db/repo/groups';
import { applyImport, planImport } from '../src/db/repo/importer';
import { groupLedgers, loadLedger } from '../src/db/repo/ledger';
import { groupDebts, netBalances } from '../src/domain/balances';
import { discountShares } from '../src/domain/discount';
import { parseImport } from '../src/domain/importCsv';
import { makeDb } from './helpers';

const RANGE = { from: '2026-12-01', to: '2026-12-31' };

function trip() {
  const { db, me } = makeDb();
  const g = createGroup(db, { name: 'Hills', type: 'trip', newMembers: [{ displayName: 'Asha' }, { displayName: 'Ravi' }] });
  const id = (n: string) => listGroupMembers(db, g).find((m) => m.displayName === n)!.id;
  const [asha, ravi] = [id('Asha'), id('Ravi')];
  const add = (description: string, amountMinor: number, payer: string, people: string[], extra: object = {}) => {
    const r = saveExpense(db, {
      groupId: g, description, categoryId: 'cat_shopping', currency: 'INR', amountMinor, spentOn: '2026-12-25',
      payers: [{ personId: payer, amountMinor }], splitType: 'equal', splitInputs: people.map((personId) => ({ personId })), ...extra,
    });
    if (!r.ok) throw new Error(r.error.code);
    return r.value.id;
  };
  const net = () => Object.fromEntries(groupLedgers(db).find((x) => x.group.id === g)!.net.get('INR') ?? []);
  return { db, me, g, asha, ravi, add, net };
}

describe('discounts', () => {
  it('a separate discount gives the same costs and balances as lowering the bill', () => {
    const a = trip();
    a.add('Rentals', 380000, a.me, [a.me, a.asha, a.ravi]);
    a.add('Discount', 80000, a.me, [a.me, a.asha, a.ravi], { discount: true });
    const b = trip();
    b.add('Rentals', 300000, b.me, [b.me, b.asha, b.ravi]);
    const shape = (x: ReturnType<typeof trip>) => {
      const s = groupSummary(x.db, x.g)!;
      return { total: s.totalSpendMinor, m: s.members.map((m) => [m.name, m.paidMinor, m.finalBalanceMinor]), cat: s.byCategory.map((c) => c.amountMinor) };
    };
    expect(shape(a)).toMatchObject({ total: 300000, cat: [300000] });
    // Rounding may place a paisa differently (two roundings instead of one), never more.
    shape(a).m.forEach(([n, paid, bal], i) => {
      expect([n, paid]).toEqual(shape(b).m[i].slice(0, 2));
      expect(Math.abs((bal as number) - (shape(b).m[i][2] as number))).toBeLessThanOrEqual(1);
    });
    expect(periodSummary(a.db, a.me, RANGE).my_share).toBeGreaterThanOrEqual(99999);
    expect(categoryBreakdown(a.db, a.me, RANGE)[0].total).toBe(periodSummary(a.db, a.me, RANGE).my_share);
    expect(topMerchants(a.db, a.me, RANGE).map((m) => m.merchant)).toEqual(['Rentals']);
    expect(groupCsv(a.db, a.g)).toContain('2026-12-25,,discount,Discount,Shopping,-800.00');
    // Unsimplified debts agree with the net balances too.
    const l = loadLedger(a.db, a.g);
    const owed = new Map<string, number>();
    for (const d of groupDebts(l.expenses, l.settlements, false)) {
      owed.set(d.from, (owed.get(d.from) ?? 0) - d.amountMinor);
      owed.set(d.to, (owed.get(d.to) ?? 0) + d.amountMinor);
    }
    expect(owed).toEqual(new Map([...netBalances(l.expenses, l.settlements).get('INR')!].filter(([, v]) => v !== 0)));
  });

  it('is stored negative and stays one through an edit; it is never offered as a deposit', () => {
    const { db, me, asha, g, add } = trip();
    const id = add('Refund', 10000, me, [asha], { discount: true });
    expect(getExpense(db, id)).toMatchObject({ amountMinor: -10000, payers: [{ amountMinor: -10000 }], splits: [{ amountMinor: -10000 }] });
    expect(depositPairs(getExpense(db, id)!)).toBeNull();
    add('Refund', 5000, me, [asha], { discount: true, id });
    expect(listExpenses(db, me, { groupId: g })).toMatchObject([{ amountMinor: -5000, myNetMinor: -5000 }]);
    add('Not a refund', 5000, me, [asha], { id });
    expect(getExpense(db, id)!.amountMinor).toBe(5000);
  });

  it('off several bills: shared in proportion to what each person had on them', () => {
    const s = (o: Record<string, number>) => ({ splits: Object.entries(o).map(([personId, amountMinor]) => ({ personId, amountMinor })) });
    // Rentals split 3 ways, poncho for a+b only: a and b had 450, c had 300 of 1,200.
    const r = discountShares(12000, [s({ a: 30000, b: 30000, c: 30000 }), s({ a: 15000, b: 15000 })], ['a', 'b', 'c', 'd'])!;
    expect(Object.fromEntries(r)).toEqual({ a: 4500, b: 4500, c: 3000 });
    const odd = discountShares(70000, [s({ a: 63333, b: 63333, c: 63334 })], ['a', 'b', 'c'])!;
    expect([...odd.values()].reduce((x, y) => x + y, 0)).toBe(70000);
    expect(discountShares(100, [], ['a'])).toBeNull();
    expect(discountShares(0, [s({ a: 1 })], ['a'])).toEqual(new Map([['a', 0]]));
  });

  it('imports with type=discount, once', () => {
    const { db } = makeDb();
    const p = parseImport('type,group,date,description,amount,paid_by,split\nexpense,Hills,2026-12-25,Rentals,3800,Me,Me;Asha\ndiscount,Hills,2026-12-25,Rental discount,700,Me,Me;Asha\n', 'INR');
    expect(p.errors).toEqual([]);
    const r = applyImport(db, p, 'Me');
    expect(r).toMatchObject({ imported: 2, failed: [] });
    expect(groupSummary(db, r.groupIds.get('Hills')!)!.totalSpendMinor).toBe(310000);
    expect(planImport(db, p, 'Me').counts).toEqual({ new: 0, duplicates: 2, invalid: 0 });
  });
});
