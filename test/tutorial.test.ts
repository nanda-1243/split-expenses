import { describe, expect, it } from 'vitest';
import { formatMoney } from '../src/domain/money';
import { ASHA, costs, hotelSentence, mine, payments, practiceBills, RAVI, readSample, shares, YOU } from '../src/features/tutorial/lesson';

const money = (m: number) => formatMoney(m, 'INR').replace(/\.00$/, '');
const all = [YOU, ASHA, RAVI];

describe('tutorial practice trip', () => {
  it('says who owes what for the hotel, whatever is tapped', () => {
    expect(hotelSentence(YOU, all, money)).toBe('Asha and Ravi each owe you ₹2,000.');
    expect(hotelSentence(YOU, [YOU, ASHA], money)).toBe('Asha owes you ₹3,000.');
    expect(hotelSentence(ASHA, all, money)).toBe('You and Ravi each owe Asha ₹2,000.');
    expect(hotelSentence(RAVI, [YOU], money)).toBe('You owe Ravi ₹6,000.');
    expect(hotelSentence(YOU, [YOU], money)).toBe('Only you share it, so nobody owes anything.');
    expect(hotelSentence(ASHA, [ASHA], money)).toBe('Only Asha shares it, so nobody owes anything.');
  });

  it('every choice adds up: costs = bills, and the payments clear every balance', () => {
    for (const payer of all)
      for (const sharedBy of [all, [YOU, ASHA], [ASHA, RAVI], [RAVI]]) {
        const bills = practiceBills(payer, sharedBy);
        const total = bills.reduce((a, b) => a + b.amountMinor, 0);
        const c = costs(bills);
        expect(c.reduce((a, r) => a + r.cost, 0)).toBe(total);
        expect(c.reduce((a, r) => a + r.paid, 0)).toBe(total);
        const left = new Map(c.map((r) => [r.id, r.net]));
        for (const p of payments(bills)) {
          left.set(p.from, left.get(p.from)! + p.amountMinor);
          left.set(p.to, left.get(p.to)! - p.amountMinor);
        }
        expect([...left.values()]).toEqual([0, 0, 0]);
        expect(bills.reduce((a, b) => a + mine(b), 0)).toBe(c.find((r) => r.id === YOU)!.net);
      }
  });

  it('shares are exact, and the sample SMS is read by the real parser', () => {
    expect([...shares({ amountMinor: 10_000, sharedBy: all }).values()].reduce((a, b) => a + b, 0)).toBe(10_000);
    expect(readSample()).toMatchObject({ direction: 'debit', amountMinor: 45_000 });
  });
});
