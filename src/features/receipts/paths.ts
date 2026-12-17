/**
 * Receipt locations, pure helpers (no native imports, unit-tested).
 *
 * expenses.receipt_uri holds either:
 *   - a local file URI (file://…/receipts/<name>.jpg), meaning not uploaded yet; or
 *   - sb://receipts/<path>, meaning stored in Supabase Storage (bucket "receipts"),
 *     where <path> is the server's receipt_path (docs/07-sync-protocol.md).
 */

export const RECEIPT_BUCKET = 'receipts';
export const RECEIPT_MAX_EDGE = 1280;
export const RECEIPT_JPEG_QUALITY = 0.6;
const STORAGE_PREFIX = `sb://${RECEIPT_BUCKET}/`;

/**
 * Object path inside the bucket (must match supabase/migrations/*_storage.sql):
 * group receipts live under the group id (members may read), personal ones under
 * personal-<auth uid> (owner only).
 */
export function receiptStoragePath(groupId: string | null, expenseId: string, userId: string): string {
  return `${groupId ?? `personal-${userId}`}/${expenseId}.jpg`;
}

export const toStorageUri = (path: string) => `${STORAGE_PREFIX}${path}`;

/** The bucket path for an sb:// URI, or null for anything else. */
export function storagePathOf(uri: string | null | undefined): string | null {
  return uri?.startsWith(STORAGE_PREFIX) ? uri.slice(STORAGE_PREFIX.length) : null;
}

/** A receipt that exists only on this phone and still needs uploading. */
export function isLocalReceipt(uri: string | null | undefined): uri is string {
  return !!uri && !uri.startsWith(STORAGE_PREFIX) && /^(file|content|ph|blob):/.test(uri);
}

/**
 * Resize action that caps the longer edge at `max` px and keeps the aspect ratio.
 * Returns null when the image is already small enough (no upscaling).
 */
export function resizeFor(width: number, height: number, max = RECEIPT_MAX_EDGE): { width: number } | { height: number } | null {
  if (!(width > 0) || !(height > 0)) return null;
  if (Math.max(width, height) <= max) return null;
  return width >= height ? { width: max } : { height: max };
}
