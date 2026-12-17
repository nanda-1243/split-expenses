import { describe, expect, it } from 'vitest';
import { buildUpiPayUrl, isValidVpa } from '../src/domain/upi';

describe('UPI', () => {
  it('validates VPAs', () => {
    expect(isValidVpa('asha.k@okicici')).toBe(true);
    expect(isValidVpa('9876543210@ybl')).toBe(true);
    expect(isValidVpa('not-a-vpa')).toBe(false);
    expect(isValidVpa('a@1bank')).toBe(false);
  });
  it('builds an encoded upi://pay link', () => {
    expect(
      buildUpiPayUrl({ vpa: 'asha@okicici', payeeName: 'Asha K', amountMinor: 45050, note: 'Goa trip & dinner', transactionRef: 'abc-123' }),
    ).toBe('upi://pay?pa=asha%40okicici&pn=Asha%20K&am=450.50&cu=INR&tn=Goa%20trip%20%26%20dinner&tr=abc123');
  });
  it('rejects bad input', () => {
    expect(() => buildUpiPayUrl({ vpa: 'x', payeeName: 'X', amountMinor: 100 })).toThrow();
    expect(() => buildUpiPayUrl({ vpa: 'a@ok', payeeName: 'X', amountMinor: 0 })).toThrow();
  });
});
