import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { runStartupJobs } from '../src/db/jobs';
import { clearResolved, countPendingDrafts, dismissDraft, getDraft, ingestSmsText, listDrafts, markDraftResolved, restoreDraft } from '../src/db/repo/drafts';
import { editorPeople, listExpenses, saveExpense } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers, removeMember } from '../src/db/repo/groups';
import { listIncomes, saveIncome } from '../src/db/repo/incomes';
import {
  createRecurring,
  deleteRecurring,
  getRecurring,
  listRecurring,
  materializeDue,
  pauseRecurring,
  resumeRecurring,
} from '../src/db/repo/recurring';
import { deleteRule, listRules, reorderRules, saveRule } from '../src/db/repo/rules';
import { activityLog, drafts, expenses, recurringRules } from '../src/db/schema';
import { makeDb } from './helpers';
import { SAMPLES as S } from './sms-samples';

const rent = (me: string) => ({
  kind: 'expense' as const,
  draft: {
    groupId: null,
    description: 'Rent',
    categoryId: 'cat_rent',
    currency: 'INR',
    amountMinor: 2500000,
    payers: [{ personId: me, amountMinor: 2500000 }],
    splitType: 'equal' as const,
    splitInputs: [{ personId: me }],
  },
});

describe('recurring materialization', () => {
  it('auto mode catches up month-end occurrences and is idempotent', () => {
    const { db, me } = makeDb();
    const id = createRecurring(db, { template: rent(me), mode: 'auto', freq: 'monthly', startsOn: '2024-01-31' });
    expect(getRecurring(db, id)?.nextRunOn).toBe('2024-01-31');

    expect(materializeDue(db, '2024-04-15')).toBe(3);
    expect(materializeDue(db, '2024-04-15')).toBe(0);
    expect(runStartupJobs(db, '2024-04-15').recurringCreated).toBe(0);
    const rows = listExpenses(db, me).map((e) => e.spentOn);
    expect(rows).toEqual(['2024-03-31', '2024-02-29', '2024-01-31']);
    const rule = getRecurring(db, id)!;
    expect([rule.lastRunOn, rule.nextRunOn]).toEqual(['2024-03-31', '2024-04-30']);
    expect(db.select().from(expenses).where(eq(expenses.recurringRuleId, id)).all()).toHaveLength(3);
  });

  it('never recreates an occurrence the user deleted, even if the cursor is rewound', () => {
    const { db, me } = makeDb();
    const id = createRecurring(db, { template: rent(me), mode: 'auto', freq: 'monthly', startsOn: '2024-01-10' });
    materializeDue(db, '2024-01-10');
    db.update(expenses).set({ deletedAt: '2024-01-11T00:00:00Z' }).run();
    db.update(recurringRules).set({ nextRunOn: '2024-01-10' }).where(eq(recurringRules.id, id)).run(); // simulate crash before advancing
    expect(materializeDue(db, '2024-01-20')).toBe(0);
  });

  it('firstOccurrenceRecorded starts from the 2nd occurrence and links the first entry', () => {
    const { db, me } = makeDb();
    const first = saveExpense(db, { ...rent(me).draft, spentOn: '2024-05-01' });
    if (!first.ok) throw new Error('save failed');
    const id = createRecurring(db, { template: rent(me), mode: 'auto', freq: 'monthly', startsOn: '2024-05-01', firstOccurrenceRecorded: true, firstOccurrenceId: first.value.id });
    expect(getRecurring(db, id)?.nextRunOn).toBe('2024-06-01');
    expect(db.select().from(expenses).where(eq(expenses.id, first.value.id)).get()?.recurringRuleId).toBe(id);
    expect(materializeDue(db, '2024-05-31')).toBe(0);
    expect(materializeDue(db, '2024-06-01')).toBe(1);
  });

  it('remind mode creates inbox drafts with the template payload, deduped per date', () => {
    const { db, me } = makeDb();
    const id = createRecurring(db, { template: rent(me), mode: 'remind', freq: 'weekly', startsOn: '2024-03-01' });
    expect(materializeDue(db, '2024-03-15')).toBe(3);
    const pending = listDrafts(db);
    expect(pending.map((d) => d.occurredOn)).toEqual(['2024-03-15', '2024-03-08', '2024-03-01']);
    expect(pending[0]).toMatchObject({ source: 'recurring', direction: 'debit', amountMinor: 2500000, merchant: 'Rent', suggestedCategoryId: 'cat_rent', dedupeKey: `rec:${id}:2024-03-15` });
    expect(JSON.parse(pending[0].payloadJson!).template.draft.description).toBe('Rent');
    // Rewind the cursor: the unique dedupe key keeps it idempotent.
    db.update(recurringRules).set({ nextRunOn: '2024-03-01' }).where(eq(recurringRules.id, id)).run();
    expect(materializeDue(db, '2024-03-15')).toBe(0);
    expect(listExpenses(db, me)).toHaveLength(0);
  });

  it('income editor ordering: rule first (firstOccurrenceRecorded), then the income linked by recurringRuleId', () => {
    const { db } = makeDb();
    const income = { description: 'Salary', categoryId: 'inc_salary', amountMinor: 9000000, currency: 'INR' };
    const ruleId = createRecurring(db, { template: { kind: 'income', income }, mode: 'auto', freq: 'monthly', startsOn: '2024-01-31', firstOccurrenceRecorded: true });
    saveIncome(db, { ...income, receivedOn: '2024-01-31', recurringRuleId: ruleId });
    expect(getRecurring(db, ruleId)).toMatchObject({ lastRunOn: '2024-01-31', nextRunOn: '2024-02-29' });
    expect(materializeDue(db, '2024-01-31')).toBe(0);
    expect(materializeDue(db, '2024-03-31')).toBe(2);
    expect(listIncomes(db).map((r) => r.income.receivedOn)).toEqual(['2024-03-31', '2024-02-29', '2024-01-31']);
  });

  it('income rules, endsOn, pause/resume (no back-fill) and delete', () => {
    const { db } = makeDb();
    const id = createRecurring(db, {
      template: { kind: 'income', income: { description: 'Salary', categoryId: 'inc_salary', amountMinor: 9000000, currency: 'INR' } },
      mode: 'auto',
      freq: 'monthly',
      startsOn: '2024-01-01',
      endsOn: '2024-12-31',
    });
    expect(materializeDue(db, '2024-02-10')).toBe(2);
    pauseRecurring(db, id);
    expect(materializeDue(db, '2024-06-10')).toBe(0);
    resumeRecurring(db, id, '2024-06-10');
    expect(getRecurring(db, id)?.nextRunOn).toBe('2024-07-01');
    expect(materializeDue(db, '2025-03-01')).toBe(6); // Jul..Dec, then ended
    expect(listRecurring(db)[0]).toMatchObject({ finished: true, description: 'Salary', amountMinor: 9000000 });
    expect(listIncomes(db)).toHaveLength(8);
    deleteRecurring(db, id);
    expect(listRecurring(db)).toHaveLength(0);
    expect(db.select().from(activityLog).where(eq(activityLog.entityType, 'recurring')).all().length).toBeGreaterThanOrEqual(4);
  });

  it('a stale auto template (bad split) falls back to a reminder instead of vanishing', () => {
    const { db, me } = makeDb();
    const gid = createGroup(db, { name: 'Flat', type: 'home', newMembers: [{ displayName: 'Asha' }] });
    const t = rent(me);
    createRecurring(db, { template: { kind: 'expense', draft: { ...t.draft, groupId: gid, splitType: 'exact', splitInputs: [{ personId: me, value: 1 }] } }, mode: 'auto', freq: 'monthly', startsOn: '2024-01-05' });
    expect(materializeDue(db, '2024-01-05')).toBe(1);
    expect(listExpenses(db, me)).toHaveLength(0);
    expect(countPendingDrafts(db)).toBe(1);
  });

  it('validates input and caps catch-up', () => {
    const { db, me } = makeDb();
    expect(() => createRecurring(db, { template: rent(me), mode: 'auto', freq: 'monthly', startsOn: '2024-02-30' })).toThrow();
    expect(() => createRecurring(db, { template: rent(me), mode: 'auto', freq: 'monthly', startsOn: '2024-02-01', endsOn: '2024-01-01' })).toThrow();
    expect(() => createRecurring(db, { template: rent(me), mode: 'auto', freq: 'monthly', interval: 0, startsOn: '2024-02-01' })).toThrow();
    const id = createRecurring(db, { template: rent(me), mode: 'remind', freq: 'daily', startsOn: '2020-01-01' });
    expect(materializeDue(db, '2024-01-01')).toBe(60);
    expect(listDrafts(db)[0].occurredOn).toBe('2024-01-01'); // the most recent ones are kept
    expect(getRecurring(db, id)?.nextRunOn).toBe('2024-01-02');
  });
});

describe('SMS inbox', () => {
  it('ingests, dedupes, suggests categories via rules, and resolves', () => {
    const { db } = makeDb();
    saveRule(db, { pattern: 'uber|ola', categoryId: 'cat_travel' }); // overrides the built-in guess (transport)
    const text = [S.hdfcUpiSent, S.axisUpi, S.otp, S.sbiSalary, S.refund, S.promo].join('\n\n');
    const r1 = ingestSmsText(db, text, '2024-12-31');
    expect(r1).toMatchObject({ added: 4, duplicates: 0, rejected: 2 });
    const r2 = ingestSmsText(db, `${S.axisUpi}\n\n${S.axisUpi.replace('Axis Bank', 'AXIS BANK')}`, '2024-12-31');
    expect(r2).toMatchObject({ added: 0, duplicates: 2 });

    const byMerchant = Object.fromEntries(listDrafts(db).map((d) => [d.merchant, d]));
    expect(byMerchant['Uber India Systems'].suggestedCategoryId).toBe('cat_travel');
    expect(byMerchant['Swiggy'].suggestedCategoryId).toBe('cat_food');
    expect(byMerchant['Acme Technologies Pvt Ltd']).toMatchObject({ direction: 'credit', suggestedCategoryId: null });
    expect(byMerchant['Flipkart Internet']).toMatchObject({ direction: 'credit', suggestedCategoryId: 'inc_refund' });
    expect(byMerchant['Swiggy']).toMatchObject({ source: 'paste', occurredOn: '2024-12-12', account: '4321', categoryName: 'Food & Dining' });

    dismissDraft(db, byMerchant['Swiggy'].id);
    markDraftResolved(db, byMerchant['Uber India Systems'].id, 'added', 'exp-1');
    expect(countPendingDrafts(db)).toBe(2);
    restoreDraft(db, byMerchant['Swiggy'].id);
    expect(countPendingDrafts(db)).toBe(3);
    expect(getDraft(db, byMerchant['Uber India Systems'].id)?.resultId).toBe('exp-1');

    // The raw text goes when it's dealt with, but the dedupe key stays.
    expect(getDraft(db, byMerchant['Uber India Systems'].id)?.rawText).toBeNull();
    expect(ingestSmsText(db, S.axisUpi, '2024-12-31').duplicates).toBe(1);
    // Housekeeping keeps it for longer than an import reaches back.
    expect(clearResolved(db, '2025-12-31')).toEqual({ scrubbed: 0, deleted: 0 });
    expect(clearResolved(db, '2027-12-31')).toMatchObject({ deleted: 1 });
  });

  it('future or missing dates fall back to today', () => {
    const { db } = makeDb();
    ingestSmsText(db, 'Rs 99.00 debited from A/c XX1111 on 01-01-30 to VPA shop@okaxis', '2024-06-01');
    ingestSmsText(db, 'Rs 45.00 debited from A/c XX1111 to VPA tea@okaxis', '2024-06-01');
    expect(db.select({ d: drafts.occurredOn }).from(drafts).all().map((r) => r.d)).toEqual(['2024-06-01', '2024-06-01']);
  });
});

describe('expense editor people', () => {
  it('new expenses list current members; editing keeps people who have since left', () => {
    const { db, me } = makeDb();
    const gid = createGroup(db, { name: 'Trip', type: 'trip', newMembers: [{ displayName: 'Asha' }, { displayName: 'Ravi' }] });
    const asha = listGroupMembers(db, gid).find((m) => m.displayName === 'Asha')!.id;
    // Asha paid her own snack: she is on the expense but owes nothing, so she can be removed.
    const res = saveExpense(db, { groupId: gid, description: 'Snack', categoryId: 'cat_food', currency: 'INR', amountMinor: 10000, spentOn: '2024-01-01', payers: [{ personId: asha, amountMinor: 10000 }], splitType: 'equal', splitInputs: [{ personId: asha }] });
    if (!res.ok) throw new Error('save failed');
    expect(removeMember(db, gid, asha).ok).toBe(true);

    const fresh = editorPeople(db, gid);
    expect(fresh.members.map((p) => p.id)).not.toContain(asha);
    expect(fresh.members.map((p) => p.id)).toContain(me);
    const editing = editorPeople(db, gid, res.value.id);
    expect(editing.members.map((p) => p.id)).toContain(asha);
    expect([...editing.formerIds]).toEqual([asha]);
    expect(editing.members).toHaveLength(fresh.members.length + 1);
  });
});

describe('rules repo', () => {
  it('saves, orders, reorders and soft-deletes with audit', () => {
    const { db } = makeDb();
    expect(() => saveRule(db, { pattern: ' | ', categoryId: 'cat_food' })).toThrow();
    expect(() => saveRule(db, { pattern: 'x' })).toThrow();
    const a = saveRule(db, { pattern: ' swiggy |zomato| ', categoryId: 'cat_food' });
    const b = saveRule(db, { pattern: 'rent', categoryId: 'cat_rent' });
    expect(listRules(db).map((r) => [r.pattern, r.sortOrder])).toEqual([
      ['swiggy | zomato', 0],
      ['rent', 1],
    ]);
    reorderRules(db, [b, a]);
    expect(listRules(db).map((r) => r.id)).toEqual([b, a]);
    saveRule(db, { id: a, pattern: 'swiggy', categoryId: 'cat_groceries' });
    expect(listRules(db).find((r) => r.id === a)?.categoryId).toBe('cat_groceries');
    deleteRule(db, b);
    expect(listRules(db).map((r) => r.id)).toEqual([a]);
    expect(db.select().from(activityLog).where(eq(activityLog.entityType, 'rule')).all()).toHaveLength(4);
  });
});
