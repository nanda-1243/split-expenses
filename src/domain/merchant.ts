/**
 * Merchant normalisation, so "SWIGGY", "Swiggy Ltd", "swiggy@icici",
 * "UPI-SWIGGY-434512345678" and "Swiggy India Pvt. Ltd." all learn and look up
 * under one key: "swiggy". Pure and deterministic.
 */

/** Legal/corporate and filler words that never identify a merchant. */
const NOISE_WORDS = new Set([
  'pvt', 'private', 'ltd', 'limited', 'llp', 'inc', 'corp', 'corporation', 'co', 'company', 'india', 'in',
  'technologies', 'technology', 'tech', 'services', 'service', 'solutions', 'retail', 'internet', 'online', 'enterprises',
  'the', 'and', 'upi', 'imps', 'neft', 'rtgs', 'pos', 'ecom', 'payment', 'payments', 'txn', 'ref', 'to', 'at', 'for', 'via',
]);

/** Bank/VPA handle suffixes ("@okicici", "@ybl", "@paytm"…) are noise; the part before @ is the payee. */
const VPA_RE = /([a-z0-9._-]+)@[a-z][a-z0-9.-]*/gi;

export function normalizeMerchant(text: string | null | undefined): string {
  if (!text) return '';
  let s = text.normalize('NFKC').toLowerCase();
  // name@bank → name, then dots/underscores inside handles become spaces ("swiggy.food@icici" → "swiggy food").
  s = s.replace(VPA_RE, (_m, user: string) => ` ${user} `);
  s = s.replace(/[._/\\|:;,#*()[\]{}<>"'`~!?+=^%$&-]+/g, ' ');
  const words = s
    .split(/\s+/)
    .filter(Boolean)
    // Reference numbers, amounts, phone numbers and mixed digit codes ("434512345678", "x1234", "s1aw0001").
    .filter((w) => !/\d/.test(w))
    .filter((w) => !NOISE_WORDS.has(w))
    .filter((w) => w.length > 1);
  return words.join(' ').trim();
}

/**
 * Lookup keys for free text, longest first: "swiggy dinner with team" →
 * ["swiggy dinner with team", "swiggy dinner with", "swiggy dinner", "swiggy"].
 * A learned merchant usually leads what people type, so prefixes catch
 * "Swiggy dinner" when history knows "Swiggy". Capped at 4 words.
 */
export function merchantKeys(text: string | null | undefined, maxWords = 4): string[] {
  const words = normalizeMerchant(text).split(' ').filter(Boolean).slice(0, maxWords);
  const keys: string[] = [];
  for (let n = words.length; n >= 1; n--) keys.push(words.slice(0, n).join(' '));
  return keys;
}
