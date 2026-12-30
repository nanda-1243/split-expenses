/** Which entry in Hisaab a bank message is about: the same or a similar amount, near that day. */
import { describe, expect, it } from 'vitest';
import { closestFirst, suggestMatches, type BankPayment, type LedgerEntry } from '../src/domain/matchPayment';

const pay = (id: string, amountMinor: number, on: string, o: Partial<BankPayment> = {}): BankPayment => ({ id, direction: 'debit', amountMinor, on, name: null, notSame: [], ...o });
const entry = (id: string, amountMinor: number, on: string, o: Partial<LedgerEntry> = {}): LedgerEntry => ({ id, direction: 'debit', amountMinor, on, names: ['Dinner'], ...o });
const pairs = (p: BankPayment[], e: LedgerEntry[]) => Object.fromEntries([...suggestMatches(p, e)].map(([k, m]) => [k, m.entry.id]));

describe('suggestMatches', () => {
  it('the same amount on the same day, or entered a few days late', () => {
    for (const on of ['2026-12-12', '2026-12-13', '2026-12-15', '2026-12-11']) expect(pairs([pay('p', 49800, '2026-12-12')], [entry('e', 49800, on)])).toEqual({ p: 'e' });
    expect(pairs([pay('p', 49800, '2026-12-12')], [entry('e', 49800, '2026-12-28')])).toEqual({});
  });

  it('a rounded amount or a fee still counts, when the day is close', () => {
    expect(pairs([pay('p', 49850, '2026-12-12')], [entry('e', 50000, '2026-12-12')])).toEqual({ p: 'e' }); // typed 500 for 498.50
    expect(pairs([pay('p', 123700, '2026-12-12')], [entry('e', 120000, '2026-12-13')])).toEqual({ p: 'e' }); // typed 1,200
    expect(pairs([pay('p', 100590, '2026-12-12')], [entry('e', 100000, '2026-12-14')])).toEqual({ p: 'e' }); // a 5.90 fee
    expect(pairs([pay('p', 123700, '2026-12-12')], [entry('e', 120000, '2026-12-18')])).toEqual({}); // both off: a guess too far
    expect(pairs([pay('p', 50000, '2026-12-12')], [entry('e', 56000, '2026-12-12')])).toEqual({}); // another bill
    expect(pairs([pay('p', 2000, '2026-12-12')], [entry('e', 2500, '2026-12-12')])).toEqual({}); // 20 is not 25
  });

  it('an odd amount that is neither rounded nor a fee is another bill, unless it is very near', () => {
    expect(pairs([pay('p', 52300, '2026-12-12')], [entry('e', 54100, '2026-12-12')])).toEqual({}); // 523 is not 541
    expect(pairs([pay('p', 52300, '2026-12-12')], [entry('e', 54000, '2026-12-12')])).toEqual({ p: 'e' }); // but it may be typed as 540
    expect(pairs([pay('p', 52300, '2026-12-12')], [entry('e', 52700, '2026-12-12')])).toEqual({ p: 'e' });
    expect(pairs([pay('p', 52300, '2026-12-12')], [entry('e', 52700, '2026-12-14')])).toEqual({});
    expect(pairs([pay('p', 52345, '2026-12-12')], [entry('e', 52300, '2026-12-16')])).toEqual({ p: 'e' }); // only the paise are missing
  });

  it('an amount that was converted is never exact, so it is given room', () => {
    const wifi = entry('e', 166000, '2026-12-12', { converted: true });
    expect(pairs([pay('p', 171233, '2026-12-13')], [wifi])).toEqual({ p: 'e' });
    expect(pairs([pay('p', 171233, '2026-12-13')], [{ ...wifi, amountMinor: 166700, converted: false }])).toEqual({ p: 'e' }); // could be a fee
    expect(pairs([pay('p', 161233, '2026-12-13')], [{ ...wifi, amountMinor: 166700, converted: false }])).toEqual({});
  });

  it('the payee’s name in the entry allows a bit more distance', () => {
    const far = entry('e', 123700, '2026-12-20', { names: ['Swiggy dinner'] });
    expect(pairs([pay('p', 123700, '2026-12-12', { name: 'Swiggy' })], [far])).toEqual({ p: 'e' });
    expect(pairs([pay('p', 123700, '2026-12-12', { name: 'Zomato' })], [far])).toEqual({});
  });

  it('never the other direction', () => {
    expect(pairs([pay('p', 49800, '2026-12-12')], [entry('e', 49800, '2026-12-12', { direction: 'credit' })])).toEqual({});
  });

  it('two real payments of the same amount on one day stay two: an entry goes to one of them', () => {
    const two = [pay('p1', 48000, '2026-12-12'), pay('p2', 48000, '2026-12-12')];
    expect(Object.keys(pairs(two, [entry('e', 48000, '2026-12-12')]))).toHaveLength(1);
    expect(new Set(Object.values(pairs(two, [entry('e1', 48000, '2026-12-12'), entry('e2', 48000, '2026-12-12')])))).toEqual(new Set(['e1', 'e2']));
  });

  it('each payment gets the entry nearest to it, whatever the order they come in', () => {
    const payments = [pay('mon', 48000, '2026-12-14'), pay('sat', 48000, '2026-12-12')];
    const entries = [entry('sat-lunch', 48000, '2026-12-12'), entry('mon-lunch', 48000, '2026-12-14')];
    expect(pairs(payments, entries)).toEqual({ mon: 'mon-lunch', sat: 'sat-lunch' });
    expect(pairs([...payments].reverse(), [...entries].reverse())).toEqual({ mon: 'mon-lunch', sat: 'sat-lunch' });
  });

  it('the exact amount beats a similar one, and the name decides between equals', () => {
    expect(pairs([pay('p', 49800, '2026-12-12')], [entry('near', 50000, '2026-12-12'), entry('exact', 49800, '2026-12-13')])).toEqual({ p: 'exact' });
    expect(pairs([pay('p', 49800, '2026-12-12', { name: 'Uber India' })], [entry('a', 49800, '2026-12-12', { names: ['Groceries'] }), entry('b', 49800, '2026-12-12', { names: ['Uber to airport'] })])).toEqual({ p: 'b' });
  });

  it('small round amounts are paid all the time: only a close day will do', () => {
    expect(pairs([pay('p', 2000, '2026-12-12')], [entry('tea', 2000, '2026-12-13', { names: ['Tea'] })])).toEqual({ p: 'tea' });
    expect(pairs([pay('p', 2000, '2026-12-12')], [entry('tea', 2000, '2026-12-17', { names: ['Tea'] })])).toEqual({});
  });

  it('an entry they said is not the one is never suggested again; the next best is', () => {
    const entries = [entry('a', 49800, '2026-12-12'), entry('b', 49800, '2026-12-13')];
    expect(pairs([pay('p', 49800, '2026-12-12', { notSame: ['a'] })], entries)).toEqual({ p: 'b' });
    expect(pairs([pay('p', 49800, '2026-12-12', { notSame: ['a', 'b'] })], entries)).toEqual({});
  });

  it('an entry already linked to another bank message is not suggested', () => {
    expect(pairs([pay('p', 49800, '2026-12-12')], [entry('e', 49800, '2026-12-12', { linked: true })])).toEqual({});
  });

  it('says whether it is sure: the exact amount within a day', () => {
    const sure = (p: BankPayment, e: LedgerEntry) => suggestMatches([p], [e]).get('p')?.sure;
    expect(sure(pay('p', 49800, '2026-12-12'), entry('e', 49800, '2026-12-13'))).toBe(true);
    expect(sure(pay('p', 49800, '2026-12-12'), entry('e', 49800, '2026-12-14'))).toBe(false);
    expect(sure(pay('p', 49800, '2026-12-12'), entry('e', 50000, '2026-12-12'))).toBe(false);
  });

  it('is not sure when a second entry fits just as well', () => {
    const m = suggestMatches([pay('p', 49800, '2026-12-12')], [entry('a', 49800, '2026-12-12'), entry('b', 49800, '2026-12-12')]);
    expect(m.get('p')?.sure).toBe(false);
  });

  it('crosses months and years', () => {
    expect(pairs([pay('p', 49800, '2025-12-31')], [entry('e', 49800, '2026-01-01')])).toEqual({ p: 'e' });
  });
});

describe('closestFirst (for picking another one)', () => {
  it('lists every entry of that direction, the likeliest first, linked ones too', () => {
    const list = closestFirst(pay('p', 49800, '2026-12-12'), [
      entry('far', 49800, '2026-10-01'),
      entry('income', 49800, '2026-12-12', { direction: 'credit' }),
      entry('other', 90000, '2026-12-12'),
      entry('exact', 49800, '2026-12-13', { linked: true }),
      entry('similar', 50000, '2026-12-12'),
    ]);
    expect(list.map((e) => e.id).slice(0, 2)).toEqual(['exact', 'similar']);
    expect(list.map((e) => e.id).sort()).toEqual(['exact', 'far', 'other', 'similar']);
  });
});
