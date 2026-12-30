import { and, isNull, ne } from 'drizzle-orm';
import { toCsv } from '../../domain/csv';
import { minorToDecimalString } from '../../domain/money';
import * as schema from '../schema';
import type { AppDB } from '../types';
import { getSelfPersonId } from './common';
import { listExpenses } from './expenses';
import { listIncomes } from './incomes';
import { peopleById } from './people';

export const BACKUP_FORMAT = 'hisaab-backup/v2';

/**
 * Full, human-readable JSON dump of every synced table. Your data, always
 * exportable. Inbox drafts are included WITHOUT their raw SMS/statement text:
 * that text stays on the device.
 */
export function exportBackup(db: AppDB) {
  return {
    format: BACKUP_FORMAT,
    exportedAt: new Date().toISOString(),
    people: db.select().from(schema.people).all(),
    groups: db.select().from(schema.groups).all(),
    groupMembers: db.select().from(schema.groupMembers).all(),
    categories: db.select().from(schema.categories).all(),
    expenses: db.select().from(schema.expenses).all(),
    expensePayers: db.select().from(schema.expensePayers).all(),
    expenseSplits: db.select().from(schema.expenseSplits).all(),
    settlements: db.select().from(schema.settlements).all(),
    incomes: db.select().from(schema.incomes).all(),
    recurringRules: db.select().from(schema.recurringRules).all(),
    rules: db.select().from(schema.rules).all(),
    budgets: db.select().from(schema.budgets).all(),
    drafts: db
      .select()
      .from(schema.drafts)
      .all()
      .map(({ rawText: _raw, ...d }) => d),
    activityLog: db.select().from(schema.activityLog).all(),
    messages: db.select().from(schema.messages).all(),
    expenseOrders: db.select().from(schema.expenseOrders).all(),
  };
}

/** Spreadsheet-friendly CSV of every live expense (amounts as plain decimals). */
export function expensesCsv(db: AppDB): string {
  const me = getSelfPersonId(db);
  const people = peopleById(db);
  const cats = new Map(db.select().from(schema.categories).all().map((c) => [c.id, c.name]));
  const meta = new Map(
    db
      .select({ id: schema.expenses.id, categoryId: schema.expenses.categoryId, merchant: schema.expenses.merchant, notes: schema.expenses.notes })
      .from(schema.expenses)
      .where(isNull(schema.expenses.deletedAt))
      .all()
      .map((e) => [e.id, e]),
  );
  const rows = listExpenses(db, me, { limit: Number.MAX_SAFE_INTEGER }).slice().reverse(); // oldest first
  const name = (id: string) => (id === me ? 'Me' : (people.get(id)?.displayName ?? 'Unknown'));
  return toCsv(rows, [
    { header: 'Date', value: (r) => r.spentOn },
    { header: 'Time', value: (r) => r.spentTime ?? '' },
    { header: 'Group', value: (r) => r.groupName ?? 'Personal' },
    { header: 'Description', value: (r) => r.description },
    { header: 'Merchant', value: (r) => meta.get(r.id)?.merchant ?? '' },
    { header: 'Category', value: (r) => cats.get(meta.get(r.id)?.categoryId ?? '') ?? '' },
    { header: 'Total', value: (r) => minorToDecimalString(r.amountMinor, r.currency) },
    { header: 'Currency', value: (r) => r.currency },
    { header: 'My share', value: (r) => minorToDecimalString(r.myShareMinor, r.currency) },
    { header: 'Paid by', value: (r) => r.payerIds.map(name).join('; ') },
    { header: 'Notes', value: (r) => meta.get(r.id)?.notes ?? '' },
  ]);
}

/** CSV of every live income. */
export function incomesCsv(db: AppDB): string {
  const rows = listIncomes(db).slice().reverse();
  return toCsv(rows, [
    { header: 'Date', value: (r) => r.income.receivedOn },
    { header: 'Description', value: (r) => r.income.description },
    { header: 'Source', value: (r) => r.income.source ?? '' },
    { header: 'Category', value: (r) => r.categoryName },
    { header: 'Amount', value: (r) => minorToDecimalString(r.income.amountMinor, r.income.currency) },
    { header: 'Currency', value: (r) => r.income.currency },
    { header: 'Notes', value: (r) => r.income.notes ?? '' },
  ]);
}

/** Counts for the Settings "your data" card (cheap; no full dump). */
export function dataCounts(db: AppDB) {
  const count = (table: typeof schema.expenses | typeof schema.incomes | typeof schema.people) =>
    db.select({ id: table.id }).from(table).where(isNull(table.deletedAt)).all().length;
  return {
    expenses: count(schema.expenses),
    incomes: count(schema.incomes),
    groups: db.select({ id: schema.groups.id }).from(schema.groups).where(and(isNull(schema.groups.deletedAt), ne(schema.groups.type, 'direct'))).all().length,
    people: count(schema.people) - 1, // minus me
  };
}
