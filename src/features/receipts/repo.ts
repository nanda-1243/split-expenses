/** Receipt bookkeeping in SQLite (no native imports, unit-tested). */
import { and, eq, isNull, sql } from 'drizzle-orm';
import { expenses } from '../../db/schema';
import type { AppDB } from '../../db/types';
import { nowIso } from '../../lib/dates';
import { isLocalReceipt, receiptStoragePath, toStorageUri } from './paths';

export interface PendingReceipt {
  expenseId: string;
  groupId: string | null;
  localUri: string;
  path: string;
}

/** Live expenses whose receipt is still only on this phone, with their bucket path for `userId`. */
export function pendingReceipts(db: AppDB, userId: string): PendingReceipt[] {
  return db
    .select({ id: expenses.id, groupId: expenses.groupId, uri: expenses.receiptUri })
    .from(expenses)
    .where(and(isNull(expenses.deletedAt), sql`${expenses.receiptUri} IS NOT NULL`))
    .all()
    .filter((r) => isLocalReceipt(r.uri))
    .map((r) => ({ expenseId: r.id, groupId: r.groupId, localUri: r.uri!, path: receiptStoragePath(r.groupId, r.id, userId) }));
}

/**
 * Point the expense at its uploaded copy and mark it for push. Only applies if the
 * receipt wasn't changed meanwhile (the user may have replaced or removed it while
 * the upload ran). Bumps rev so the server's LWW accepts the new receipt_path.
 */
export function markReceiptUploaded(db: AppDB, expenseId: string, localUri: string, path: string): boolean {
  const res = db
    .update(expenses)
    .set({ receiptUri: toStorageUri(path), updatedAt: nowIso(), dirty: 1, rev: sql`${expenses.rev} + 1` })
    .where(and(eq(expenses.id, expenseId), eq(expenses.receiptUri, localUri)))
    .run() as unknown as { changes?: number; rowsAffected?: number };
  return (res.changes ?? res.rowsAffected ?? 0) > 0;
}
