import { describe, expect, it } from 'vitest';
import { categoryBreakdown, groupMemberSummary, monthlyTrend, periodSummary, topMerchants } from '../src/db/queries/analytics';
import { runMigrations } from '../src/db/migrate';
import { deleteExpense, getExpense, listExpenses, restoreExpense, saveExpense } from '../src/db/repo/expenses';
import { createGroup, getGroup, getOrCreateDirectGroup, listGroupMembers, setSimplifyDebts } from '../src/db/repo/groups';
import { createPerson } from '../src/db/repo/people';
import { dashboard, groupBalanceView, recentActivity } from '../src/db/repo/ledger';
import { recordSettlement } from '../src/db/repo/settlements';
import { makeDb } from './helpers';

function setupTrip() {
  const { db, me } = makeDb();
  const groupId = createGroup(db, {
    name: 'Goa Trip',
    type: 'trip',
    newMembers: [{ displayName: 'Asha', upiVpa: 'asha@okicici' }, { displayName: 'Ravi' }],
  });
  const members = listGroupMembers(db, groupId);
  const id = (name: string) => members.find((m) => m.displayName === name)!.id;
  return { db, me, groupId, asha: id('Asha'), ravi: id('Ravi') };
}

describe('repositories (real SQL on SQLite)', () => {
  it('migrations are idempotent', () => {
    const { db } = makeDb();
    expect(runMigrations(db)).toEqual({ from: 11, to: 11 });
  });

  it('full flow: multi-payer expense, balances, settle, edit settled expense', () => {
    const { db, me, groupId, asha, ravi } = setupTrip();

    // Villa ₹9,000 paid by me ₹6,000 + Asha ₹3,000, split equally among 3.
    const villa = saveExpense(db, {
      groupId, description: 'Villa', categoryId: 'cat_travel', currency: 'INR', amountMinor: 900000, spentOn: '2026-12-01',
      payers: [{ personId: me, amountMinor: 600000 }, { personId: asha, amountMinor: 300000 }],
      splitType: 'equal', splitInputs: [{ personId: me }, { personId: asha }, { personId: ravi }],
    });
    expect(villa.ok).toBe(true);

    // Dinner ₹1,500 paid by Ravi, Asha didn't eat: me & Ravi 2:1 shares.
    const dinner = saveExpense(db, {
      groupId, description: 'Dinner', merchant: 'Fisherman’s Wharf', categoryId: 'cat_food', currency: 'INR', amountMinor: 150000, spentOn: '2026-12-02',
      payers: [{ personId: ravi, amountMinor: 150000 }],
      splitType: 'shares', splitInputs: [{ personId: me, value: 2 }, { personId: ravi, value: 1 }],
    });
    expect(dinner.ok).toBe(true);

    // me: paid 6000, owe 3000+1000 => +2000; Asha: 3000-3000 = 0; Ravi: 1500-3000-500 = -2000
    let view = groupBalanceView(db, getGroup(db, groupId)!);
    expect(view.debts).toEqual([{ currency: 'INR', from: ravi, to: me, amountMinor: 200000 }]);
    expect(view.totalSpendByCurrency.get('INR')).toBe(1050000);

    let dash = dashboard(db, me);
    expect(dash.totals.get('INR')).toEqual({ owedToMe: 200000, iOwe: 0 });

    // Ravi settles via UPI.
    recordSettlement(db, { groupId, fromPersonId: ravi, toPersonId: me, amountMinor: 200000, currency: 'INR', method: 'upi', settledOn: '2026-12-03' });
    view = groupBalanceView(db, getGroup(db, groupId)!);
    expect(view.debts).toEqual([]);

    // Edit the (already settled) villa expense: it was really ₹9,300. Balances re-open correctly.
    const before = getExpense(db, villa.ok ? villa.value.id : '')!;
    const edited = saveExpense(db, {
      id: before.id, groupId, description: 'Villa', categoryId: 'cat_travel', currency: 'INR', amountMinor: 930000, spentOn: '2026-12-01',
      payers: [{ personId: me, amountMinor: 630000 }, { personId: asha, amountMinor: 300000 }],
      splitType: 'equal', splitInputs: [{ personId: me }, { personId: asha }, { personId: ravi }],
    });
    expect(edited.ok).toBe(true);
    expect(getExpense(db, before.id)!.rev).toBe(2);
    view = groupBalanceView(db, getGroup(db, groupId)!);
    // +300 paid by me, +100 owed each => Asha owes me 100, Ravi owes me 100
    expect(view.debts).toEqual(
      expect.arrayContaining([
        { currency: 'INR', from: asha, to: me, amountMinor: 10000 },
        { currency: 'INR', from: ravi, to: me, amountMinor: 10000 },
      ]),
    );

    // Audit log keeps the old version.
    const edit = recentActivity(db, { groupId }).find((a) => a.action === 'update')!;
    expect(JSON.parse(edit.beforeJson!).amountMinor).toBe(900000);
    expect(JSON.parse(edit.afterJson!).amountMinor).toBe(930000);

    // Soft delete then restore.
    deleteExpense(db, before.id);
    expect(listExpenses(db, me, { groupId }).map((e) => e.description)).toEqual(['Dinner']);
    restoreExpense(db, before.id);
    expect(listExpenses(db, me, { groupId })).toHaveLength(2);

    // Simplify toggle off => pairwise view still balances.
    setSimplifyDebts(db, groupId, false);
    dash = dashboard(db, me);
    expect(dash.totals.get('INR')).toEqual({ owedToMe: 20000, iOwe: 0 });
  });

  it('rejects invalid drafts and personal expenses with others', () => {
    const { db, me, groupId, asha } = setupTrip();
    const bad = saveExpense(db, {
      groupId, description: 'x', categoryId: 'cat_food', currency: 'INR', amountMinor: 1000, spentOn: '2026-12-01',
      payers: [{ personId: me, amountMinor: 900 }], splitType: 'equal', splitInputs: [{ personId: me }],
    });
    expect(bad).toEqual({ ok: false, error: { code: 'PAYER_SUM_MISMATCH', diffMinor: 100 } });
    const personal = saveExpense(db, {
      groupId: null, description: 'x', categoryId: 'cat_food', currency: 'INR', amountMinor: 1000, spentOn: '2026-12-01',
      payers: [{ personId: me, amountMinor: 1000 }], splitType: 'equal', splitInputs: [{ personId: me }, { personId: asha }],
    });
    expect(personal).toEqual({ ok: false, error: { code: 'PERSONAL_WITH_OTHERS' } });
  });

  it('direct (1:1) groups are reused', () => {
    const { db } = makeDb();
    const p = createPerson(db, { displayName: 'Neha' });
    expect(getOrCreateDirectGroup(db, p)).toBe(getOrCreateDirectGroup(db, p));
  });

  it('analytics: share vs paid, categories, trend, merchants, personal', () => {
    const { db, me, groupId, asha, ravi } = setupTrip();
    const add = (d: Partial<Parameters<typeof saveExpense>[1]> & { amountMinor: number }) =>
      saveExpense(db, {
        groupId, description: 'x', categoryId: 'cat_food', currency: 'INR', spentOn: '2026-11-15',
        payers: [{ personId: me, amountMinor: d.amountMinor }], splitType: 'equal',
        splitInputs: [{ personId: me }, { personId: asha }, { personId: ravi }], ...d,
      });
    add({ description: 'Swiggy', merchant: 'Swiggy', amountMinor: 30000 }); // my share 100
    add({ description: 'swiggy ', amountMinor: 60000, spentOn: '2026-12-05' }); // my share 200, same merchant
    add({ description: 'Cab', categoryId: 'cat_transport', amountMinor: 90000, spentOn: '2026-12-06',
      payers: [{ personId: asha, amountMinor: 90000 }] }); // my share 300, paid 0
    // Personal: coffee 150
    add({ groupId: null, description: 'Coffee', categoryId: 'cat_drinks', amountMinor: 15000, spentOn: '2026-12-07',
      splitInputs: [{ personId: me }] });
    // Deleted expenses never count
    const del = add({ description: 'Mistake', amountMinor: 999900, spentOn: '2026-12-08' });
    if (del.ok) deleteExpense(db, del.value.id);
    recordSettlement(db, { groupId, fromPersonId: me, toPersonId: asha, amountMinor: 30000, currency: 'INR', method: 'upi', settledOn: '2026-12-09' });
    recordSettlement(db, { groupId, fromPersonId: ravi, toPersonId: me, amountMinor: 20000, currency: 'INR', method: 'cash', settledOn: '2026-12-09' });

    const dec = { from: '2026-12-01', to: '2026-12-31' };
    expect(periodSummary(db, me, dec)).toEqual({
      my_share: 20000 + 30000 + 15000,
      personal_share: 15000,
      shared_share: 50000,
      i_paid: 60000 + 15000,
      settlements_sent: 30000,
      settlements_recv: 20000,
      cash_outflow: 75000 + 30000 - 20000,
      expense_count: 3,
    });

    expect(categoryBreakdown(db, me, dec).map((c) => [c.category_id, c.total])).toEqual([
      ['cat_transport', 30000],
      ['cat_food', 20000],
      ['cat_drinks', 15000],
    ]);

    const trend = monthlyTrend(db, me, { from: '2026-10-01', to: '2026-12-31' });
    expect(trend.map((m) => [m.ym, m.my_share])).toEqual([['2026-10', 0], ['2026-11', 10000], ['2026-12', 65000]]);

    const merchants = topMerchants(db, me, { from: '2026-01-01', to: '2026-12-31' });
    const swiggy = merchants.find((m) => m.merchant.toLowerCase().startsWith('swiggy'))!;
    expect(swiggy).toMatchObject({ total: 30000, count: 2 });

    const members = groupMemberSummary(db, groupId);
    expect(members.reduce((a, m) => a + m.paid, 0)).toBe(members.reduce((a, m) => a + m.share, 0));
  });
});
