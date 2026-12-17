import { describe, expect, it } from 'vitest';
import { allocate, formatMoney, minorToDecimalString, parseAmountToMinor } from '../src/domain/money';

describe('parseAmountToMinor', () => {
  it.each([
    ['450', 45000],
    ['450.5', 45050],
    ['1,23,456.50', 12345650],
    ['₹ 99.99', 9999],
    ['.5', 50],
    ['0.10', 10],
  ])('%s -> %i', (input, expected) => expect(parseAmountToMinor(input, 'INR')).toBe(expected));

  it('rejects junk and excess precision', () => {
    expect(parseAmountToMinor('abc', 'INR')).toBeNull();
    expect(parseAmountToMinor('1.234', 'INR')).toBeNull();
    expect(parseAmountToMinor('', 'INR')).toBeNull();
    expect(parseAmountToMinor('1.5', 'JPY')).toBeNull();
    expect(parseAmountToMinor('1500', 'JPY')).toBe(1500);
  });
});

describe('formatting', () => {
  it('uses Indian digit grouping for INR', () => {
    expect(formatMoney(12345650, 'INR')).toBe('₹1,23,456.50');
  });
  it('decimal strings for UPI/CSV', () => {
    expect(minorToDecimalString(45000, 'INR')).toBe('450.00');
    expect(minorToDecimalString(5, 'INR')).toBe('0.05');
    expect(minorToDecimalString(-120, 'USD')).toBe('-1.20');
    expect(minorToDecimalString(1500, 'JPY')).toBe('1500');
  });
});

describe('allocate', () => {
  it('always sums to total', () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(-100, [1, 1, 1])).toEqual([-34, -33, -33]);
    expect(allocate(1, [1, 1])).toEqual([1, 0]);
    expect(allocate(1000, [3333, 3333, 3334])).toEqual([333, 333, 334]);
  });
  it('handles huge totals without float overflow', () => {
    const parts = allocate(Number.MAX_SAFE_INTEGER, [7, 11, 13]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(Number.MAX_SAFE_INTEGER);
  });
});
