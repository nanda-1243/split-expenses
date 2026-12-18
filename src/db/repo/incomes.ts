import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { formatMoney } from '../../domain/money';
import { nowIso } from '../../lib/dates';
import { uuidv7 } from '../../lib/id';
import { emitChange } from '../events';
import { categories, incomes, type Income } from '../schema';
import type { AppDB } from '../types';
import { getSelfPersonId, logActivity } from './common';
import { resolveFxFactor } from './fx';

export interface IncomeInput {
  id?: string; // present => edit
  description: string;
  source?: string | null;
  notes?: string | null;
  categoryId: string;
  amountMinor: number;
  currency: string;
  receivedOn: string; // YYYY-MM-DD
  recurringRuleId?: string | null;
  /** fx_rate_to_base snapshot (base minor per currency minor). Omit: 1 for base, else cached/last known; kept on edit unless the currency changes. */
  fxRateToBase?: number;
}

/** Create or update an income row (+ audit log). Returns the id. */
export function saveIncome(db: AppDB, input: IncomeInput): string {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new Error('Invalid amount');
  const description = input.description.trim();
  if (!description) throw new Error('Description is required');
  const me = getSelfPersonId(db);
  const id = input.id ?? uuidv7();
  const existing = input.id ? db.select({ currency: incomes.currency }).from(incomes).where(eq(incomes.id, input.id)).get() : undefined;
  let fxRateToBase: number | undefined = input.fxRateToBase;
  if (fxRateToBase !== undefined && !(fxRateToBase > 0 && Number.isFinite(fxRateToBase))) throw new Error('Invalid exchange rate');
  if (fxRateToBase === undefined && (!existing || existing.currency !== input.currency)) {
    const f = resolveFxFactor(db, input.currency, input.receivedOn);
    if (f === null) throw new Error(`No exchange rate known for ${input.currency}. Enter one.`);
    fxRateToBase = f;
  }
  const row = {
    ...(fxRateToBase !== undefined ? { fxRateToBase } : {}),
    description,
    source: input.source?.trim() || null,
    notes: input.notes?.trim() || null,
    categoryId: input.categoryId,
    amountMinor: input.amountMinor,
    currency: input.currency,
    receivedOn: input.receivedOn,
    recurringRuleId: input.recurringRuleId ?? null,
  };
  db.transaction((tx) => {
    const before = input.id ? tx.select().from(incomes).where(eq(incomes.id, id)).get() : undefined;
    if (before) {
      tx.update(incomes).set({ ...row, updatedAt: nowIso(), dirty: 1, rev: sql`${incomes.rev} + 1` }).where(eq(incomes.id, id)).run();
    } else {
      tx.insert(incomes).values({ id, ...row, createdBy: me }).run();
    }
    logActivity(tx, {
      entityType: 'income',
      entityId: id,
      groupId: null,
      action: before ? 'update' : 'create',
      actorPersonId: me,
      summary: `${before ? 'Edited' : 'Added'} income “${description}” · ${formatMoney(input.amountMinor, input.currency)}`,
      before,
      after: row,
    });
  });
  emitChange('incomes');
  return id;
}

export function deleteIncome(db: AppDB, id: string) {
  const me = getSelfPersonId(db);
  const before = db.select().from(incomes).where(eq(incomes.id, id)).get();
  if (!before) throw new Error('Income not found');
  db.transaction((tx) => {
    tx.update(incomes).set({ deletedAt: nowIso(), updatedAt: nowIso(), dirty: 1, rev: sql`${incomes.rev} + 1` }).where(eq(incomes.id, id)).run();
    logActivity(tx, { entityType: 'income', entityId: id, groupId: null, action: 'delete', actorPersonId: me, summary: `Deleted income “${before.description}”`, before });
  });
  emitChange('incomes');
}

export function getIncome(db: AppDB, id: string): Income | undefined {
  return db.select().from(incomes).where(eq(incomes.id, id)).get();
}

export function listIncomes(db: AppDB, range?: { from: string; to: string }) {
  return db
    .select({ income: incomes, categoryIcon: categories.icon, categoryName: categories.name })
    .from(incomes)
    .innerJoin(categories, eq(categories.id, incomes.categoryId))
    .where(and(isNull(incomes.deletedAt), range ? sql`${incomes.receivedOn} BETWEEN ${range.from} AND ${range.to}` : undefined))
    .orderBy(desc(incomes.receivedOn), desc(incomes.createdAt))
    .all();
}
