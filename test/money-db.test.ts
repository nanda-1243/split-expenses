import { describe, expect, it } from 'vitest';
import { avgDailyLastNDays, incomeSummary, monthDaily, moneyFlow, sixMonthAverage } from '../src/db/queries/analytics';
import { searchExpenses } from '../src/db/queries/search';
import { exportBackup, expensesCsv, incomesCsv, dataCounts, BACKUP_FORMAT } from '../src/db/repo/backup';
import { categoryUsage, createCategory, hideCategory, listCategories, updateCategory } from '../src/db/repo/categories';
import { deleteExpense, saveExpense } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers } from '../src/db/repo/groups';
import { deleteIncome, getIncome, listIncomes, saveIncome } from '../src/db/repo/incomes';
import { recordSettlement } from '../src/db/repo/settlements';
import * as schema from '../src/db/schema';
import { EMPTY_SEARCH, parseSearchQuery } from '../src/domain/search';
import { makeDb } from './helpers';

function setup() {
  const { db, me } = makeDb();
  const groupId = createGroup(db, { name: 'Goa Trip', type: 'trip', newMembers: [{ displayName: 'Asha' }, { displayName: 'Ravi' }] });
  const members = listGroupMembers(db, groupId);
  const id = (n: string) => members.find((m) => m.displayName === n)!.id;
  const asha = id('Asha');
  const ravi = id('Ravi');
  const ok = <T,>(r: { ok: boolean; value?: T }) => {
    expect(r.ok).toBe(true);
    return r.value as T;
  };
  // Villa ₹9,000 paid by me, equal among 3 (my share 3,000)
  const villa = ok<{ id: string }>(
    saveExpense(db, {
      groupId, description: 'Villa stay', merchant: 'Casa 100%_Goa', categoryId: 'cat_travel', currency: 'INR', amountMinor: 900000, spentOn: '2026-12-01',
      payers: [{ personId: me, amountMinor: 900000 }], splitType: 'equal', splitInputs: [{ personId: me }, { personId: asha }, { personId: ravi }],
    }),
  ).id;
  // Dinner ₹1,500 paid by Ravi, me 2 shares / Ravi 1 (my share 1,000)
  const dinner = ok<{ id: string }>(
    saveExpense(db, {
      groupId, description: 'Swiggy dinner', notes: 'late night', categoryId: 'cat_food', currency: 'INR', amountMinor: 150000, spentOn: '2026-12-02',
      payers: [{ personId: ravi, amountMinor: 150000 }], splitType: 'shares', splitInputs: [{ personId: me, value: 2 }, { personId: ravi, value: 1 }],
    }),
  ).id;
  // Personal coffee ₹250 in November
  const coffee = ok<{ id: string }>(
    saveExpense(db, {
      groupId: null, description: 'Coffee', categoryId: 'cat_food', currency: 'INR', amountMinor: 25000, spentOn: '2026-11-20',
      payers: [{ personId: me, amountMinor: 25000 }], splitType: 'equal', splitInputs: [{ personId: me }],
    }),
  ).id;
  return { db, me, groupId, asha, ravi, villa, dinner, coffee };
}

const filters = (patch: Partial<typeof EMPTY_SEARCH>) => ({ ...EMPTY_SEARCH, ...patch });

describe('incomes repo', () => {
  it('create, edit, list by range, delete (soft) with audit', () => {
    const { db } = makeDb();
    const id = saveIncome(db, { description: 'Salary', source: 'Acme', categoryId: 'inc_salary', amountMinor: 8_000_000, currency: 'INR', receivedOn: '2026-12-01' });
    expect(getIncome(db, id)?.amountMinor).toBe(8_000_000);
    saveIncome(db, { id, description: 'Salary Dec', categoryId: 'inc_salary', amountMinor: 8_100_000, currency: 'INR', receivedOn: '2026-12-01' });
    expect(getIncome(db, id)).toMatchObject({ description: 'Salary Dec', amountMinor: 8_100_000, rev: 2 });
    saveIncome(db, { description: 'Refund', categoryId: 'inc_refund', amountMinor: 50_000, currency: 'INR', receivedOn: '2026-11-05' });
    expect(listIncomes(db, { from: '2026-12-01', to: '2026-12-31' }).map((r) => r.income.description)).toEqual(['Salary Dec']);
    expect(listIncomes(db)).toHaveLength(2);
    deleteIncome(db, id);
    expect(listIncomes(db)).toHaveLength(1);
    expect(getIncome(db, id)?.deletedAt).not.toBeNull();
    const log = db.select().from(schema.activityLog).all().filter((a) => a.entityId === id).map((a) => a.action);
    expect(log).toEqual(['create', 'update', 'delete']);
  });

  it('rejects invalid input', () => {
    const { db } = makeDb();
    expect(() => saveIncome(db, { description: 'x', categoryId: 'inc_other', amountMinor: 0, currency: 'INR', receivedOn: '2026-12-01' })).toThrow();
    expect(() => saveIncome(db, { description: '  ', categoryId: 'inc_other', amountMinor: 100, currency: 'INR', receivedOn: '2026-12-01' })).toThrow();
  });
});

describe('money analytics', () => {
  it('incomeSummary + moneyFlow', () => {
    const { db, me, groupId, ravi } = setup();
    saveIncome(db, { description: 'Salary', categoryId: 'inc_salary', amountMinor: 5_000_000, currency: 'INR', receivedOn: '2026-12-01' });
    saveIncome(db, { description: 'Cashback', categoryId: 'inc_refund', amountMinor: 10_000, currency: 'INR', receivedOn: '2026-12-05' });
    saveIncome(db, { description: 'Old', categoryId: 'inc_other', amountMinor: 999, currency: 'INR', receivedOn: '2026-11-30' });
    recordSettlement(db, { groupId, fromPersonId: ravi, toPersonId: me, amountMinor: 200000, currency: 'INR', method: 'upi', settledOn: '2026-12-03' });

    const dec = { from: '2026-12-01', to: '2026-12-31' };
    const inc = incomeSummary(db, dec);
    expect(inc.total).toBe(5_010_000);
    expect(inc.count).toBe(2);
    expect(inc.byCategory.map((c) => c.category_id)).toEqual(['inc_salary', 'inc_refund']);

    const flow = moneyFlow(db, me, dec);
    expect(flow).toEqual({
      incomeMinor: 5_010_000,
      spendMinor: 400000, // 3000 villa + 1000 dinner
      netMinor: 5_010_000 - 400000,
      settlementsInMinor: 200000,
      settlementsOutMinor: 0,
    });
  });

  it('monthDaily is zero-filled for every day', () => {
    const { db, me } = setup();
    const days = monthDaily(db, me, '2026-12');
    expect(days).toHaveLength(31);
    expect(days[0]).toEqual({ day: '2026-12-01', total: 300000 });
    expect(days[1]).toEqual({ day: '2026-12-02', total: 100000 });
    expect(days[2].total).toBe(0);
    expect(monthDaily(db, me, '2028-02')).toHaveLength(29);
  });

  it('avgDailyLastNDays and sixMonthAverage', () => {
    const { db, me } = setup();
    expect(avgDailyLastNDays(db, me, '2026-12-10', 10)).toBe(40000); // 4000 over 10 days
    // History before Dec: only Nov (coffee ₹250); leading empty months are skipped.
    expect(sixMonthAverage(db, me, '2026-12')).toEqual({ avgMinor: 25000, monthsCounted: 1 });
    // Jan 2027 sees Nov + Dec
    expect(sixMonthAverage(db, me, '2027-01')).toEqual({ avgMinor: Math.round((25000 + 400000) / 2), monthsCounted: 2 });
    expect(sixMonthAverage(db, me, '2026-01')).toEqual({ avgMinor: null, monthsCounted: 0 });
  });
});

describe('searchExpenses', () => {
  it('free text across description, merchant, notes and group name; LIKE wildcards escaped', () => {
    const { db } = setup();
    expect(searchExpenses(db, filters({ text: 'villa' })).map((r) => r.description)).toEqual(['Villa stay']);
    expect(searchExpenses(db, filters({ text: 'late' })).map((r) => r.description)).toEqual(['Swiggy dinner']);
    expect(searchExpenses(db, filters({ text: 'goa' })).map((r) => r.description)).toEqual(['Swiggy dinner', 'Villa stay']);
    expect(searchExpenses(db, filters({ text: '100%_' })).map((r) => r.description)).toEqual(['Villa stay']);
    expect(searchExpenses(db, filters({ text: '%' }))).toHaveLength(1); // only the merchant containing a literal %
    expect(searchExpenses(db, filters({ text: 'goa villa' })).map((r) => r.description)).toEqual(['Villa stay']);
  });

  it('payer, category, date and amount filters; my share/net computed', () => {
    const { db, me, ravi } = setup();
    const byRavi = searchExpenses(db, filters({ payerIds: [ravi] }));
    expect(byRavi.map((r) => r.description)).toEqual(['Swiggy dinner']);
    expect(byRavi[0]).toMatchObject({ myShareMinor: 100000, myNetMinor: -100000, payerIds: [ravi], categoryName: 'Food & Dining' });
    expect(searchExpenses(db, filters({ payerIds: [me] })).map((r) => r.description)).toEqual(['Villa stay', 'Coffee']);
    expect(searchExpenses(db, filters({ categoryIds: ['cat_food'] })).map((r) => r.description)).toEqual(['Swiggy dinner', 'Coffee']);
    expect(searchExpenses(db, filters({ from: '2026-12-01', to: '2026-12-31' }))).toHaveLength(2);
    expect(searchExpenses(db, filters({ minMinor: 100001 })).map((r) => r.description)).toEqual(['Swiggy dinner', 'Villa stay']);
    expect(searchExpenses(db, filters({ maxMinor: 150000 })).map((r) => r.description)).toEqual(['Swiggy dinner', 'Coffee']);
  });

  it('group scope, personal scope, soft-deleted excluded, limit', () => {
    const { db, groupId, coffee, dinner } = setup();
    expect(searchExpenses(db, EMPTY_SEARCH, { groupId })).toHaveLength(2);
    expect(searchExpenses(db, EMPTY_SEARCH, { groupId: null }).map((r) => r.id)).toEqual([coffee]);
    deleteExpense(db, dinner);
    expect(searchExpenses(db, EMPTY_SEARCH).map((r) => r.id)).not.toContain(dinner);
    expect(searchExpenses(db, EMPTY_SEARCH, { limit: 1 })).toHaveLength(1);
  });

  it('end to end with the parser', () => {
    const { db, me, asha, ravi } = setup();
    const parsed = parseSearchQuery('food paid by ravi this month', {
      today: '2026-12-17',
      selfId: me,
      people: [{ id: me, name: 'Me' }, { id: asha, name: 'Asha' }, { id: ravi, name: 'Ravi' }],
      categories: listCategories(db).map((c) => ({ id: c.id, name: c.name })),
    });
    expect(searchExpenses(db, parsed).map((r) => r.description)).toEqual(['Swiggy dinner']);
  });
});

describe('categories', () => {
  it('custom categories: create, rename, hide; built-ins cannot be hidden', () => {
    const { db } = makeDb();
    const id = createCategory(db, { name: 'Pets', icon: '🐶', color: '#2563EB' });
    expect(listCategories(db).some((c) => c.id === id)).toBe(true);
    updateCategory(db, id, { name: 'Pet care', icon: '🐕' });
    expect(listCategories(db).find((c) => c.id === id)).toMatchObject({ name: 'Pet care', icon: '🐕' });
    hideCategory(db, id);
    expect(listCategories(db).some((c) => c.id === id)).toBe(false);
    expect(() => hideCategory(db, 'cat_food')).toThrow(/Built-in/);
    updateCategory(db, 'cat_food', { name: 'Eating out' });
    expect(listCategories(db).find((c) => c.id === 'cat_food')?.name).toBe('Eating out');
    expect(() => updateCategory(db, 'cat_food', { name: ' ' })).toThrow();
    const incomeCat = createCategory(db, { name: 'Rental income', icon: '🏘️', color: '#16A34A', kind: 'income' });
    expect(listCategories(db, 'income').some((c) => c.id === incomeCat)).toBe(true);
    expect(listCategories(db, 'expense').some((c) => c.id === incomeCat)).toBe(false);
  });

  it('usage counts expenses and incomes', () => {
    const { db } = setup();
    saveIncome(db, { description: 'Salary', categoryId: 'inc_salary', amountMinor: 100, currency: 'INR', receivedOn: '2026-12-01' });
    const u = categoryUsage(db);
    expect(u.get('cat_food')).toBe(2);
    expect(u.get('cat_travel')).toBe(1);
    expect(u.get('inc_salary')).toBe(1);
  });
});

describe('backup & CSV export', () => {
  it('JSON backup includes incomes, rules, recurring and drafts without raw text', () => {
    const { db } = setup();
    saveIncome(db, { description: 'Salary', categoryId: 'inc_salary', amountMinor: 100, currency: 'INR', receivedOn: '2026-12-01' });
    db.insert(schema.drafts)
      .values({ id: 'd1', source: 'sms', direction: 'debit', rawText: 'Rs 500 debited A/c XX1234 OTP secret', amountMinor: 50000, occurredOn: '2026-12-01', dedupeKey: 'k1', createdAt: '2026-12-01T00:00:00Z' })
      .run();
    const b = exportBackup(db);
    expect(b.format).toBe(BACKUP_FORMAT);
    expect(b.incomes).toHaveLength(1);
    expect(b.rules).toEqual([]);
    expect(b.recurringRules).toEqual([]);
    expect(b.drafts).toHaveLength(1);
    expect(b.drafts[0]).not.toHaveProperty('rawText');
    expect(JSON.stringify(b)).not.toContain('OTP secret');
  });

  it('expenses CSV: one row per live expense, decimals, payer names, my share', () => {
    const { db, dinner } = setup();
    deleteExpense(db, dinner);
    const csv = expensesCsv(db);
    const lines = csv.trimEnd().split('\r\n');
    expect(lines[0]).toBe('Date,Time,Group,Description,Merchant,Category,Total,Currency,My share,Paid by,Notes');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe('2026-11-20,,Personal,Coffee,,Food & Dining,250.00,INR,250.00,Me,');
    expect(lines[2]).toBe('2026-12-01,,Goa Trip,Villa stay,Casa 100%_Goa,Travel & Stay,9000.00,INR,3000.00,Me,');
  });

  it('incomes CSV guards against formula injection', () => {
    const { db } = makeDb();
    saveIncome(db, { description: '=HYPERLINK("x")', categoryId: 'inc_other', amountMinor: 12345, currency: 'INR', receivedOn: '2026-12-01' });
    const lines = incomesCsv(db).trimEnd().split('\r\n');
    expect(lines[0]).toBe('Date,Description,Source,Category,Amount,Currency,Notes');
    expect(lines[1]).toBe(`2026-12-01,"'=HYPERLINK(""x"")",,Other income,123.45,INR,`);
  });

  it('dataCounts excludes me, deleted rows and direct groups', () => {
    const { db, coffee } = setup();
    deleteExpense(db, coffee);
    expect(dataCounts(db)).toEqual({ expenses: 2, incomes: 0, groups: 1, people: 2 });
  });
});
