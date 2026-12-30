/**
 * The dragged order of a group's expenses (shared with the group), and which sort this phone shows
 * (its own). Neither ever writes to an expense, a payment, a share or a balance.
 */
import { eq, sql } from 'drizzle-orm';
import type { SortBy } from '../../domain/expenseOrder';
import { nowIso } from '../../lib/dates';
import { emitChange } from '../events';
import { expenseOrders, settings } from '../schema';
import type { AppDB } from '../types';
import { getSelfPersonId, getSetting, logActivity, setSetting, type DbOrTx } from './common';

/** The server refuses longer ones (supabase/migrations/*_expense_orders.sql). */
export const MAX_ORDERED = 5000;

/** The ids in the saved order, or null when the group has none. */
export function getExpenseOrder(db: DbOrTx, groupId: string): string[] | null {
  const row = db.select().from(expenseOrders).where(eq(expenseOrders.id, groupId)).get();
  if (!row || row.deletedAt) return null;
  try {
    const ids: unknown = JSON.parse(row.entryIds);
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : null;
  } catch {
    return null;
  }
}

/** Save the dragged order for everyone in the group, and show it on this phone. */
export function saveExpenseOrder(db: AppDB, groupId: string, ids: readonly string[]) {
  const before = getExpenseOrder(db, groupId);
  const next = [...new Set(ids)].slice(0, MAX_ORDERED);
  if (JSON.stringify(next) !== JSON.stringify(before)) write(db, groupId, next, before ? 'Changed the order of the expenses' : 'Put the expenses in a custom order');
  setSortChoice(db, groupId, 'custom');
}

/** Everyone goes back to sorting by date (or to the sort they picked themselves). */
export function removeExpenseOrder(db: AppDB, groupId: string) {
  if (!getExpenseOrder(db, groupId)) return;
  write(db, groupId, null, 'Removed the custom order of the expenses');
}

function write(db: AppDB, groupId: string, ids: string[] | null, summary: string) {
  const now = nowIso();
  db.transaction((tx) => {
    const row = { entryIds: JSON.stringify(ids ?? []), deletedAt: ids ? null : now, updatedAt: now, dirty: 1 };
    tx.insert(expenseOrders)
      .values({ id: groupId, ...row })
      .onConflictDoUpdate({ target: expenseOrders.id, set: { ...row, rev: sql`${expenseOrders.rev} + 1` } })
      .run();
    // Its own entity id: a notification merges changes per entity, and this must not hide a rename.
    logActivity(tx, { entityType: 'group', entityId: `${groupId}:order`, groupId, action: 'update', actorPersonId: getSelfPersonId(tx), summary });
  });
  emitChange('expense_orders');
}

const sortKey = (groupId: string) => `sort:${groupId}`;

/** What this phone shows for the group. Until someone picks a sort here: the saved order if there is one, else newest first. */
export function getSortChoice(db: DbOrTx, groupId: string): SortBy {
  const picked = getSetting(db, sortKey(groupId));
  if (picked === 'newest' || picked === 'oldest' || picked === 'amount') return picked;
  return getExpenseOrder(db, groupId) ? 'custom' : 'newest';
}

export function setSortChoice(db: AppDB, groupId: string, by: SortBy) {
  // The default is stored as "nothing picked", so a phone that never chose shows a friend's saved order.
  const isDefault = by === 'custom' || (by === 'newest' && !getExpenseOrder(db, groupId));
  if (isDefault) db.delete(settings).where(eq(settings.key, sortKey(groupId))).run();
  else setSetting(db, sortKey(groupId), by);
  emitChange('settings');
}
