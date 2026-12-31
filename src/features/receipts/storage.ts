/**
 * Receipt files on the phone: capture → resize (≤1280 px, JPEG 0.6) → keep under
 * <documents>/receipts/. Uploaded receipts keep a local copy named after the
 * expense, so they still open offline.
 */
import { File, Paths } from 'expo-file-system';
import { keepShrunk, photoFolder } from '../../lib/photos';
import { RECEIPT_JPEG_QUALITY, resizeFor } from './paths';

export const RECEIPT_FOLDER = 'receipts';

/** Shrink a picked photo and store it in the app's receipts folder. Returns its file URI. */
export async function processReceipt(sourceUri: string, width: number, height: number): Promise<string> {
  return (await keepShrunk(sourceUri, RECEIPT_FOLDER, resizeFor(width, height), RECEIPT_JPEG_QUALITY)).uri;
}

/** Local copy of an uploaded receipt (written after upload), if present. */
export function cachedReceiptFor(expenseId: string): string | null {
  const f = new File(Paths.document, RECEIPT_FOLDER, `${expenseId}.jpg`);
  return f.exists ? f.uri : null;
}

/** Rename a pending receipt to its expense-id name so it stays viewable after upload. */
export async function keepAsCache(localUri: string, expenseId: string): Promise<void> {
  const src = new File(localUri);
  const dest = new File(photoFolder(RECEIPT_FOLDER), `${expenseId}.jpg`);
  if (src.uri === dest.uri || !src.exists) return;
  if (dest.exists) dest.delete();
  await src.move(dest);
}

export async function readReceiptBytes(localUri: string): Promise<ArrayBuffer> {
  return new File(localUri).arrayBuffer();
}
