/**
 * Sync-correctness audit of every local write path: a row that changed must be pushed (dirty = 1),
 * an updated row must increase rev and move updated_at forward, and an expense whose
 * payers/splits changed counts as changed (they travel as one aggregate).
 */
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCategory, deleteCategory, hideCategory, updateCategory } from '../src/db/repo/categories';
import { changeDepositBackToExpense, markExpenseAsDeposit } from '../src/db/repo/deposits';
import { deleteExpense, restoreExpense, saveExpense } from '../src/db/repo/expenses';
import { addMembers, archiveGroup, createGroup, deleteGroup, getOrCreateDirectGroup, listGroupMembers, removeMember, setSimplifyDebts, unarchiveGroup, updateGroup } from '../src/db/repo/groups';
import { deleteIncome, saveIncome } from '../src/db/repo/incomes';
import { createPerson, updatePerson } from '../src/db/repo/people';
import { createRecurring, deleteRecurring, materializeDue, pauseRecurring, resumeRecurring, setRecurringMode } from '../src/db/repo/recurring';
import { deleteRule, reorderRules, saveRule, setRuleEnabled } from '../src/db/repo/rules';
import { deleteBudget, saveBudget } from '../src/db/repo/budgets';
import { deleteSettlement, recordSettlement, updateSettlement } from '../src/db/repo/settlements';
import type { AppDB } from '../src/db/types';
import { makeDb } from './helpers';

const SYNCED = ['people', 'groups', 'group_members', 'categories', 'recurring_rules', 'expenses', 'settlements', 'incomes', 'rules', 'budgets'];

type Snap = Map<string, Record<string, unknown>>;

function snapshot(db: AppDB): Snap {
  const out: Snap = new Map();
  for (const t of SYNCED) {
    for (const r of db.all<Record<string, unknown>>(sql.raw(`SELECT * FROM ${t}`))) out.set(`${t}:${r.id}`, r);
  }
  // Fold expense children into their parent so an aggregate change is visible on the expense.
  for (const t of ['expense_payers', 'expense_splits']) {
    for (const r of db.all<Record<string, unknown>>(sql.raw(`SELECT * FROM ${t} ORDER BY person_id`))) {
      const key = `expenses:${r.expense_id}`;
      const parent = out.get(key);
      if (parent) parent[`__${t}`] = `${parent[`__${t}`] ?? ''}|${r.person_id}=${r.amount_minor}/${r.input_value}`;
    }
  }
  return out;
}

const content = (r: Record<string, unknown>) => {
  const { dirty, rev, updated_at, server_seq, ...rest } = r;
  void dirty;
  void rev;
  void updated_at;
  void server_seq;
  return JSON.stringify(rest);
};

// Start after any SQL-default timestamp (those use SQLite's real clock).
let clock = Date.now() + 1000;

function audit(db: AppDB, label: string, mutate: () => void) {
  for (const t of SYNCED) db.run(sql.raw(`UPDATE ${t} SET dirty = 0`));
  db.run(sql.raw('UPDATE activity_log SET dirty = 0'));
  const before = snapshot(db);
  const actBefore = db.get<{ n: number }>(sql`SELECT COUNT(*) AS n FROM activity_log`)!.n;
  clock += 60_000;
  vi.setSystemTime(clock);
  mutate();
  const after = snapshot(db);
  let changed = 0;
  for (const [key, row] of after) {
    const prev = before.get(key);
    if (prev && content(prev) === content(row)) {
      expect(row.dirty, `${label}: ${key} unchanged but dirty`).toBe(0);
      continue;
    }
    changed++;
    expect(row.dirty, `${label}: ${key} changed but not dirty`).toBe(1);
    if (prev) {
      // rev must strictly increase (a mutation that writes a row twice may bump it twice).
      expect(Number(row.rev), `${label}: ${key} rev`).toBeGreaterThan(Number(prev.rev));
      expect(Date.parse(String(row.updated_at)), `${label}: ${key} updated_at`).toBeGreaterThan(Date.parse(String(prev.updated_at)));
    }
  }
  for (const key of before.keys()) expect(after.has(key), `${label}: ${key} hard-deleted (sync needs soft deletes)`).toBe(true);
  const newActivity = db.all<{ dirty: number }>(sql`SELECT dirty FROM activity_log ORDER BY rowid DESC LIMIT ${db.get<{ n: number }>(sql`SELECT COUNT(*) AS n FROM activity_log`)!.n - actBefore}`);
  for (const a of newActivity) expect(a.dirty, `${label}: new activity not dirty`).toBe(1);
  return changed;
}

describe('every local write marks rows for sync', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(clock);
  });
  afterEach(() => vi.useRealTimers());

  it('groups, members, people, expenses, settlements, categories, incomes, rules, recurring', () => {
    const { db, me } = makeDb();
    let g = '';
    expect(audit(db, 'createGroup', () => (g = createGroup(db, { name: 'Goa', type: 'trip', newMembers: [{ displayName: 'Asha' }, { displayName: 'Ravi' }] })))).toBeGreaterThan(0);
    const id = (n: string) => listGroupMembers(db, g).find((m) => m.displayName === n)!.id;
    const asha = id('Asha');
    const ravi = id('Ravi');
    expect(audit(db, 'addMembers', () => addMembers(db, g, [{ displayName: 'Zoe' }]))).toBeGreaterThan(0);
    const zoe = id('Zoe');
    expect(audit(db, 'updateGroup', () => updateGroup(db, g, { name: 'Goa 2026' }))).toBe(1);
    expect(audit(db, 'setSimplifyDebts', () => setSimplifyDebts(db, g, false))).toBe(1);
    expect(audit(db, 'archiveGroup', () => archiveGroup(db, g, true))).toBe(1);
    expect(audit(db, 'unarchiveGroup', () => unarchiveGroup(db, g))).toBe(1);
    expect(audit(db, 'removeMember', () => expect(removeMember(db, g, zoe).ok).toBe(true))).toBe(1);
    expect(audit(db, 're-add member', () => addMembers(db, g, [], [zoe]))).toBe(1);
    let p = '';
    expect(audit(db, 'createPerson', () => (p = createPerson(db, { displayName: 'Kiran' })))).toBe(1);
    expect(audit(db, 'updatePerson', () => updatePerson(db, p, { displayName: 'Kiran K', upiVpa: 'kiran@okaxis' }))).toBe(1);
    expect(audit(db, 'direct group', () => getOrCreateDirectGroup(db, p))).toBeGreaterThan(0);

    let e = '';
    const draft = (amount: number) => ({
      groupId: g, description: 'Villa', categoryId: 'cat_travel', currency: 'INR', amountMinor: amount, spentOn: '2026-12-01',
      payers: [{ personId: me, amountMinor: amount }], splitType: 'equal' as const, splitInputs: [{ personId: me }, { personId: asha }, { personId: ravi }],
    });
    audit(db, 'saveExpense create', () => {
      const r = saveExpense(db, draft(9000));
      e = r.ok ? r.value.id : '';
    });
    expect(audit(db, 'saveExpense edit', () => expect(saveExpense(db, { ...draft(9300), id: e }).ok).toBe(true))).toBe(1);
    expect(audit(db, 'deleteExpense', () => deleteExpense(db, e))).toBe(1);
    expect(audit(db, 'restoreExpense', () => restoreExpense(db, e))).toBe(1);
    let s = '';
    expect(audit(db, 'recordSettlement', () => (s = recordSettlement(db, { groupId: g, fromPersonId: asha, toPersonId: me, amountMinor: 3100, currency: 'INR', method: 'cash' })))).toBe(1);
    expect(audit(db, 'updateSettlement', () => updateSettlement(db, s, { amountMinor: 3000, settledOn: '2026-12-02' }))).toBe(1);
    expect(audit(db, 'updateSettlement (nothing changed)', () => updateSettlement(db, s, { amountMinor: 3000, settledOn: '2026-12-02' }))).toBe(0);
    expect(audit(db, 'deleteSettlement', () => deleteSettlement(db, s))).toBe(1);
    let dep = '';
    audit(db, 'saveExpense (deposit entered as an expense)', () => {
      const r = saveExpense(db, { ...draft(5000), payers: [{ personId: asha, amountMinor: 5000 }], splitInputs: [{ personId: me }] });
      dep = r.ok ? r.value.id : '';
    });
    expect(audit(db, 'markExpenseAsDeposit', () => markExpenseAsDeposit(db, dep))).toBe(2);
    expect(audit(db, 'changeDepositBackToExpense', () => changeDepositBackToExpense(db, dep))).toBe(2);
    expect(audit(db, 'markExpenseAsDeposit again', () => markExpenseAsDeposit(db, dep))).toBe(2);

    let c = '';
    expect(audit(db, 'createCategory', () => (c = createCategory(db, { name: 'Shacks', icon: '🏖️', color: '#0EA5E9' })))).toBe(1);
    expect(audit(db, 'updateCategory', () => updateCategory(db, c, { name: 'Beach shacks' }))).toBe(1);
    expect(audit(db, 'updateCategory (built-in rename)', () => updateCategory(db, 'cat_food', { name: 'Food' }))).toBe(1);
    expect(audit(db, 'hideCategory', () => hideCategory(db, c))).toBe(1);
    const c2 = createCategory(db, { name: 'Temp', icon: '•', color: '#000000' });
    expect(audit(db, 'deleteCategory', () => deleteCategory(db, c2))).toBe(1);

    let inc = '';
    expect(audit(db, 'saveIncome create', () => (inc = saveIncome(db, { description: 'Salary', categoryId: 'inc_salary', amountMinor: 100, currency: 'INR', receivedOn: '2026-12-01' })))).toBe(1);
    expect(audit(db, 'saveIncome edit', () => saveIncome(db, { id: inc, description: 'Salary Dec', categoryId: 'inc_salary', amountMinor: 200, currency: 'INR', receivedOn: '2026-12-01' }))).toBe(1);
    expect(audit(db, 'deleteIncome', () => deleteIncome(db, inc))).toBe(1);

    let r1 = '';
    expect(audit(db, 'saveRule create', () => (r1 = saveRule(db, { pattern: 'swiggy', categoryId: 'cat_food' })))).toBe(1);
    const r2 = saveRule(db, { pattern: 'uber', categoryId: 'cat_transport' });
    expect(audit(db, 'saveRule edit', () => saveRule(db, { id: r1, pattern: 'swiggy|zomato', categoryId: 'cat_food' }))).toBe(1);
    expect(audit(db, 'setRuleEnabled', () => setRuleEnabled(db, r1, false))).toBe(1);
    expect(audit(db, 'reorderRules', () => reorderRules(db, [r2, r1]))).toBe(2);
    expect(audit(db, 'deleteRule', () => deleteRule(db, r1))).toBe(1);

    let b1 = '';
    expect(audit(db, 'saveBudget create', () => { const r = saveBudget(db, { categoryId: 'cat_food', amountMinor: 500000 }); b1 = r.ok ? r.value.id : ''; })).toBe(1);
    expect(audit(db, 'saveBudget edit', () => saveBudget(db, { id: b1, categoryId: 'cat_food', amountMinor: 600000 }))).toBe(1);
    expect(audit(db, 'deleteBudget', () => deleteBudget(db, b1))).toBe(1);

    let rr = '';
    audit(db, 'createRecurring', () => {
      rr = createRecurring(db, {
        template: { kind: 'expense', draft: { groupId: null, description: 'Netflix', categoryId: 'cat_subscriptions', currency: 'INR', amountMinor: 649, payers: [{ personId: me, amountMinor: 649 }], splitType: 'equal', splitInputs: [{ personId: me }] } },
        mode: 'auto', freq: 'monthly', startsOn: '2026-11-05',
      });
    });
    expect(audit(db, 'materializeDue', () => materializeDue(db, '2026-12-10'))).toBeGreaterThan(1);
    expect(audit(db, 'materializeDue again', () => materializeDue(db, '2026-12-10'))).toBe(0);
    expect(audit(db, 'pauseRecurring', () => pauseRecurring(db, rr))).toBe(1);
    expect(audit(db, 'resumeRecurring', () => resumeRecurring(db, rr, '2026-12-10'))).toBe(1);
    expect(audit(db, 'setRecurringMode', () => setRecurringMode(db, rr, 'remind'))).toBe(1);
    expect(audit(db, 'deleteRecurring', () => deleteRecurring(db, rr))).toBe(1);

    // Settled group deletion soft-deletes the group, its expenses and settlements.
    const g2 = createGroup(db, { name: 'Done', type: 'other', newMembers: [] });
    expect(audit(db, 'deleteGroup', () => expect(deleteGroup(db, g2).ok).toBe(true))).toBeGreaterThan(0);
  });
});
