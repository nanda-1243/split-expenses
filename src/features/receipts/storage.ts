/**
 * Receipt files on the phone: capture → resize (≤1280 px, JPEG 0.6) → keep under
 * <documents>/receipts/. Uploaded receipts keep a local copy named after the
 * expense, so they still open offline.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { uuidv7 } from '../../lib/id';
import { RECEIPT_JPEG_QUALITY, resizeFor } from './paths';

function receiptsDir(): Directory {
  const dir = new Directory(Paths.document, 'receipts');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** Shrink a picked photo and store it in the app's receipts folder. Returns its file URI. */
export async function processReceipt(sourceUri: string, width: number, height: number): Promise<string> {
  const ctx = ImageManipulator.manipulate(sourceUri);
  const size = resizeFor(width, height);
  if (size) ctx.resize(size);
  const image = await ctx.renderAsync();
  const saved = await image.saveAsync({ compress: RECEIPT_JPEG_QUALITY, format: SaveFormat.JPEG });
  const dest = new File(receiptsDir(), `${uuidv7()}.jpg`);
  await new File(saved.uri).move(dest);
  return dest.uri;
}

/** Local copy of an uploaded receipt (written after upload), if present. */
export function cachedReceiptFor(expenseId: string): string | null {
  const f = new File(Paths.document, 'receipts', `${expenseId}.jpg`);
  return f.exists ? f.uri : null;
}

/** Rename a pending receipt to its expense-id name so it stays viewable after upload. */
export async function keepAsCache(localUri: string, expenseId: string): Promise<void> {
  const src = new File(localUri);
  const dest = new File(receiptsDir(), `${expenseId}.jpg`);
  if (src.uri === dest.uri || !src.exists) return;
  if (dest.exists) dest.delete();
  await src.move(dest);
}

export async function readReceiptBytes(localUri: string): Promise<ArrayBuffer> {
  return new File(localUri).arrayBuffer();
}
