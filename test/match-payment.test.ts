/** Which entry in Hisaab a bank message is about: the same or a similar amount, near that day. */
import { describe, expect, it } from 'vitest';
import { closestFirst, oneBill, openPart, suggestMatches, type BankPayment, type LedgerEntry } from '../src/domain/matchPayment';

const pay = (id: string, amountMinor: number, on: string, o: Partial<BankPayment> = {}): BankPayment => ({ id, direction: 'debit', amountMinor, on, at: null, via: null, payee: null, name: null, notSame: [], apart: [], ...o });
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
    expect(pairs([pay('p', 49800, '2026-12-12')], [entry('e', 49800, '2026-12-12', { linkedMinor: 49800 })])).toEqual({});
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
    const list = closestFirst([pay('p', 49800, '2026-12-12')], [
      entry('far', 49800, '2026-10-01'),
      entry('income', 49800, '2026-12-12', { direction: 'credit' }),
      entry('other', 90000, '2026-12-12'),
      entry('exact', 49800, '2026-12-13', { linkedMinor: 49800 }),
      entry('similar', 50000, '2026-12-12'),
    ]);
    expect(list.map((e) => e.id)[0]).toBe('similar'); // the exact one has its payment
    expect(list.map((e) => e.id).sort()).toEqual(['exact', 'far', 'other', 'similar']);
  });
});

/** Lunch at Martin's: 850 at 1:10 pm, then 40 at 1:16 pm for a soda. One bill of 890 in Hisaab. */
describe('one bill, paid in parts', () => {
  const noon = Date.UTC(2026, 11, 30, 7, 40);
  const MIN = 60_000;
  const part = (id: string, amountMinor: number, minutes: number, o: Partial<BankPayment> = {}): BankPayment => pay(id, amountMinor, '2026-12-30', { at: noon + minutes * MIN, name: 'Martins Corner', payee: 'martins corner', ...o });
  const lunch = (o: Partial<LedgerEntry> = {}) => entry('lunch', 89000, '2026-12-30', { names: ['Lunch'], ...o });
  const ids = (p: BankPayment[], e: LedgerEntry[]) => Object.fromEntries([...suggestMatches(p, e)].map(([k, m]) => [k, [m.entry.id, ...m.payments]]));

  it('850 and 40 to the same place are offered together for the 890 bill', () => {
    const m = suggestMatches([part('p850', 85000, 0), part('p40', 4000, 6)], [lunch()]);
    expect(m.get('p850')).toBe(m.get('p40'));
    expect(m.get('p850')).toMatchObject({ entry: { id: 'lunch' }, payments: ['p850', 'p40'], sure: false });
  });

  it('works for three and more, and leaves out the one that does not belong', () => {
    const p = [part('a', 50000, 0), part('b', 30000, 5), part('c', 9000, 12), part('later', 7000, 100)];
    expect(ids(p, [lunch()])).toEqual({ a: ['lunch', 'a', 'b', 'c'], b: ['lunch', 'a', 'b', 'c'], c: ['lunch', 'a', 'b', 'c'] });
  });

  it('two bills of their own stay two', () => {
    const e = [entry('meal', 85000, '2026-12-30'), entry('soda', 4000, '2026-12-30'), lunch()];
    expect(ids([part('p850', 85000, 0), part('p40', 4000, 6)], e)).toEqual({ p850: ['meal', 'p850'], p40: ['soda', 'p40'] });
  });

  it('not for another place, another time of day, or money the other way', () => {
    const cab = { name: 'Uber India', payee: 'uber' };
    expect(ids([part('p850', 85000, 0), part('p40', 4000, 6, cab)], [lunch()]).p40).toBeUndefined();
    expect(ids([part('p850', 85000, 0), part('p40', 4000, 60 * 8)], [lunch()]).p40).toBeUndefined();
    expect(ids([part('p850', 85000, 0), part('p40', 4000, 6, { direction: 'credit' })], [lunch()]).p40).toBeUndefined();
  });

  it('a payee the bank does not name can belong too, but only to the exact total within minutes', () => {
    const unnamed = { name: null, payee: null };
    expect(ids([part('p850', 85000, 0), part('p40', 4000, 6, unnamed)], [lunch()]).p40).toEqual(['lunch', 'p850', 'p40']);
    expect(ids([part('p850', 85000, 0), part('p40', 4000, 90, unnamed)], [lunch()]).p40).toBeUndefined();
    expect(ids([part('p850', 85000, 0), part('p42', 4200, 6, unnamed)], [lunch()]).p42).toBeUndefined();
  });

  it('they said the two are separate: never together again', () => {
    const p = [part('p850', 85000, 0, { apart: ['p40'] }), part('p40', 4000, 6)];
    expect(ids(p, [lunch()]).p40).toBeUndefined();
  });

  it('pasted messages have no time: the same day will do', () => {
    expect(ids([part('p850', 85000, 0, { at: null }), part('p40', 4000, 0, { at: null })], [lunch()]).p40).toEqual(['lunch', 'p850', 'p40']);
  });

  it('after only the 850 was linked, 40 is still open and the 40 is offered for it', () => {
    const e = lunch({ linkedMinor: 85000, names: ['Lunch', 'Martins Corner'] });
    expect(openPart(e)).toBe(4000);
    expect(suggestMatches([part('p40', 4000, 6)], [e]).get('p40')).toMatchObject({ entry: { id: 'lunch' }, payments: ['p40'], rest: true, sure: false });
    expect(suggestMatches([part('p41', 4100, 6)], [e]).size).toBe(0); // more than what is open
    expect(suggestMatches([part('p20', 2000, 6)], [e]).get('p20')).toMatchObject({ rest: true }); // a part of the rest, same place
    expect(suggestMatches([part('p20', 2000, 6, { name: 'Tea', payee: 'tea' })], [e]).size).toBe(0);
    expect(ids([part('x', 1500, 6), part('y', 2500, 8)], [e])).toEqual({ x: ['lunch', 'x', 'y'], y: ['lunch', 'x', 'y'] });
  });

  it('what is open on a bill is not looked for at another place days later', () => {
    const e = lunch({ linkedMinor: 85000, names: ['Lunch', 'Martins Corner'] });
    const tea = (on: string) => pay('tea', 4000, on, { name: 'Tea Stall', payee: 'tea stall' });
    expect(suggestMatches([tea('2026-12-30')], [e]).get('tea')).toMatchObject({ rest: true }); // the exact rest, that day: worth asking
    expect(suggestMatches([tea('2027-01-01')], [e]).size).toBe(0);
    expect(suggestMatches([pay('p40', 4000, '2027-01-01', { name: 'Martins Corner', payee: 'martins corner' })], [e]).size).toBe(1);
  });

  it('nothing is open once they said that is all of it, or when it was only rounding', () => {
    expect(suggestMatches([part('p40', 4000, 6)], [lunch({ linkedMinor: 85000, whole: true })]).size).toBe(0);
    expect(openPart(lunch({ linkedMinor: 85000, whole: true }))).toBe(0);
    expect(openPart(lunch({ linkedMinor: 88850 }))).toBe(0); // 888.50 typed as 890
    expect(openPart(entry('e', 2400000, '2026-12-30', { linkedMinor: 2398500 }))).toBe(0); // 15 of 24,000
    expect(openPart(lunch({ linkedMinor: 89000 }))).toBe(0);
    expect(openPart(lunch({ linkedMinor: 91000 }))).toBe(0);
    expect(openPart(lunch())).toBe(0); // nothing linked: all of it is simply without messages
    expect(openPart(lunch({ linkedMinor: 85000, converted: true }))).toBe(0);
  });

  it('a small rest is offered even when it is too small to mention', () => {
    const e = entry('hotel', 1000000, '2026-12-30', { linkedMinor: 996000, names: ['Hotel', 'Martins Corner'] });
    expect(openPart(e)).toBe(0);
    expect(suggestMatches([part('p40', 4000, 6)], [e]).get('p40')).toMatchObject({ rest: true });
  });

  it('picking by hand goes by the total', () => {
    const list = closestFirst([part('p850', 85000, 0), part('p40', 4000, 6)], [entry('meal', 85000, '2026-12-30'), lunch()]);
    expect(list[0].id).toBe('lunch');
  });

  describe('nothing added yet', () => {
    it('payments to one place within the hour could be one bill', () => {
      expect(oneBill([part('p850', 85000, 0), part('p40', 4000, 6), part('cab', 20000, 8, { payee: 'uber', name: 'Uber' })])).toEqual([['p850', 'p40']]);
    });
    it('a dozen payments in an hour are a dozen payments', () => {
      expect(oneBill(Array.from({ length: 12 }, (_, i) => part(`p${i}`, 5000 + i * 100, i)))).toEqual([]);
    });
    it('one payment that two apps told us about is not two', () => {
      expect(oneBill([part('sms', 85000, 0, { via: 'HDFCBK' }), part('gpay', 85000, 20, { via: 'gpay' })])).toEqual([]);
      expect(oneBill([part('a', 3000, 0, { via: 'HDFCBK' }), part('b', 3000, 20, { via: 'HDFCBK' })])).toEqual([['a', 'b']]);
      expect(oneBill([part('p850', 85000, 0, { via: 'HDFCBK' }), part('p40', 4000, 6, { via: 'gpay' })])).toEqual([['p850', 'p40']]);
    });
    it('not hours apart, not without a name, not when they said they are separate', () => {
      expect(oneBill([part('p850', 85000, 0), part('p40', 4000, 90)])).toEqual([]);
      expect(oneBill([part('p850', 85000, 0, { payee: null }), part('p40', 4000, 6, { payee: null })])).toEqual([]);
      expect(oneBill([part('p850', 85000, 0), part('p40', 4000, 6, { apart: ['p850'] })])).toEqual([]);
      expect(oneBill([part('p850', 85000, 0, { direction: 'credit' }), part('p40', 4000, 6, { direction: 'credit' })])).toEqual([]);
    });
  });
});
