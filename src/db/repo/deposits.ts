/**
 * Deposits: money one member hands another up front (e.g. Asha gives Ravi ₹5,000 towards the trip
 * he is paying for). Other apps only have expenses, so people enter it as "Asha paid ₹5,000, split
 * 100% to Ravi". Balances come out right, but Ravi looks like he spent ₹5,000 more than he did.
 *
 * Marking it as a deposit replaces the expense with a payment (settlement row, kind 'deposit') of
 * the same amount: every balance stays the same, and it stops counting as spending.
 */
import { and, eq, isNull, sql } from 'drizzle-orm';
import { formatMoney } from '../../domain/money';
import { nowIso } from '../../lib/dates';
import { derivedUuid } from '../../lib/id';
import { emitChange } from '../events';
import { expenses, people, settlements } from '../schema';
import type { AppDB } from '../types';
import { getSelfPersonId, logActivity, type DbOrTx } from './common';
import { getExpense, type ExpenseDetail } from './expenses';

export interface DepositPair {
  from: string;
  to: string;
  amountMinor: number;
}

/**
 * Who handed what to whom, or null when the expense can't be a deposit: a payer shares the cost
 * (so something was bought), or several payers and several receivers (so the pairs are ambiguous).
 */
export function depositPairs(e: Pick<ExpenseDetail, 'groupId' | 'payers' | 'splits'>): DepositPair[] | null {
  if (!e.groupId) return null;
  const payers = e.payers.filter((p) => p.amountMinor > 0);
  const receivers = e.splits.filter((s) => s.amountMinor > 0);
  if (!payers.length || !receivers.length || payers.some((p) => receivers.some((r) => r.personId === p.personId))) return null;
  if (receivers.length === 1) return payers.map((p) => ({ from: p.personId, to: receivers[0].personId, amountMinor: p.amountMinor }));
  if (payers.length === 1) return receivers.map((r) => ({ from: payers[0].personId, to: r.personId, amountMinor: r.amountMinor }));
  return null;
}

const nameIn = (db: DbOrTx) => (id: string) => db.select({ n: people.displayName }).from(people).where(eq(people.id, id)).get()?.n ?? '?';

/** Replace an expense with deposit payments. Balances don't change; the expense can be brought back. */
export function markExpenseAsDeposit(db: AppDB, expenseId: string): string[] {
  const me = getSelfPersonId(db);
  const e = getExpense(db, expenseId);
  if (!e || e.deletedAt) throw new Error('Expense not found');
  const pairs = depositPairs(e);
  if (!pairs) throw new Error('This expense can’t be a deposit');
  // Same id on every phone: if two members mark the same expense, sync merges them into one deposit.
  const rows = pairs.map((p) => ({ id: derivedUuid(`deposit:${expenseId}:${p.from}:${p.to}`), ...p }));
  db.transaction((tx) => {
    tx.update(expenses)
      .set({ deletedAt: nowIso(), updatedAt: nowIso(), dirty: 1, rev: sql`${expenses.rev} + 1` })
      .where(eq(expenses.id, expenseId))
      .run();
    for (const r of rows) {
      const values = {
        groupId: e.groupId,
        fromPersonId: r.from,
        toPersonId: r.to,
        amountMinor: r.amountMinor,
        currency: e.currency,
        fxRateToBase: e.fxRateToBase,
        settledOn: e.spentOn,
        settledTime: e.spentTime ?? '',
        method: 'other' as const,
        note: e.description,
        kind: 'deposit' as const,
        sourceExpenseId: expenseId,
      };
      // The row already exists if this expense was a deposit before and was changed back.
      tx.insert(settlements)
        .values({ id: r.id, ...values, createdBy: me })
        .onConflictDoUpdate({
          target: settlements.id,
          set: { ...values, deletedAt: null, updatedAt: nowIso(), dirty: 1, rev: sql`${settlements.rev} + 1` },
        })
        .run();
    }
    const name = nameIn(tx);
    logActivity(tx, {
      entityType: 'expense',
      entityId: expenseId,
      groupId: e.groupId,
      action: 'update',
      actorPersonId: me,
      summary: `Marked “${e.description}” as a deposit · ${rows.map((r) => `${name(r.from)} → ${name(r.to)} ${formatMoney(r.amountMinor, e.currency)}`).join(', ')}`,
      before: e,
    });
  });
  emitChange('expenses');
  emitChange('settlements');
  return rows.map((r) => r.id);
}

/** Undo markExpenseAsDeposit: the expense comes back and all of its deposit payments go. */
export function changeDepositBackToExpense(db: AppDB, expenseId: string) {
  const me = getSelfPersonId(db);
  const e = getExpense(db, expenseId);
  if (!e) throw new Error('Expense not found');
  db.transaction((tx) => {
    tx.update(settlements)
      .set({ deletedAt: nowIso(), updatedAt: nowIso(), dirty: 1, rev: sql`${settlements.rev} + 1` })
      .where(and(eq(settlements.sourceExpenseId, expenseId), isNull(settlements.deletedAt)))
      .run();
    tx.update(expenses)
      .set({ deletedAt: null, updatedAt: nowIso(), dirty: 1, rev: sql`${expenses.rev} + 1` })
      .where(eq(expenses.id, expenseId))
      .run();
    logActivity(tx, {
      entityType: 'expense',
      entityId: expenseId,
      groupId: e.groupId,
      action: 'restore',
      actorPersonId: me,
      summary: `Changed the deposit “${e.description}” back to an expense · ${formatMoney(e.amountMinor, e.currency)}`,
    });
  });
  emitChange('expenses');
  emitChange('settlements');
}
