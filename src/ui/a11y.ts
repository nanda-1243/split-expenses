import { formatMoney } from '../domain/money';

/** Screen-reader wording for a signed amount: direction in words, never a bare "−₹200". */
export function moneyPhrase(minor: number, currency: string): string {
  if (minor > 0) return `${formatMoney(minor, currency)} owed to you`;
  if (minor < 0) return `you owe ${formatMoney(-minor, currency)}`;
  return `${formatMoney(0, currency)}, settled`;
}
