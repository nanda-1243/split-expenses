import { describe, expect, it } from 'vitest';
import { groupSummary, groupCsv } from '../src/db/queries/groupReports';
import { changeDepositBackToExpense, depositPairs, markExpenseAsDeposit } from '../src/db/repo/deposits';
import { getExpense, listExpenses, saveExpense } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers } from '../src/db/repo/groups';
import { applyImport, planImport } from '../src/db/repo/importer';
import { groupLedgers } from '../src/db/repo/ledger';
import { listSettlements, recordSettlement } from '../src/db/repo/settlements';
import { updatePerson } from '../src/db/repo/people';
import { parseImport } from '../src/domain/importCsv';
import { derivedUuid } from '../src/lib/id';
import type { AppDB } from '../src/db/types';
import { makeDb } from './helpers';

const amt = (o: Record<string, number>) => Object.entries(o).map(([personId, amountMinor]) => ({ personId, amountMinor }));

function trip() {
  const { db, me } = makeDb();
  const g = createGroup(db, { name: 'Hills', type: 'trip', newMembers: [{ displayName: 'Asha' }, { displayName: 'Ravi' }] });
  const id = (n: string) => listGroupMembers(db, g).find((m) => m.displayName === n)!.id;
  const asha = id('Asha');
  const ravi = id('Ravi');
  const add = (description: string, payers: Record<string, number>, split: Record<string, number>) => {
    const total = Object.values(payers).reduce((a, b) => a + b, 0);
    const r = saveExpense(db, {
      groupId: g, description, categoryId: 'cat_travel', currency: 'INR', amountMinor: total, spentOn: '2026-12-25',
      payers: amt(payers), splitType: 'exact', splitInputs: Object.entries(split).map(([personId, value]) => ({ personId, value })),
    });
    if (!r.ok) throw new Error(r.error.code);
    return r.value.id;
  };
  add('Package', { [ravi]: 90000 }, { [me]: 30000, [asha]: 30000, [ravi]: 30000 });
  return { db, me, g, asha, ravi, add };
}
const nets = (db: AppDB, g: string) => [...(groupLedgers(db).find((x) => x.group.id === g)!.net.get('INR') ?? [])].filter(([, v]) => v !== 0).sort();
const cost = (db: AppDB, g: string, p: string) => groupSummary(db, g)!.members.find((m) => m.personId === p)!;

describe('deposits', () => {
  it('stop counting as spending while every balance stays the same, and can be changed back', () => {
    const { db, g, asha, ravi, add } = trip();
    const e = add('Asha travel money', { [asha]: 50000 }, { [ravi]: 50000 });
    const before = nets(db, g);
    expect(cost(db, g, ravi).shareMinor).toBe(80000); // inflated by the deposit

    markExpenseAsDeposit(db, e);
    expect(nets(db, g)).toEqual(before);
    expect(cost(db, g, ravi)).toMatchObject({ shareMinor: 30000, paidMinor: 90000, depositReceivedMinor: 50000, settledReceivedMinor: 50000 });
    expect(cost(db, g, asha)).toMatchObject({ shareMinor: 30000, paidMinor: 0, depositPaidMinor: 50000 });
    expect(groupSummary(db, g)!.totalSpendMinor).toBe(90000);
    expect(listSettlements(db, g)).toMatchObject([{ kind: 'deposit', note: 'Asha travel money', settledOn: '2026-12-25', amountMinor: 50000, sourceExpenseId: e }]);
    expect(groupCsv(db, g)).toContain('2026-12-25,,deposit,Asha paid Ravi,Deposit,500.00');
    expect(() => markExpenseAsDeposit(db, e)).toThrow(/not found/);

    changeDepositBackToExpense(db, e);
    expect(nets(db, g)).toEqual(before);
    expect(listSettlements(db, g)).toEqual([]);
    expect(getExpense(db, e)!.deletedAt).toBeNull();
    expect(cost(db, g, ravi).shareMinor).toBe(80000);

    markExpenseAsDeposit(db, e); // again: revives the same row
    expect(nets(db, g)).toEqual(before);
    expect(listSettlements(db, g)).toHaveLength(1);
  });

  it('several people can deposit with one person in a single entry', () => {
    const { db, me, g, asha, ravi, add } = trip();
    const e = add('Kitty', { [asha]: 20000, [me]: 10000 }, { [ravi]: 30000 });
    const before = nets(db, g);
    markExpenseAsDeposit(db, e);
    expect(nets(db, g)).toEqual(before);
    expect(listSettlements(db, g).map((s) => s.amountMinor).sort()).toEqual([10000, 20000]);
    changeDepositBackToExpense(db, e);
    expect(listSettlements(db, g)).toEqual([]);
  });

  it('is only offered when nobody who paid shares the cost', () => {
    const p = (personId: string, amountMinor: number) => ({ personId, amountMinor });
    const s = (personId: string, amountMinor: number) => ({ personId, amountMinor, inputValue: null });
    expect(depositPairs({ groupId: 'g', payers: [p('a', 10)], splits: [s('a', 5), s('b', 5)] })).toBeNull();
    expect(depositPairs({ groupId: 'g', payers: [p('a', 5), p('b', 5)], splits: [s('c', 5), s('d', 5)] })).toBeNull();
    expect(depositPairs({ groupId: null, payers: [p('a', 10)], splits: [s('b', 10)] })).toBeNull();
    expect(depositPairs({ groupId: 'g', payers: [p('a', 10)], splits: [s('b', 10), s('a', 0)] })).toEqual([{ from: 'a', to: 'b', amountMinor: 10 }]);
  });

  it('settle-ups are not deposits', () => {
    const { db, g, asha, ravi } = trip();
    recordSettlement(db, { groupId: g, fromPersonId: asha, toPersonId: ravi, amountMinor: 1000, currency: 'INR', method: 'cash' });
    expect(cost(db, g, asha)).toMatchObject({ settledPaidMinor: 1000, depositPaidMinor: 0 });
  });

  it('derived ids are valid, stable and distinct', () => {
    const ids = Array.from({ length: 5000 }, (_, i) => derivedUuid(`deposit:${i}:a:b`));
    expect(new Set(ids).size).toBe(5000);
    expect(ids.every((x) => /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x))).toBe(true);
    expect(derivedUuid('deposit:1:a:b')).toBe(ids[1]);
  });
});

describe('importing deposits', () => {
  const OLD = 'group,date,description,amount,paid_by,split\n';
  const NEW = 'type,group,date,description,amount,paid_by,split\n';
  const row = 'Hills,2026-12-25,Travel money,500,Annmarie=500,Ravi=500\n';
  const food = 'Hills,2026-12-25,Lunch,300,Me=300,Me=100;Annmarie=100;Ravi=100\n';

  it('type=deposit records a payment, and importing again adds nothing', () => {
    const { db } = makeDb();
    const text = `${NEW}deposit,${row},${food}`;
    const parsed = parseImport(text, 'INR');
    expect(parsed.errors).toEqual([]);
    const r = applyImport(db, parsed, 'Me');
    expect(r).toMatchObject({ imported: 2, failed: [] });
    const g = r.groupIds.get('Hills')!;
    expect(listSettlements(db, g)).toMatchObject([{ kind: 'deposit', amountMinor: 50000, note: 'Travel money' }]);
    expect(groupSummary(db, g)!.totalSpendMinor).toBe(30000);
    expect(planImport(db, parsed, 'Me').counts).toEqual({ new: 0, duplicates: 2, invalid: 0 });
  });

  it('an entry marked as a deposit in the app is not re-added by the old or the new file', () => {
    const { db, me } = makeDb();
    const old = parseImport(`${OLD}${row}${food}`, 'INR');
    const g = applyImport(db, old, 'Me').groupIds.get('Hills')!;
    markExpenseAsDeposit(db, listExpenses(db, me, { groupId: g }).find((e) => e.description === 'Travel money')!.id);
    updatePerson(db, listGroupMembers(db, g).find((p) => p.displayName === 'Annmarie')!.id, { displayName: 'Ann Marie' }); // spacing differs from the file
    for (const text of [`${OLD}${row}${food}`, `${NEW}deposit,${row},${food}`])
      expect(planImport(db, parseImport(text, 'INR'), 'Me').counts).toEqual({ new: 0, duplicates: 2, invalid: 0 });
  });

  it('rejects malformed deposits', () => {
    const bad = parseImport(
      `${NEW}deposit,Hills,2026-12-25,A,500,X=500,Y=250;Z=250\ndeposit,,2026-12-25,B,500,X=500,Y=500\ndeposit,Hills,2026-12-25,C,500,X=500,X=500\ngift,Hills,2026-12-25,D,500,X=500,Y=500\n`,
      'INR',
    );
    expect(bad.rows).toEqual([]);
    expect(bad.errors.map((e) => e.line)).toEqual([2, 3, 4, 5]);
  });
});
