import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { formatMoney } from '../../domain/money';
import {
  computeSplits,
  validatePayers,
  type PayerError,
  type PayerInput,
  type Result,
  type SplitError,
  type SplitInput,
  type SplitType,
} from '../../domain/splits';
import { isClock } from '../../domain/clock';
import { nowIso } from '../../lib/dates';
import { uuidv7 } from '../../lib/id';
import { emitChange } from '../events';
import { categories, expensePayers, expenseSplits, expenses, groupMembers, groups, people, type Expense, type Person } from '../schema';
import type { AppDB } from '../types';
import { getSelfPersonId, logActivity, type DbOrTx } from './common';
import { getBaseCurrency, resolveFxFactor } from './fx';

export interface ExpenseDraft {
  id?: string; // present => edit
  /**
   * Create (not edit) with this id. Used for recurring occurrences, whose id is derived from
   * (rule, date) so two devices of the same user converge on ONE expense after sync.
   */
  newId?: string;
  groupId: string | null; // null => personal expense
  description: string;
  merchant?: string | null;
  notes?: string | null;
  categoryId: string;
  currency: string;
  /** Always positive, like every amount in a draft; `discount` decides the stored sign. */
  amountMinor: number;
  /** A discount or refund: `payers` got the money back, and the split lowers each person's cost. */
  discount?: boolean;
  spentOn: string; // YYYY-MM-DD
  /** Time of day 'HH:MM'; null = none. Omit on edit to keep the current one. */
  spentTime?: string | null;
  payers: PayerInput[];
  splitType: SplitType;
  splitInputs: SplitInput[];
  /** Set when created by (or linked to) a recurring rule. Omit on edit to keep the current link. */
  recurringRuleId?: string | null;
  /** Local file URI or sb://receipts/<path>. Omit on edit to keep the current receipt; null removes it. */
  receiptUri?: string | null;
  /**
   * fx_rate_to_base snapshot: base-currency MINOR units per one minor unit of `currency`
   * (see domain/fx.ts). Omit to use 1 for the base currency, else the cached/last known rate;
   * omit on edit to keep the saved snapshot (re-resolved only if the currency changes).
   */
  fxRateToBase?: number;
}

export interface ExpenseDetail extends Expense {
  payers: { personId: string; amountMinor: number }[];
  splits: { personId: string; amountMinor: number; inputValue: number | null }[];
}

export type SaveError =
  | SplitError
  | PayerError
  | { code: 'NOT_FOUND' }
  | { code: 'EMPTY_DESCRIPTION' }
  | { code: 'PERSONAL_WITH_OTHERS' }
  | { code: 'BAD_TIME' }
  /** Foreign currency with no rate supplied and none ever known: the editor asks for one. */
  | { code: 'NO_FX_RATE' };

/**
 * Create or edit an expense as one atomic aggregate:
 *   expense row + payers[] + splits[] + activity_log entry.
 * Editing replaces the child rows wholesale and bumps `rev`; the previous
 * version is preserved in activity_log.before_json (audit + undo).
 * Edits to expenses that predate a settlement are allowed: balances are
 * derived, so the group simply shows the new outstanding amount.
 */
export function saveExpense(db: AppDB, draft: ExpenseDraft): Result<{ id: string }, SaveError> {
  const me = getSelfPersonId(db);
  const description = draft.description.trim();
  if (!description) return { ok: false, error: { code: 'EMPTY_DESCRIPTION' } };

  if (draft.groupId === null) {
    const everyone = [...draft.payers.map((p) => p.personId), ...draft.splitInputs.map((s) => s.personId)];
    if (everyone.some((id) => id !== me)) return { ok: false, error: { code: 'PERSONAL_WITH_OTHERS' } };
  }

  const payers = validatePayers(draft.amountMinor, draft.payers);
  if (!payers.ok) return payers;
  const splits = computeSplits(draft.amountMinor, draft.splitType, draft.splitInputs);
  if (!splits.ok) return splits;
  const inputById = new Map(draft.splitInputs.map((s) => [s.personId, s.value ?? null]));

  if (draft.spentTime && !isClock(draft.spentTime)) return { ok: false, error: { code: 'BAD_TIME' } };

  const sign = draft.discount ? -1 : 1;
  const signed = (v: number) => (v === 0 ? 0 : v * sign);

  const isEdit = !!draft.id;
  const id = draft.id ?? draft.newId ?? uuidv7();
  const before = isEdit ? getExpense(db, id) : undefined;
  if (isEdit && !before) return { ok: false, error: { code: 'NOT_FOUND' } };

  // Exchange-rate snapshot (analytics convert with it forever, never with today's rate).
  let fx: { fxRateToBase: number; baseCurrency?: string } | null = null;
  if (draft.fxRateToBase !== undefined) {
    if (!(draft.fxRateToBase > 0) || !Number.isFinite(draft.fxRateToBase)) return { ok: false, error: { code: 'NO_FX_RATE' } };
    fx = { fxRateToBase: draft.fxRateToBase };
  } else if (!before || before.currency !== draft.currency) {
    const factor = resolveFxFactor(db, draft.currency, draft.spentOn);
    if (factor === null) return { ok: false, error: { code: 'NO_FX_RATE' } };
    fx = { fxRateToBase: factor };
  }
  if (fx && !before) fx.baseCurrency = getBaseCurrency(db);

  const row = {
    ...(fx ?? {}),
    groupId: draft.groupId,
    description,
    merchant: draft.merchant?.trim() || null,
    notes: draft.notes?.trim() || null,
    categoryId: draft.categoryId,
    amountMinor: signed(draft.amountMinor),
    currency: draft.currency,
    spentOn: draft.spentOn,
    // On an edit, '' tells the server to drop the time it has (see schema.ts).
    ...(draft.spentTime !== undefined ? { spentTime: draft.spentTime ?? (isEdit ? '' : null) } : {}),
    splitType: draft.splitType,
    ...(draft.recurringRuleId !== undefined ? { recurringRuleId: draft.recurringRuleId } : {}),
    ...(draft.receiptUri !== undefined ? { receiptUri: draft.receiptUri } : {}),
  };

  db.transaction((tx) => {
    if (isEdit) {
      tx.update(expenses)
        .set({ ...row, updatedAt: nowIso(), dirty: 1, rev: sql`${expenses.rev} + 1` })
        .where(eq(expenses.id, id))
        .run();
      tx.delete(expensePayers).where(eq(expensePayers.expenseId, id)).run();
      tx.delete(expenseSplits).where(eq(expenseSplits.expenseId, id)).run();
    } else {
      tx.insert(expenses).values({ id, ...row, createdBy: me }).run();
    }
    for (const p of payers.value) {
      tx.insert(expensePayers).values({ id: uuidv7(), expenseId: id, personId: p.personId, amountMinor: signed(p.amountMinor) }).run();
    }
    for (const s of splits.value) {
      tx.insert(expenseSplits)
        .values({ id: uuidv7(), expenseId: id, personId: s.personId, amountMinor: signed(s.amountMinor), inputValue: inputById.get(s.personId) ?? null })
        .run();
    }
    const after = getExpense(tx, id);
    logActivity(tx, {
      entityType: 'expense',
      entityId: id,
      groupId: draft.groupId,
      action: isEdit ? 'update' : 'create',
      actorPersonId: me,
      summary: `${isEdit ? 'Edited' : 'Added'} ${draft.discount ? 'discount ' : ''}“${description}” · ${formatMoney(draft.amountMinor, draft.currency)}`,
      before,
      after,
    });
  });
  emitChange('expenses');
  return { ok: true, value: { id } };
}

export function deleteExpense(db: AppDB, id: string) {
  setDeleted(db, id, true);
}
export function restoreExpense(db: AppDB, id: string) {
  setDeleted(db, id, false);
}

function setDeleted(db: AppDB, id: string, deleted: boolean) {
  const me = getSelfPersonId(db);
  const before = getExpense(db, id);
  if (!before) throw new Error('Expense not found');
  db.transaction((tx) => {
    tx.update(expenses)
      .set({ deletedAt: deleted ? nowIso() : null, updatedAt: nowIso(), dirty: 1, rev: sql`${expenses.rev} + 1` })
      .where(eq(expenses.id, id))
      .run();
    logActivity(tx, {
      entityType: 'expense',
      entityId: id,
      groupId: before.groupId,
      action: deleted ? 'delete' : 'restore',
      actorPersonId: me,
      summary: `${deleted ? 'Deleted' : 'Restored'} “${before.description}” · ${formatMoney(before.amountMinor, before.currency)}`,
      before,
    });
  });
  emitChange('expenses');
}

export function getExpense(db: DbOrTx, id: string): ExpenseDetail | undefined {
  const e = db.select().from(expenses).where(eq(expenses.id, id)).get();
  if (!e) return undefined;
  const payers = db
    .select({ personId: expensePayers.personId, amountMinor: expensePayers.amountMinor })
    .from(expensePayers)
    .where(eq(expensePayers.expenseId, id))
    .all();
  const splits = db
    .select({ personId: expenseSplits.personId, amountMinor: expenseSplits.amountMinor, inputValue: expenseSplits.inputValue })
    .from(expenseSplits)
    .where(eq(expenseSplits.expenseId, id))
    .all();
  return { ...e, spentTime: e.spentTime || null, payers, splits };
}

export interface ExpenseListItem {
  id: string;
  groupId: string | null;
  groupName: string | null;
  description: string;
  amountMinor: number;
  currency: string;
  spentOn: string;
  createdAt: string;
  fxRateToBase: number;
  spentTime: string | null;
  categoryIcon: string;
  categoryColor: string;
  /** What I paid minus my share: + I lent, - I borrowed. */
  myNetMinor: number;
  myShareMinor: number;
  payerIds: string[];
}

/**
 * Newest first. Within a day: expenses with a time, latest first, then the ones without a time in the
 * order they were added (newest first).
 */
const NEWEST_FIRST = [desc(expenses.spentOn), desc(sql`COALESCE(${expenses.spentTime}, '')`), desc(expenses.createdAt)];

/** Expense list for a group (or personal = null, or all = undefined), newest first; of one currency or day if asked. */
export function listExpenses(
  db: AppDB,
  me: string,
  opts: { groupId?: string | null; currency?: string; spentOn?: string; limit?: number } = {},
): ExpenseListItem[] {
  const conds = [isNull(expenses.deletedAt)];
  if (opts.groupId === null) conds.push(isNull(expenses.groupId));
  else if (opts.groupId !== undefined) conds.push(eq(expenses.groupId, opts.groupId));
  if (opts.currency !== undefined) conds.push(eq(expenses.currency, opts.currency));
  if (opts.spentOn !== undefined) conds.push(eq(expenses.spentOn, opts.spentOn));

  const rows = db
    .select({
      id: expenses.id,
      groupId: expenses.groupId,
      groupName: groups.name,
      description: expenses.description,
      amountMinor: expenses.amountMinor,
      currency: expenses.currency,
      spentOn: expenses.spentOn,
      createdAt: expenses.createdAt,
      fxRateToBase: expenses.fxRateToBase,
      spentTime: expenses.spentTime,
      categoryIcon: categories.icon,
      categoryColor: categories.color,
    })
    .from(expenses)
    .innerJoin(categories, eq(categories.id, expenses.categoryId))
    .leftJoin(groups, eq(groups.id, expenses.groupId))
    .where(and(...conds))
    .orderBy(...NEWEST_FIRST)
    .limit(opts.limit ?? 500)
    .all();
  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.id);
  const paid = new Map<string, number>();
  const payerIds = new Map<string, string[]>();
  for (const p of db.select().from(expensePayers).where(inArray(expensePayers.expenseId, ids)).all()) {
    if (p.personId === me) paid.set(p.expenseId, p.amountMinor);
    payerIds.set(p.expenseId, [...(payerIds.get(p.expenseId) ?? []), p.personId]);
  }
  const share = new Map<string, number>();
  for (const s of db
    .select()
    .from(expenseSplits)
    .where(and(inArray(expenseSplits.expenseId, ids), eq(expenseSplits.personId, me)))
    .all()) {
    share.set(s.expenseId, s.amountMinor);
  }
  return rows.map((r) => ({
    ...r,
    spentTime: r.spentTime || null,
    myShareMinor: share.get(r.id) ?? 0,
    myNetMinor: (paid.get(r.id) ?? 0) - (share.get(r.id) ?? 0),
    payerIds: payerIds.get(r.id) ?? [],
  }));
}

/**
 * People the expense editor offers for a group: the current members, plus,
 * when editing an existing expense of that group, anyone already on its
 * payers/splits who has since left (so editing never silently drops them).
 * `formerIds` marks the latter for labelling.
 */
export function editorPeople(db: AppDB, groupId: string, editingExpenseId?: string): { members: Person[]; formerIds: Set<string> } {
  const current = db
    .select({ p: people })
    .from(groupMembers)
    .innerJoin(people, eq(people.id, groupMembers.personId))
    .where(and(eq(groupMembers.groupId, groupId), isNull(groupMembers.deletedAt)))
    .orderBy(asc(people.displayName))
    .all()
    .map((r) => r.p);
  const e = editingExpenseId ? getExpense(db, editingExpenseId) : undefined;
  if (!e || e.groupId !== groupId) return { members: current, formerIds: new Set() };
  const have = new Set(current.map((m) => m.id));
  const missing = [...new Set([...e.payers, ...e.splits].map((x) => x.personId))].filter((id) => !have.has(id));
  const former = missing.length ? db.select().from(people).where(inArray(people.id, missing)).orderBy(asc(people.displayName)).all() : [];
  return { members: [...current, ...former], formerIds: new Set(former.map((p) => p.id)) };
}
