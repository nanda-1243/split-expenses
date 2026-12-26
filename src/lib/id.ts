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

/**
 * The same UUID for the same text on every device (RFC 9562 version 8). For rows that two phones
 * may create independently and that must merge into one when they sync. Not cryptographic.
 */
export function derivedUuid(text: string): string {
  const h = [0x9e3779b9, 0x243f6a88, 0xb7e15162, 0xdeadbeef];
  const k = [0x85ebca6b, 0xc2b2ae35, 0x27d4eb2f, 0x165667b1];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    for (let j = 0; j < 4; j++) h[j] = Math.imul(h[j] ^ c ^ (h[(j + 1) & 3] >>> 15), k[j]);
  }
  for (let r = 0; r < 8; r++) for (let j = 0; j < 4; j++) h[j] = Math.imul(h[j] ^ (h[j] >>> 16) ^ h[(j + 3) & 3], k[j]);
  const hex = h.map((x) => ((x ^ (x >>> 16)) >>> 0).toString(16).padStart(8, '0')).join('');
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20)}`;
}
