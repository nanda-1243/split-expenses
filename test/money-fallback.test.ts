import { describe, expect, it } from 'vitest';
import { formatMoney, formatMoneyFallback } from '../src/domain/money';

describe('formatMoneyFallback (no Intl)', () => {
  it('matches Intl output for INR with Indian grouping', () => {
    for (const v of [0, 5, 99, 100000, 12345650, 123456789, -250000]) {
      expect(formatMoneyFallback(v, 'INR', 2)).toBe(formatMoney(v, 'INR'));
    }
  });
  it('compact drops paise; showSign marks credits', () => {
    expect(formatMoneyFallback(8500000, 'INR', 2, { compact: true })).toBe('₹85,000');
    expect(formatMoneyFallback(20000, 'INR', 2, { showSign: true })).toBe('+₹200.00');
    expect(formatMoneyFallback(0, 'INR', 2, { showSign: true })).toBe('₹0.00');
  });
  it('uses thousands grouping and the code for other currencies', () => {
    expect(formatMoneyFallback(123456789, 'USD', 2)).toBe('$1,234,567.89');
    expect(formatMoneyFallback(5000, 'JPY', 0)).toBe('¥5,000');
    expect(formatMoneyFallback(1000, 'CHF', 2)).toBe('CHF 10.00');
  });
});
