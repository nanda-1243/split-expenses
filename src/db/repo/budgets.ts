/**
 * Budgets: monthly limits on my true spending (my share), overall or per category, in the base
 * currency. Personal rows; they sync owner-only like rules and incomes.
 */
import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm';
import { formatMoney } from '../../domain/money';
import { nowIso, todayIso } from '../../lib/dates';
import { uuidv7 } from '../../lib/id';
import type { Result } from '../../domain/splits';
import { emitChange } from '../events';
import { budgets, categories, type Budget } from '../schema';
import type { AppDB } from '../types';
import { getSelfPersonId, logActivity, type DbOrTx } from './common';
import { getBaseCurrency } from './fx';

export interface BudgetInput {
  id?: string; // present => edit
  /** null = all spending */
  categoryId: string | null;
  amountMinor: number;
  startsOn?: string;
}

export type BudgetError = { code: 'INVALID_AMOUNT' } | { code: 'DUPLICATE' } | { code: 'NOT_FOUND' } | { code: 'UNKNOWN_CATEGORY' };

export interface BudgetRow extends Budget {
  categoryName: string | null;
  categoryIcon: string | null;
  categoryColor: string | null;
}

export function listBudgets(db: DbOrTx): BudgetRow[] {
  return db
    .select({
      b: budgets,
      categoryName: categories.name,
      categoryIcon: categories.icon,
      categoryColor: categories.color,
    })
    .from(budgets)
    .leftJoin(categories, eq(categories.id, budgets.categoryId))
    .where(isNull(budgets.deletedAt))
    // "All spending" first, then by category name
    .orderBy(sql`${budgets.categoryId} IS NOT NULL`, asc(categories.name))
    .all()
    .map((r) => ({ ...r.b, categoryName: r.categoryName, categoryIcon: r.categoryIcon, categoryColor: r.categoryColor }));
}

export function getBudget(db: DbOrTx, id: string): Budget | undefined {
  return db.select().from(budgets).where(eq(budgets.id, id)).get();
}

/** Create or edit. One live budget per category (and one overall). Amount is in the base currency. */
export function saveBudget(db: AppDB, input: BudgetInput): Result<{ id: string }, BudgetError> {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) return { ok: false, error: { code: 'INVALID_AMOUNT' } };
  const before = input.id ? getBudget(db, input.id) : undefined;
  if (input.id && (!before || before.deletedAt)) return { ok: false, error: { code: 'NOT_FOUND' } };
  if (input.categoryId) {
    const cat = db.select({ id: categories.id, kind: categories.kind }).from(categories).where(eq(categories.id, input.categoryId)).get();
    if (!cat || cat.kind !== 'expense') return { ok: false, error: { code: 'UNKNOWN_CATEGORY' } };
  }
  const clash = db
    .select({ id: budgets.id })
    .from(budgets)
    .where(
      and(
        isNull(budgets.deletedAt),
        input.categoryId ? eq(budgets.categoryId, input.categoryId) : isNull(budgets.categoryId),
        input.id ? ne(budgets.id, input.id) : undefined,
      ),
    )
    .get();
  if (clash) return { ok: false, error: { code: 'DUPLICATE' } };

  const me = getSelfPersonId(db);
  const id = input.id ?? uuidv7();
  const currency = before?.currency ?? getBaseCurrency(db);
  const row = {
    categoryId: input.categoryId,
    amountMinor: input.amountMinor,
    startsOn: input.startsOn ?? before?.startsOn ?? `${todayIso().slice(0, 7)}-01`,
  };
  const label = input.categoryId
    ? db.select({ n: categories.name }).from(categories).where(eq(categories.id, input.categoryId)).get()?.n ?? 'category'
    : 'all spending';
  db.transaction((tx) => {
    if (before) {
      tx.update(budgets).set({ ...row, updatedAt: nowIso(), dirty: 1, rev: sql`${budgets.rev} + 1` }).where(eq(budgets.id, id)).run();
    } else {
      tx.insert(budgets).values({ id, ...row, period: 'monthly', currency }).run();
    }
    logActivity(tx, {
      entityType: 'budget',
      entityId: id,
      groupId: null,
      action: before ? 'update' : 'create',
      actorPersonId: me,
      summary: `${before ? 'Changed' : 'Set'} monthly budget for ${label}: ${formatMoney(input.amountMinor, currency)}`,
      before,
      after: { ...row, currency },
    });
  });
  emitChange('budgets');
  return { ok: true, value: { id } };
}

export function deleteBudget(db: AppDB, id: string) {
  const before = getBudget(db, id);
  if (!before || before.deletedAt) return;
  const me = getSelfPersonId(db);
  db.transaction((tx) => {
    tx.update(budgets).set({ deletedAt: nowIso(), updatedAt: nowIso(), dirty: 1, rev: sql`${budgets.rev} + 1` }).where(eq(budgets.id, id)).run();
    logActivity(tx, { entityType: 'budget', entityId: id, groupId: null, action: 'delete', actorPersonId: me, summary: 'Removed a monthly budget', before });
  });
  emitChange('budgets');
}
