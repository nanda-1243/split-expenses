/**
 * UUIDv7 (RFC 9562): 48-bit unix-ms timestamp + random bits.
 * Time-ordered, so IDs created offline on many devices never collide and still
 * index well (B-tree locality) in SQLite and Postgres.
 */

type RandomFill = (bytes: Uint8Array) => Uint8Array;

let fillRandom: RandomFill = (bytes) => {
  const c = (globalThis as { crypto?: { getRandomValues?: (b: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) return c.getRandomValues(bytes);
  throw new Error('No crypto.getRandomValues available; call setRandomSource() at startup');
};

/** Allows the RN entry point to inject expo-crypto without importing it here. */
export function setRandomSource(fn: RandomFill) {
  fillRandom = fn;
}

let lastMs = 0;
let seq = 0;

export function uuidv7(now: number = Date.now()): string {
  const bytes = fillRandom(new Uint8Array(16));
  // Monotonic within the same millisecond: bump a 12-bit counter in rand_a.
  if (now === lastMs) seq = (seq + 1) & 0xfff;
  else {
    lastMs = now;
    // Random 11-bit start leaves headroom so the 12-bit counter doesn't wrap.
    seq = ((bytes[6] & 0x07) << 8) | bytes[7];
  }
  const ms = BigInt(now);
  for (let i = 0; i < 6; i++) bytes[i] = Number((ms >> BigInt(8 * (5 - i))) & 0xffn);
  bytes[6] = 0x70 | ((seq >> 8) & 0x0f);
  bytes[7] = seq & 0xff;
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant 10xx
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
