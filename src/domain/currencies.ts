/**
 * Display metadata for SUPPORTED_CURRENCIES. `ecb` marks currencies the ECB reference feed
 * (frankfurter) publishes; the others need a rate typed in by the user (shown as "manual").
 */
import { SUPPORTED_CURRENCIES, type CurrencyCode } from './money';

export interface CurrencyInfo {
  code: CurrencyCode;
  symbol: string;
  name: string;
  ecb: boolean;
}

const INFO: Record<string, Omit<CurrencyInfo, 'code'>> = {
  INR: { symbol: '₹', name: 'Indian rupee', ecb: true },
  USD: { symbol: '$', name: 'US dollar', ecb: true },
  EUR: { symbol: '€', name: 'Euro', ecb: true },
  GBP: { symbol: '£', name: 'British pound', ecb: true },
  AED: { symbol: 'AED', name: 'UAE dirham', ecb: false },
  SGD: { symbol: 'S$', name: 'Singapore dollar', ecb: true },
  THB: { symbol: '฿', name: 'Thai baht', ecb: true },
  JPY: { symbol: '¥', name: 'Japanese yen', ecb: true },
  AUD: { symbol: 'A$', name: 'Australian dollar', ecb: true },
  CAD: { symbol: 'C$', name: 'Canadian dollar', ecb: true },
  LKR: { symbol: 'Rs', name: 'Sri Lankan rupee', ecb: false },
  NPR: { symbol: 'Rs', name: 'Nepalese rupee', ecb: false },
  IDR: { symbol: 'Rp', name: 'Indonesian rupiah', ecb: true },
  MYR: { symbol: 'RM', name: 'Malaysian ringgit', ecb: true },
  CHF: { symbol: 'CHF', name: 'Swiss franc', ecb: true },
  CNY: { symbol: 'CN¥', name: 'Chinese yuan', ecb: true },
  HKD: { symbol: 'HK$', name: 'Hong Kong dollar', ecb: true },
  NZD: { symbol: 'NZ$', name: 'New Zealand dollar', ecb: true },
  SAR: { symbol: 'SAR', name: 'Saudi riyal', ecb: false },
  QAR: { symbol: 'QAR', name: 'Qatari riyal', ecb: false },
  KWD: { symbol: 'KWD', name: 'Kuwaiti dinar', ecb: false },
  BHD: { symbol: 'BHD', name: 'Bahraini dinar', ecb: false },
  OMR: { symbol: 'OMR', name: 'Omani rial', ecb: false },
  PHP: { symbol: '₱', name: 'Philippine peso', ecb: true },
  VND: { symbol: '₫', name: 'Vietnamese dong', ecb: false },
  KRW: { symbol: '₩', name: 'South Korean won', ecb: true },
  ZAR: { symbol: 'R', name: 'South African rand', ecb: true },
  TRY: { symbol: '₺', name: 'Turkish lira', ecb: true },
  SEK: { symbol: 'kr', name: 'Swedish krona', ecb: true },
  NOK: { symbol: 'kr', name: 'Norwegian krone', ecb: true },
  DKK: { symbol: 'kr', name: 'Danish krone', ecb: true },
  BDT: { symbol: '৳', name: 'Bangladeshi taka', ecb: false },
};

export function currencyInfo(code: CurrencyCode): CurrencyInfo {
  const i = INFO[code];
  return i ? { code, ...i } : { code, symbol: code, name: code, ecb: false };
}

export const CURRENCIES: CurrencyInfo[] = SUPPORTED_CURRENCIES.map(currencyInfo);

/** Case-insensitive match on code, name or symbol; base currency first, then alphabetical by code. */
export function searchCurrencies(query: string, base?: CurrencyCode): CurrencyInfo[] {
  const q = query.trim().toLowerCase();
  const hits = CURRENCIES.filter((c) => !q || c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || c.symbol.toLowerCase() === q);
  return hits.sort((a, b) => (a.code === base ? -1 : b.code === base ? 1 : a.code.localeCompare(b.code)));
}

/** Short prefix for amount fields: '₹', '$', or the code for ambiguous symbols. */
export function currencyPrefix(code: CurrencyCode): string {
  return currencyInfo(code).symbol;
}

export function hasCurrencyInfo(code: CurrencyCode): boolean {
  return code in INFO;
}
