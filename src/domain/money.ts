/**
 * Money primitives. All amounts are integers in the currency's minor unit
 * (paise for INR, cents for USD). Floats never represent money.
 */

export type CurrencyCode = string; // ISO-4217, e.g. "INR"

/** Minor-unit exponents that differ from the default of 2. */
const EXPONENT_OVERRIDES: Record<string, number> = {
  JPY: 0, KRW: 0, VND: 0, CLP: 0, ISK: 0, UGX: 0, XAF: 0, XOF: 0,
  BHD: 3, KWD: 3, OMR: 3, JOD: 3, TND: 3, IQD: 3, LYD: 3,
};

/** Offered in pickers. Names/symbols live in domain/currencies.ts (a test keeps the two in step). */
export const SUPPORTED_CURRENCIES: CurrencyCode[] = [
  'INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'THB', 'JPY', 'AUD', 'CAD', 'LKR', 'NPR', 'IDR', 'MYR',
  'CHF', 'CNY', 'HKD', 'NZD', 'SAR', 'QAR', 'KWD', 'BHD', 'OMR', 'PHP', 'VND', 'KRW', 'ZAR', 'TRY', 'SEK', 'NOK', 'DKK', 'BDT',
];

export function currencyExponent(currency: CurrencyCode): number {
  return EXPONENT_OVERRIDES[currency] ?? 2;
}

/**
 * Parse user input ("1,23,456.50", "₹ 450", ".5") into minor units.
 * Returns null for invalid input or more decimals than the currency allows.
 * Uses string arithmetic, so "0.1 + 0.2" float bugs cannot happen.
 */
export function parseAmountToMinor(input: string, currency: CurrencyCode): number | null {
  const cleaned = input.replace(/[\s,₹$€£]/g, '');
  if (!/^\d*(\.\d*)?$/.test(cleaned) || cleaned === '' || cleaned === '.') return null;
  const exp = currencyExponent(currency);
  const [intPart = '', fracPart = ''] = cleaned.split('.');
  if (fracPart.length > exp) return null;
  const minorStr = (intPart || '0') + fracPart.padEnd(exp, '0');
  const value = Number(minorStr);
  if (!Number.isSafeInteger(value)) return null;
  return value;
}

/** "45000" paise -> "450.00" (no grouping). Used for UPI links and CSV export. */
export function minorToDecimalString(minor: number, currency: CurrencyCode): string {
  const exp = currencyExponent(currency);
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor).toString().padStart(exp + 1, '0');
  if (exp === 0) return sign + abs;
  return `${sign}${abs.slice(0, -exp)}.${abs.slice(-exp)}`;
}

const formatterCache = new Map<string, Intl.NumberFormat>();

/** Locale-aware display: formatMoney(12345650, 'INR') -> "₹1,23,456.50". */
export function formatMoney(
  minor: number,
  currency: CurrencyCode,
  opts: { locale?: string; compact?: boolean; showSign?: boolean } = {},
): string {
  const locale = opts.locale ?? (currency === 'INR' ? 'en-IN' : 'en-US');
  const exp = currencyExponent(currency);
  const key = `${locale}|${currency}|${opts.compact ? 1 : 0}|${opts.showSign ? 1 : 0}`;
  let fmt = formatterCache.get(key);
  if (!fmt) {
    try {
      fmt = new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        minimumFractionDigits: opts.compact ? 0 : exp,
        maximumFractionDigits: opts.compact ? 0 : exp,
        ...(opts.showSign ? { signDisplay: 'exceptZero' as const } : {}),
      });
      formatterCache.set(key, fmt);
    } catch {
      // Some JS engines ship a partial Intl (e.g. a currency or option they can't format).
      return formatMoneyFallback(minor, currency, exp, opts);
    }
  }
  return fmt.format(minor / 10 ** exp);
}

const SYMBOLS: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£', JPY: '¥', AED: 'AED ', SGD: 'S$', AUD: 'A$', CAD: 'C$' };

/** Intl-free formatting: Indian digit grouping for INR, thousands grouping otherwise. */
export function formatMoneyFallback(minor: number, currency: string, exp: number, opts: { compact?: boolean; showSign?: boolean } = {}): string {
  const neg = minor < 0;
  const abs = Math.abs(minor);
  const decimals = opts.compact ? 0 : exp;
  const value = abs / 10 ** exp;
  const [int, frac] = value.toFixed(decimals).split('.');
  let grouped: string;
  if (currency === 'INR' && int.length > 3) {
    const head = int.slice(0, -3);
    grouped = `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${int.slice(-3)}`;
  } else grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const sign = neg ? '-' : opts.showSign && minor > 0 ? '+' : '';
  return `${sign}${SYMBOLS[currency] ?? `${currency} `}${grouped}${frac ? `.${frac}` : ''}`;
}

/**
 * Split an integer `total` into parts proportional to `weights` using the
 * largest-remainder (Hamilton) method. Guarantees sum(parts) === total.
 * Ties are broken by lower index, so callers control fairness by ordering.
 * BigInt is used internally so total * weight can't overflow 2^53.
 *
 * O(n log n) for the sort of remainders.
 */
export function allocate(total: number, weights: number[]): number[] {
  if (!Number.isSafeInteger(total)) throw new Error('allocate: total must be a safe integer');
  if (weights.length === 0) throw new Error('allocate: no weights');
  if (weights.some((w) => !Number.isSafeInteger(w) || w < 0)) {
    throw new Error('allocate: weights must be non-negative integers');
  }
  const sign = total < 0 ? -1n : 1n;
  const T = BigInt(Math.abs(total));
  const W = weights.map(BigInt);
  const sumW = W.reduce((a, b) => a + b, 0n);
  if (sumW === 0n) throw new Error('allocate: weights sum to zero');

  const floors = W.map((w) => (T * w) / sumW);
  const remainders = W.map((w, i) => ({ i, r: (T * w) % sumW }));
  let leftover = T - floors.reduce((a, b) => a + b, 0n);
  remainders.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (let k = 0; leftover > 0n; k++, leftover--) floors[remainders[k].i] += 1n;
  return floors.map((f) => Number(f * sign));
}

export function sum(values: number[]): number {
  let s = 0;
  for (const v of values) s += v;
  return s;
}
