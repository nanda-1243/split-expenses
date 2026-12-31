/** The Bills inbox as words and lists: how a suggestion differs from the bank, and a long inbox by month. */
import { describe, expect, it } from 'vitest';
import { byMonth, coveredWords, differenceWords, draftIds, inUnits } from '../src/features/bills/inboxList';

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

describe('inUnits', () => {
  const d = (id: string, occurredOn = '2026-12-12') => ({ id, occurredOn, amountMinor: 100 });
  it('payments that are one bill share a card, where the newest of them was; the rest have their own', () => {
    const list = [d('later'), d('p40'), d('cab'), d('p850'), d('old', '2026-12-01')];
    const match = { payments: ['p850', 'p40'] };
    const units = inUnits(list, new Map([['p40', match], ['p850', match], ['old', { payments: ['old'] }]]), [['cab', 'later']]);
    expect(units.map((u) => [u.items.map((x) => x.id), u.match === match, u.total])).toEqual([
      [['cab', 'later'], false, 200],
      [['p850', 'p40'], true, 200],
      [['old'], false, 100],
    ]);
    expect(units.map((u) => u.occurredOn)).toEqual(['2026-12-12', '2026-12-12', '2026-12-01']);
  });
  it('when one of them is no longer in the list, the others stay on their own', () => {
    expect(inUnits([d('p40')], new Map(), [['p850', 'p40']]).map((u) => u.items.map((x) => x.id))).toEqual([['p40']]);
  });
});

it('how much of a bill its messages cover', () => {
  const b = (n: number, linkedMinor: number, openMinor: number) => ({ payments: Array(n).fill(0), entry: { linkedMinor, amountMinor: 89000 }, openMinor });
  expect(coveredWords(b(1, 85000, 4000))).toBe('₹850.00 is linked, ₹40.00 is still open');
  expect(coveredWords(b(2, 89000, 0))).toBe('2 payments, ₹890.00');
  expect(coveredWords(b(1, 88850, 0))).toBe('1 payment, ₹888.50');
});

it('several messages in one link', () => {
  expect(draftIds('a,b')).toEqual(['a', 'b']);
  expect(draftIds(['a,b'])).toEqual(['a', 'b']);
  expect(draftIds(undefined)).toEqual([]);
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
