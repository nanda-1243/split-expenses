/** The Bills inbox as words and lists: how a suggestion differs from the bank, and a long inbox by month. */
import { describe, expect, it } from 'vitest';
import { byMonth, differenceWords } from '../src/features/bills/inboxList';

describe('differenceWords', () => {
  const bank = { amountMinor: 49850, occurredOn: '2026-12-12' };
  const e = (amountMinor: number, on: string, o = {}) => ({ amountMinor, on, shownMinor: amountMinor, currency: 'INR', ...o });
  it('says what is the same and what is off, seen from the entry', () => {
    expect(differenceWords(bank, e(49850, '2026-12-12'))).toBe('Same amount, same day');
    expect(differenceWords(bank, e(50000, '2026-12-13'))).toBe('₹1.50 more, 1 day later');
    expect(differenceWords(bank, e(49000, '2026-12-10'))).toBe('₹8.50 less, 2 days earlier');
  });
  it('a converted amount is only about the same', () => {
    expect(differenceWords(bank, e(49900, '2026-12-12', { shownMinor: 600, currency: 'USD' }))).toBe('About ₹499.00, same day');
  });
});

describe('byMonth', () => {
  const d = (id: string, occurredOn: string) => ({ id, occurredOn });
  it('keeps the order and names the year only when it is another one', () => {
    const list = byMonth([d('a', '2026-12-30'), d('b', '2026-12-01'), d('c', '2026-11-30'), d('d', '2025-12-31')], '2026-12-31');
    expect(list.map((m) => [m.ym, m.label, m.items.map((i) => i.id)])).toEqual([
      ['2026-12', 'December', ['a', 'b']],
      ['2026-11', 'November', ['c']],
      ['2025-12', 'December 2025', ['d']],
    ]);
  });
});
