/**
 * Upload receipts that exist only on this phone. Runs after a successful sync
 * push (SyncHooks.afterPush), so the expense row already exists on the server
 * and the Storage policy's group-membership check can pass.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { emitChange } from '../../db/events';
import type { AppDB } from '../../db/types';
import { RECEIPT_BUCKET } from './paths';
import { markReceiptUploaded, pendingReceipts } from './repo';
import { keepAsCache, readReceiptBytes } from './storage';

export async function uploadPendingReceipts(db: AppDB, client: SupabaseClient, userId: string): Promise<{ uploaded: number; failed: number }> {
  let uploaded = 0;
  let failed = 0;
  for (const r of pendingReceipts(db, userId)) {
    try {
      const bytes = await readReceiptBytes(r.localUri);
      const { error } = await client.storage.from(RECEIPT_BUCKET).upload(r.path, bytes, { contentType: 'image/jpeg', upsert: true });
      if (error) throw error;
      if (markReceiptUploaded(db, r.expenseId, r.localUri, r.path)) {
        uploaded++;
        // Keep the photo on the phone under the expense's id so it opens offline.
        await keepAsCache(r.localUri, r.expenseId).catch(() => undefined);
      }
    } catch (e) {
      // One bad file (deleted, unreadable, offline) must not block the others; retried next sync.
      failed++;
      console.warn('[receipts] upload failed', r.expenseId, e);
    }
  }
  if (uploaded) emitChange('expenses');
  return { uploaded, failed };
}

/** A short-lived URL to show an uploaded receipt (members only, enforced by Storage RLS). */
export async function signedReceiptUrl(client: SupabaseClient, path: string): Promise<string | null> {
  const { data, error } = await client.storage.from(RECEIPT_BUCKET).createSignedUrl(path, 60 * 60);
  return error ? null : data.signedUrl;
}
