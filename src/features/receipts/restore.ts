/** After the account is deleted the server copies are gone: point expenses back at this phone's own photos. */
import { and, eq, like } from 'drizzle-orm';
import { expenses } from '../../db/schema';
import type { AppDB } from '../../db/types';
import { toStorageUri } from './paths';
import { cachedReceiptFor } from './storage';

export function restoreLocalReceipts(db: AppDB): void {
  const rows = db.select({ id: expenses.id, uri: expenses.receiptUri }).from(expenses).where(like(expenses.receiptUri, `${toStorageUri('')}%`)).all();
  for (const r of rows) {
    let local: string | null = null;
    try {
      local = cachedReceiptFor(r.id);
    } catch {
      // No file access (web): the photo existed only on the server.
    }
    db.update(expenses).set({ receiptUri: local }).where(and(eq(expenses.id, r.id), eq(expenses.receiptUri, r.uri!))).run();
  }
}
