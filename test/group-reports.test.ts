import { describe, expect, it } from 'vitest';
import { dayExpenses, groupCsv, groupSummary } from '../src/db/queries/groupReports';
import { deleteExpense, getExpense, saveExpense } from '../src/db/repo/expenses';
import { addMembers, createGroup, listGroupMembers, removeMember } from '../src/db/repo/groups';
import { loadLedger } from '../src/db/repo/ledger';
import { deleteSettlement, recordSettlement } from '../src/db/repo/settlements';
import { netBalances } from '../src/domain/balances';
import { dayWiseTotals } from '../src/domain/trip';
import { makeDbWithUsdRate, mulberry32 } from './helpers';

function setup() {
  const { db, me } = makeDbWithUsdRate();
  const groupId = createGroup(db, { name: 'Goa Trip', type: 'trip', newMembers: [{ displayName: 'Asha' }, { displayName: 'Ravi' }] });
  const m = listGroupMembers(db, groupId);
  const id = (n: string) => m.find((p) => p.displayName === n)!.id;
  return { db, me, groupId, asha: id('Asha'), ravi: id('Ravi') };
}

function assertMatchesLedger(db: ReturnType<typeof makeDbWithUsdRate>['db'], groupId: string, currency = 'INR') {
  const s = groupSummary(db, groupId, currency)!;
  const ledger = loadLedger(db, groupId);
  const net = netBalances(ledger.expenses, ledger.settlements).get(currency) ?? new Map<string, number>();
  expect(s.members.reduce((acc, m) => acc + m.finalBalanceMinor, 0)).toBe(0);
  for (const m of s.members) {
    expect(m.finalBalanceMinor).toBe(m.paidMinor - m.shareMinor + m.settledPaidMinor - m.settledReceivedMinor);
    expect(m.finalBalanceMinor).toBe(net.get(m.personId) ?? 0);
  }
  for (const [pid, v] of net) if (v !== 0) expect(s.members.some((m) => m.personId === pid)).toBe(true);
  return s;
}

describe('groupSummary', () => {
  it('breaks each balance into A − B + C − D (multi-payer, settlement, deleted rows)', () => {
    const { db, me, groupId, asha, ravi } = setup();
    saveExpense(db, {
      groupId, description: 'Villa', categoryId: 'cat_travel', currency: 'INR', amountMinor: 900000, spentOn: '2026-12-20',
      payers: [{ personId: me, amountMinor: 600000 }, { personId: asha, amountMinor: 300000 }],
      splitType: 'equal', splitInputs: [{ personId: me }, { personId: asha }, { personId: ravi }],
    });
    saveExpense(db, {
      groupId, description: 'Dinner', categoryId: 'cat_food', currency: 'INR', amountMinor: 150000, spentOn: '2026-12-21',
      payers: [{ personId: ravi, amountMinor: 150000 }],
      splitType: 'shares', splitInputs: [{ personId: me, value: 2 }, { personId: ravi, value: 1 }],
    });
    const gone = saveExpense(db, {
      groupId, description: 'Deleted cab', categoryId: 'cat_transport', currency: 'INR', amountMinor: 99900, spentOn: '2026-12-21',
      payers: [{ personId: asha, amountMinor: 99900 }],
      splitType: 'equal', splitInputs: [{ personId: me }, { personId: asha }],
    });
    if (!gone.ok) throw new Error('save failed');
    deleteExpense(db, gone.value.id);
    recordSettlement(db, { groupId, fromPersonId: ravi, toPersonId: me, amountMinor: 150000, currency: 'INR', method: 'cash', settledOn: '2026-12-22' });
    const deletedSettlement = recordSettlement(db, { groupId, fromPersonId: asha, toPersonId: me, amountMinor: 1, currency: 'INR', method: 'cash' });
    deleteSettlement(db, deletedSettlement);

    const s = assertMatchesLedger(db, groupId);
    expect(s.totalSpendMinor).toBe(1050000);
    expect(s.expenseCount).toBe(2);
    expect(s.currencies).toEqual(['INR']);
    const mine = s.members.find((m) => m.personId === me)!;
    expect(mine).toMatchObject({ paidMinor: 600000, shareMinor: 400000, settledPaidMinor: 0, settledReceivedMinor: 150000, finalBalanceMinor: 50000 });
    const r = s.members.find((m) => m.personId === ravi)!;
    expect(r).toMatchObject({ paidMinor: 150000, shareMinor: 350000, settledPaidMinor: 150000, finalBalanceMinor: -50000 });
    expect(s.byCategory.map((c) => [c.categoryId, c.amountMinor])).toEqual([['cat_travel', 900000], ['cat_food', 150000]]);
    expect(s.byCategory[0]).toMatchObject({ name: 'Travel & Stay', emoji: '✈️' });
    expect(s.dayRows).toEqual([{ spentOn: '2026-12-20', amountMinor: 900000 }, { spentOn: '2026-12-21', amountMinor: 150000 }]);
    expect(dayWiseTotals(s.dayRows, { kind: 'trip', from: '2026-12-19', to: '2026-12-21' }).map((d) => d.amountMinor)).toEqual([0, 900000, 150000]);
  });

  it('keeps currencies separate and lists removed members who appear in history', () => {
    const { db, me, groupId, asha, ravi } = setup();
    saveExpense(db, {
      groupId, description: 'Tour', categoryId: 'cat_travel', currency: 'USD', amountMinor: 10000, spentOn: '2026-12-20',
      payers: [{ personId: me, amountMinor: 10000 }], splitType: 'equal', splitInputs: [{ personId: me }, { personId: asha }],
    });
    saveExpense(db, {
      groupId, description: 'Snacks', categoryId: 'cat_food', currency: 'INR', amountMinor: 30000, spentOn: '2026-12-20',
      payers: [{ personId: ravi, amountMinor: 30000 }], splitType: 'equal', splitInputs: [{ personId: ravi }],
    });
    // Ravi's INR balance is 0 (paid only for himself), so he can be removed but still shows up in history.
    expect(removeMember(db, groupId, ravi).ok).toBe(true);
    const inr = assertMatchesLedger(db, groupId, 'INR');
    expect(inr.currencies).toEqual(['INR', 'USD']);
    expect(inr.totalSpendMinor).toBe(30000);
    expect(inr.members.find((m) => m.personId === ravi)).toMatchObject({ isMember: false, paidMinor: 30000, shareMinor: 30000 });
    const usd = assertMatchesLedger(db, groupId, 'USD');
    expect(usd.members.find((m) => m.personId === asha)!.finalBalanceMinor).toBe(-5000);
  });

  it('property: matches netBalances on 150 random ledgers', () => {
    const rnd = mulberry32(20261217);
    for (let iter = 0; iter < 150; iter++) {
      const { db } = makeDbWithUsdRate();
      const n = 2 + Math.floor(rnd() * 5);
      const groupId = createGroup(db, { name: `G${iter}`, type: 'other', newMembers: Array.from({ length: n - 1 }, (_, i) => ({ displayName: `P${i}` })) });
      if (rnd() < 0.3) addMembers(db, groupId, [{ displayName: 'Late' }]);
      const ids = listGroupMembers(db, groupId).map((p) => p.id);
      const pick = () => ids[Math.floor(rnd() * ids.length)];
      const expenseIds: string[] = [];
      const settlementIds: string[] = [];
      const ops = 1 + Math.floor(rnd() * 12);
      for (let k = 0; k < ops; k++) {
        const roll = rnd();
        if (roll < 0.6) {
          const amount = 1 + Math.floor(rnd() * 500000);
          const payerCount = 1 + Math.floor(rnd() * Math.min(3, ids.length));
          const payerIds = [...new Set(Array.from({ length: payerCount }, pick))];
          const cut = payerIds.length === 1 ? [amount] : [Math.floor(amount / 2), amount - Math.floor(amount / 2)];
          const payers = payerIds.slice(0, cut.length).map((personId, i) => ({ personId, amountMinor: cut[i] }));
          const sharers = [...new Set([pick(), pick(), pick()])];
          const res = saveExpense(db, {
            groupId, description: `e${k}`, categoryId: rnd() < 0.5 ? 'cat_food' : 'cat_travel', currency: rnd() < 0.85 ? 'INR' : 'USD',
            amountMinor: amount, spentOn: `2026-12-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`,
            payers, splitType: 'equal', splitInputs: sharers.map((personId) => ({ personId })),
          });
          if (res.ok) expenseIds.push(res.value.id);
        } else if (roll < 0.85) {
          const a = pick();
          const b = pick();
          if (a !== b) settlementIds.push(recordSettlement(db, { groupId, fromPersonId: a, toPersonId: b, amountMinor: 1 + Math.floor(rnd() * 100000), currency: 'INR', method: 'cash' }));
        } else if (expenseIds.length && rnd() < 0.5) {
          deleteExpense(db, expenseIds.splice(Math.floor(rnd() * expenseIds.length), 1)[0]);
        } else if (settlementIds.length) {
          deleteSettlement(db, settlementIds.splice(Math.floor(rnd() * settlementIds.length), 1)[0]);
        }
      }
      assertMatchesLedger(db, groupId, 'INR');
      assertMatchesLedger(db, groupId, 'USD');
    }
  }, 30_000);

  it('returns null for an unknown group', () => {
    const { db } = makeDbWithUsdRate();
    expect(groupSummary(db, 'nope')).toBeNull();
  });
});

describe('dayExpenses', () => {
  it('has what a day’s total adds up: that day, one currency, discounts off, nothing deleted, no payments', () => {
    const { db, me, groupId, asha, ravi } = setup();
    const flat = createGroup(db, { name: 'Flat', type: 'home', newMembers: [], existingMemberIds: [asha] });
    const add = (description: string, amountMinor: number, more: Partial<Parameters<typeof saveExpense>[1]> = {}) => {
      const r = saveExpense(db, {
        groupId, description, categoryId: 'cat_food', currency: 'INR', amountMinor, spentOn: '2026-12-21',
        payers: [{ personId: asha, amountMinor }], splitType: 'equal', splitInputs: [{ personId: me }, { personId: asha }], ...more,
      });
      if (!r.ok) throw new Error(JSON.stringify(r.error));
      return r.value.id;
    };
    add('Breakfast', 60000);
    add('Dinner', 150000);
    add('Dinner coupon', 20000, { discount: true });
    add('Boat ride', 4000, { currency: 'USD' });
    add('Villa', 900000, { spentOn: '2026-12-20' });
    add('Groceries', 70000, { groupId: flat });
    deleteExpense(db, add('Deleted cab', 99900));
    recordSettlement(db, { groupId, fromPersonId: ravi, toPersonId: asha, amountMinor: 50000, currency: 'INR', method: 'cash', settledOn: '2026-12-21' });
    recordSettlement(db, { groupId, fromPersonId: ravi, toPersonId: asha, amountMinor: 80000, currency: 'INR', method: 'cash', settledOn: '2026-12-21', kind: 'deposit' });

    const day = (currency: string, date: string) => Object.fromEntries(dayExpenses(db, me, groupId, currency, date).map((e) => [e.description, e.amountMinor]));
    expect(day('INR', '2026-12-21')).toEqual({ Breakfast: 60000, Dinner: 150000, 'Dinner coupon': -20000 });
    expect(groupSummary(db, groupId, 'INR')!.dayRows).toEqual([{ spentOn: '2026-12-20', amountMinor: 900000 }, { spentOn: '2026-12-21', amountMinor: 190000 }]);
    expect(day('USD', '2026-12-21')).toEqual({ 'Boat ride': 4000 });
    expect(day('USD', '2026-12-20')).toEqual({});
    expect(day('INR', '2026-12-22')).toEqual({});
  });

  it('property: adds up to every day’s total in every currency, on 60 random groups', () => {
    const rnd = mulberry32(20261231);
    for (let iter = 0; iter < 60; iter++) {
      const { db, me, groupId, asha, ravi } = setup();
      const other = createGroup(db, { name: 'Other', type: 'other', newMembers: [], existingMemberIds: [asha, ravi] });
      const kept: string[] = [];
      for (let k = 0; k < 25; k++) {
        const amountMinor = 1 + Math.floor(rnd() * 500000);
        const r = saveExpense(db, {
          groupId: rnd() < 0.85 ? groupId : other, description: `e${k}`, categoryId: 'cat_food', currency: rnd() < 0.7 ? 'INR' : 'USD', amountMinor,
          discount: rnd() < 0.2, spentOn: `2026-12-0${1 + Math.floor(rnd() * 5)}`, spentTime: rnd() < 0.5 ? '09:30' : null,
          payers: [{ personId: rnd() < 0.5 ? me : asha, amountMinor }], splitType: 'equal', splitInputs: [{ personId: asha }, { personId: ravi }],
        });
        if (!r.ok) throw new Error(JSON.stringify(r.error));
        if (rnd() < 0.2) deleteExpense(db, r.value.id);
        else kept.push(r.value.id);
      }
      const seen: string[] = [];
      for (const currency of ['INR', 'USD']) {
        const s = groupSummary(db, groupId, currency)!;
        for (const d of s.dayRows) {
          const list = dayExpenses(db, me, groupId, currency, d.spentOn);
          expect(list.length).toBeGreaterThan(0);
          expect(list.reduce((a, e) => a + e.amountMinor, 0)).toBe(d.amountMinor);
          seen.push(...list.map((e) => e.id));
        }
      }
      // Each expense of the group is under exactly one day.
      const mine = kept.filter((id) => getExpense(db, id)!.groupId === groupId);
      expect(seen.sort()).toEqual(mine.sort());
    }
  }, 30_000);
});

describe('groupCsv', () => {
  it('exports expenses with per-person shares, settlements as rows, and neutralizes formulas', () => {
    const { db, me, groupId, asha, ravi } = setup();
    saveExpense(db, {
      groupId, description: '=HYPERLINK("http://evil")', categoryId: 'cat_food', currency: 'INR', amountMinor: 90000, spentOn: '2026-12-20',
      payers: [{ personId: me, amountMinor: 60000 }, { personId: asha, amountMinor: 30000 }],
      splitType: 'equal', splitInputs: [{ personId: me }, { personId: asha }, { personId: ravi }],
    });
    recordSettlement(db, { groupId, fromPersonId: ravi, toPersonId: me, amountMinor: 30000, currency: 'INR', method: 'upi', settledOn: '2026-12-21', externalRef: 'ABC123' });
    const lines = groupCsv(db, groupId).trimEnd().split('\r\n');
    expect(lines[0]).toBe('Date,Time,Type,Description,Category,Amount,Currency,Paid by,Share: Asha,Share: Me,Share: Ravi,Notes');
    expect(lines[1]).toBe(`2026-12-20,,expense,"'=HYPERLINK(""http://evil"")",Food & Dining,900.00,INR,Asha 300.00; Me 600.00,300.00,300.00,300.00,`);
    expect(lines[2]).toBe('2026-12-21,,settlement,Ravi paid Me,Settle up,300.00,INR,Ravi,,,,UPI · ref ABC123');
    expect(lines).toHaveLength(3);
  });
});
