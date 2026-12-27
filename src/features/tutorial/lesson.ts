/**
 * The practice trip behind the tutorial. It uses the app's real arithmetic on made-up people, and
 * nothing here touches the database: what you tap is forgotten when you leave.
 */
import { groupDebts, netBalances, type LedgerExpense } from '../../domain/balances';
import type { Transfer } from '../../domain/simplify';
import { parseSms } from '../../domain/sms';
import { computeSplits } from '../../domain/splits';

export const YOU = 'practice-you';
export const ASHA = 'practice-asha';
export const RAVI = 'practice-ravi';
export const PEOPLE = [
  { id: YOU, name: 'You' },
  { id: ASHA, name: 'Asha' },
  { id: RAVI, name: 'Ravi' },
];
export const nameOf = (id: string) => PEOPLE.find((p) => p.id === id)?.name ?? '';

export interface Bill {
  key: string;
  title: string;
  emoji: string;
  /** Days before today. */
  daysAgo: number;
  amountMinor: number;
  payer: string;
  sharedBy: string[];
}

/** The bill you fill in yourself: who paid the hotel, and who shares it. */
export const HOTEL_MINOR = 600_000;
export function practiceBills(payer: string, sharedBy: string[]): Bill[] {
  const everyone = PEOPLE.map((p) => p.id);
  return [
    { key: 'cab', title: 'Cab to the beach', emoji: '🚕', daysAgo: 0, amountMinor: 90_000, payer: RAVI, sharedBy: everyone },
    { key: 'dinner', title: 'Dinner', emoji: '🍽️', daysAgo: 1, amountMinor: 150_000, payer: ASHA, sharedBy: everyone },
    { key: 'hotel', title: 'Hotel', emoji: '✈️', daysAgo: 2, amountMinor: HOTEL_MINOR, payer, sharedBy },
  ];
}

/** What each person owes for a bill, split equally to the last paisa. */
export function shares(b: Pick<Bill, 'amountMinor' | 'sharedBy'>): Map<string, number> {
  const r = computeSplits(b.amountMinor, 'equal', b.sharedBy.map((personId) => ({ personId })));
  return new Map(r.ok ? r.value.map((s) => [s.personId, s.amountMinor]) : []);
}

/** + you get this back, - you owe it. */
export const mine = (b: Bill): number => (b.payer === YOU ? b.amountMinor : 0) - (shares(b).get(YOU) ?? 0);

const ledger = (bills: Bill[]): LedgerExpense[] =>
  bills.map((b) => ({
    id: b.key,
    groupId: null,
    currency: 'INR',
    payers: [{ personId: b.payer, amountMinor: b.amountMinor }],
    splits: [...shares(b)].map(([personId, amountMinor]) => ({ personId, amountMinor })),
  }));

/** The fewest payments that settle the practice trip. */
export function payments(bills: Bill[]): Transfer[] {
  return groupDebts(ledger(bills), [], true);
}

export function costs(bills: Bill[]): { id: string; cost: number; paid: number; net: number }[] {
  const net = netBalances(ledger(bills), []).get('INR') ?? new Map<string, number>();
  return PEOPLE.map(({ id }) => ({
    id,
    cost: bills.reduce((a, b) => a + (shares(b).get(id) ?? 0), 0),
    paid: bills.reduce((a, b) => a + (b.payer === id ? b.amountMinor : 0), 0),
    net: net.get(id) ?? 0,
  }));
}

/** In words, right under the practice bill. */
export function hotelSentence(payer: string, sharedBy: string[], money: (minor: number) => string): string {
  const s = shares({ amountMinor: HOTEL_MINOR, sharedBy });
  const others = [...s].filter(([id]) => id !== payer);
  if (!others.length) return payer === YOU ? 'Only you share it, so nobody owes anything.' : `Only ${nameOf(payer)} shares it, so nobody owes anything.`;
  const each = others.every(([, v]) => v === others[0][1]) ? others[0][1] : null;
  const who = others.map(([id]) => nameOf(id));
  const list = who.length > 1 ? `${who.slice(0, -1).join(', ')} and ${who[who.length - 1]}` : who[0];
  const toWhom = payer === YOU ? 'you' : nameOf(payer);
  if (who.length === 1) return `${list} ${who[0] === 'You' ? 'owe' : 'owes'} ${toWhom} ${money(others[0][1])}.`;
  return each !== null ? `${list} each owe ${toWhom} ${money(each)}.` : `${list} owe ${toWhom} their shares.`;
}

export const SAMPLE_SMS = 'Rs.450.00 debited from A/c XX1234 to ZOMATO@upi on 12-12-26. UPI Ref 634512345678';
export const readSample = () => parseSms(SAMPLE_SMS);
