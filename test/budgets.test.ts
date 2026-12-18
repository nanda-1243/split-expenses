import { describe, expect, it } from 'vitest';
import { budgetProgress, budgetStatus } from '../src/db/queries/budgets';
import { categoryBreakdown, incomeSummary, monthlyTrend, periodSummary, topMerchants } from '../src/db/queries/analytics';
import { deleteBudget, listBudgets, saveBudget } from '../src/db/repo/budgets';
import { recentActivity } from '../src/db/repo/ledger';
import { saveExpense, type ExpenseDraft } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers } from '../src/db/repo/groups';
import { saveIncome } from '../src/db/repo/incomes';
import { recordSettlement } from '../src/db/repo/settlements';
import { createCategory } from '../src/db/repo/categories';
import type { AppDB } from '../src/db/types';
import { makeDb } from './helpers';

function personal(db: AppDB, me: string, amountMinor: number, spentOn: string, categoryId = 'cat_food', currency = 'INR', fxRateToBase?: number) {
  const d: ExpenseDraft = {
    groupId: null,
    description: 'x',
    categoryId,
    currency,
    amountMinor,
    spentOn,
    payers: [{ personId: me, amountMinor }],
    splitType: 'equal',
    splitInputs: [{ personId: me }],
    ...(fxRateToBase !== undefined ? { fxRateToBase } : {}),
  };
  const r = saveExpense(db, d);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value.id;
}

describe('budgets repo', () => {
  it('validates, prevents duplicates per category, edits, deletes, and audits', () => {
    const { db } = makeDb();
    expect(saveBudget(db, { categoryId: null, amountMinor: 0 })).toEqual({ ok: false, error: { code: 'INVALID_AMOUNT' } });
    expect(saveBudget(db, { categoryId: 'inc_salary', amountMinor: 100 })).toEqual({ ok: false, error: { code: 'UNKNOWN_CATEGORY' } });
    expect(saveBudget(db, { categoryId: 'nope', amountMinor: 100 })).toEqual({ ok: false, error: { code: 'UNKNOWN_CATEGORY' } });
    const all = saveBudget(db, { categoryId: null, amountMinor: 3000000, startsOn: '2026-12-01' });
    const food = saveBudget(db, { categoryId: 'cat_food', amountMinor: 500000, startsOn: '2026-12-01' });
    expect(all.ok && food.ok).toBe(true);
    expect(saveBudget(db, { categoryId: null, amountMinor: 1 })).toEqual({ ok: false, error: { code: 'DUPLICATE' } });
    expect(saveBudget(db, { categoryId: 'cat_food', amountMinor: 1 })).toEqual({ ok: false, error: { code: 'DUPLICATE' } });
    const foodId = food.ok ? food.value.id : '';
    // editing itself is not a duplicate
    expect(saveBudget(db, { id: foodId, categoryId: 'cat_food', amountMinor: 450000 }).ok).toBe(true);
    const rows = listBudgets(db);
    expect(rows.map((b) => [b.categoryId, b.amountMinor, b.categoryName, b.currency, b.period])).toEqual([
      [null, 3000000, null, 'INR', 'monthly'],
      ['cat_food', 450000, 'Food & Dining', 'INR', 'monthly'],
    ]);
    expect(rows[1].rev).toBe(2);
    deleteBudget(db, foodId);
    expect(listBudgets(db).length).toBe(1);
    expect(saveBudget(db, { id: foodId, categoryId: 'cat_food', amountMinor: 1 })).toEqual({ ok: false, error: { code: 'NOT_FOUND' } });
    // a deleted budget frees its category again
    expect(saveBudget(db, { categoryId: 'cat_food', amountMinor: 200000 }).ok).toBe(true);
    const acts = recentActivity(db).filter((a) => a.entityType === 'budget').map((a) => a.action);
    expect(acts).toEqual(['create', 'delete', 'update', 'create', 'create']);
  });

  it('custom categories can have budgets', () => {
    const { db } = makeDb();
    const c = createCategory(db, { name: 'Coffee', icon: '☕', color: '#7C2D12' });
    expect(saveBudget(db, { categoryId: c, amountMinor: 100000 }).ok).toBe(true);
    expect(listBudgets(db)[0].categoryName).toBe('Coffee');
  });
});

describe('budget progress', () => {
  it('status thresholds', () => {
    expect(budgetStatus(100, 1000, 100)).toBe('ok');
    expect(budgetStatus(800, 1000, 800)).toBe('warn'); // exactly 80 %
    expect(budgetStatus(500, 1000, 1200)).toBe('warn'); // on track to overspend
    expect(budgetStatus(1000, 1000, 1000)).toBe('warn'); // at the limit, not over
    expect(budgetStatus(1001, 1000, 1001)).toBe('over');
  });

  it('past, current and future months; per-category and overall; my share only', () => {
    const { db, me } = makeDb();
    saveBudget(db, { categoryId: null, amountMinor: 1000000, startsOn: '2026-11-01' }); // ₹10,000 overall
    saveBudget(db, { categoryId: 'cat_food', amountMinor: 300000, startsOn: '2026-11-01' }); // ₹3,000 food
    // November: food 3,500 (over), travel 2,000
    personal(db, me, 350000, '2026-11-05');
    personal(db, me, 200000, '2026-11-20', 'cat_travel');
    // A group expense counts only my share: ₹1,000 dinner split with Asha → ₹500 food.
    const gid = createGroup(db, { name: 'Flat', type: 'home', newMembers: [{ displayName: 'Asha' }] });
    const asha = listGroupMembers(db, gid).find((m) => m.id !== me)!.id;
    saveExpense(db, {
      groupId: gid, description: 'Dinner', categoryId: 'cat_food', currency: 'INR', amountMinor: 100000, spentOn: '2026-12-02',
      payers: [{ personId: asha, amountMinor: 100000 }], splitType: 'equal', splitInputs: [{ personId: me }, { personId: asha }],
    });
    // December so far (today = 10th): food 500 (group share) + 1,000 = 1,500 in 10 days
    personal(db, me, 100000, '2026-12-08');

    const nov = budgetProgress(db, me, '2026-11', '2026-12-10');
    const byCat = (p: typeof nov) => Object.fromEntries(p.map((x) => [x.budget.categoryId ?? 'all', x]));
    expect(byCat(nov).cat_food).toMatchObject({ spentMinor: 350000, projectedMinor: 350000, status: 'over', remainingMinor: -50000 });
    expect(byCat(nov).all).toMatchObject({ spentMinor: 550000, status: 'ok' });
    expect(byCat(nov).all.pct).toBeCloseTo(0.55);

    const dec = byCat(budgetProgress(db, me, '2026-12', '2026-12-10'));
    expect(dec.cat_food.spentMinor).toBe(150000);
    // 1,500 in 10 of 31 days with November history (food 3,500/month) → projected well above 3,000
    expect(dec.cat_food.projectedMinor).toBeGreaterThan(300000);
    expect(dec.cat_food.status).toBe('warn');
    expect(dec.all.spentMinor).toBe(150000);

    const jan = byCat(budgetProgress(db, me, '2027-01', '2026-12-10'));
    expect(jan.all).toMatchObject({ spentMinor: 0, status: 'ok' });

    // A budget starting later isn't judged for earlier months.
    saveBudget(db, { categoryId: 'cat_travel', amountMinor: 100000, startsOn: '2026-12-01' });
    expect(budgetProgress(db, me, '2026-11', '2026-12-10').map((x) => x.budget.categoryId)).not.toContain('cat_travel');
    expect(budgetProgress(db, me, '2026-12', '2026-12-10').map((x) => x.budget.categoryId)).toContain('cat_travel');
  });

  it('no budgets → empty', () => {
    const { db, me } = makeDb();
    expect(budgetProgress(db, me, '2026-12', '2026-12-10')).toEqual([]);
  });
});

describe('mixed-currency analytics convert with each row’s snapshot', () => {
  it('INR + USD + JPY expenses, a USD income and USD settlements, all in base INR', () => {
    const { db, me } = makeDb();
    personal(db, me, 100000, '2026-12-01'); // ₹1,000.00
    personal(db, me, 1000, '2026-12-02', 'cat_food', 'USD', 83.21); // $10.00 → ₹832.10
    personal(db, me, 1500, '2026-12-03', 'cat_travel', 'JPY', 55); // ¥1,500 at 0.55 → ₹825.00
    personal(db, me, 333, '2026-12-04', 'cat_food', 'USD', 83.21); // $3.33 → 27708.93 → 27709 paise

    const gid = createGroup(db, { name: 'NYC', type: 'trip', defaultCurrency: 'USD', newMembers: [{ displayName: 'Ravi' }] });
    const ravi = listGroupMembers(db, gid).find((m) => m.id !== me)!.id;
    // $30 dinner paid by me, split equally: my share $15 → ₹1,248.15; I paid ₹2,496.30
    const r = saveExpense(db, {
      groupId: gid, description: 'Dinner', categoryId: 'cat_food', currency: 'USD', amountMinor: 3000, spentOn: '2026-12-05',
      payers: [{ personId: me, amountMinor: 3000 }], splitType: 'equal', splitInputs: [{ personId: me }, { personId: ravi }], fxRateToBase: 83.21,
    });
    expect(r.ok).toBe(true);
    // Ravi pays me back $15 at 84 → ₹1,260.00 received
    recordSettlement(db, { groupId: gid, fromPersonId: ravi, toPersonId: me, amountMinor: 1500, currency: 'USD', method: 'cash', settledOn: '2026-12-06', fxRateToBase: 84 });
    saveIncome(db, { description: 'Refund', categoryId: 'inc_refund', amountMinor: 2000, currency: 'USD', receivedOn: '2026-12-07', fxRateToBase: 83 }); // ₹1,660

    const range = { from: '2026-12-01', to: '2026-12-31' };
    const s = periodSummary(db, me, range);
    const myShare = 100000 + 83210 + 82500 + 27709 + 124815;
    expect(s.my_share).toBe(myShare);
    expect(s.personal_share).toBe(100000 + 83210 + 82500 + 27709);
    expect(s.shared_share).toBe(124815);
    expect(s.i_paid).toBe(100000 + 83210 + 82500 + 27709 + 249630);
    expect(s.settlements_recv).toBe(126000);
    expect(s.cash_outflow).toBe(s.i_paid - 126000);

    const cats = Object.fromEntries(categoryBreakdown(db, me, range).map((c) => [c.category_id, c.total]));
    expect(cats).toEqual({ cat_food: 100000 + 83210 + 27709 + 124815, cat_travel: 82500 });
    expect(monthlyTrend(db, me, range)[0].my_share).toBe(myShare);
    expect(incomeSummary(db, range).total).toBe(166000);
    expect(topMerchants(db, me, range).reduce((a, m) => a + m.total, 0)).toBe(myShare);

    // Budgets judge converted spending.
    saveBudget(db, { categoryId: 'cat_food', amountMinor: 300000, startsOn: '2026-12-01' });
    expect(budgetProgress(db, me, '2026-12', '2026-12-31')[0].spentMinor).toBe(cats.cat_food);
  });
});
