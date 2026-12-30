/**
 * What build 31 does with a group's custom order. Later builds have no such option and ignore the row, but
 * they carry it along in sync, and friends on build 31 may still save one.
 */
import { eq, sql } from 'drizzle-orm';
import { getSelfPersonId, logActivity, touched } from '../../src/db/repo/common';
import { expenseOrders } from '../../src/db/schema';
import type { AppDB } from '../../src/db/types';

/** null: the order is removed. */
export function saveOrder(db: AppDB, groupId: string, ids: string[] | null) {
  const row = { ...touched(), entryIds: JSON.stringify(ids ?? []), deletedAt: ids ? null : new Date().toISOString() };
  db.insert(expenseOrders)
    .values({ id: groupId, ...row })
    .onConflictDoUpdate({ target: expenseOrders.id, set: { ...row, rev: sql`${expenseOrders.rev} + 1` } })
    .run();
  logActivity(db, { entityType: 'group', entityId: `${groupId}:order`, groupId, action: 'update', actorPersonId: getSelfPersonId(db), summary: 'Changed the order of the expenses' });
}

export function savedOrder(db: AppDB, groupId: string): string[] | null {
  const row = db.select().from(expenseOrders).where(eq(expenseOrders.id, groupId)).get();
  return row && !row.deletedAt ? JSON.parse(row.entryIds) : null;
}
