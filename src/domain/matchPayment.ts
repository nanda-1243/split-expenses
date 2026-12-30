/**
 * Which entry already in Hisaab a bank message is about. Pure: the rows come from db/repo/draftMatch.ts.
 *
 * The bank and the person rarely agree to the paisa and the day: ₹498.50 is typed as 500, a fee is left
 * out, last night's dinner is added two days later. So a pair is scored on the amount, the day and the
 * payee's name, and the further off one is, the closer the others have to be. This only ever suggests:
 * linking is always the person's tap.
 *
 * One entry goes to one message, so two real payments of ₹480 on one day never share a bill.
 */
import { normalizeMerchant } from './merchant';

export interface BankPayment {
  id: string;
  direction: 'debit' | 'credit';
  amountMinor: number;
  /** YYYY-MM-DD */
  on: string;
  /** Payee or payer, as the message names them. */
  name: string | null;
  /** Entries the person said this is not. */
  notSame: readonly string[];
}

export interface LedgerEntry {
  id: string;
  /** What it did to my bank balance: a bill I paid is a debit, whoever shared it. */
  direction: 'debit' | 'credit';
  /** What I paid or got, not my share. */
  amountMinor: number;
  on: string;
  /** Description, merchant, the other person: whatever a payee's name could be found in. */
  names: readonly string[];
  /** Entered in another currency: the rupees are only what it came to at that day's rate. */
  converted?: boolean;
  /** Another bank message was already linked to it, or it was added from one. */
  linked?: boolean;
}

export interface Match<E extends LedgerEntry = LedgerEntry> {
  entry: E;
  score: number;
  /** The very same amount within a day, and nothing else fits as well: fit for "link all". */
  sure: boolean;
}

const ENOUGH = 60;
const SAME_AMOUNT = 60;
/** Only the paise differ. */
const SAME_RUPEES = 57;
/** Off in a way people and banks are: typed as a round number, or the bank took a fee on top. */
const ROUNDED_OR_FEE = 50;
/** Off without a reason. */
const ODD = 38;
const SAME_DAY = 30;
const PER_DAY = 5;
const NAME = 25;
/** No score reaches ENOUGH further apart than this. */
const MAX_DAYS = 11;
/** ₹20 tea, ₹200 petrol: such amounts repeat all week, so they need a closer day. */
const COMMON = 15;
/** Two candidates this close are as good as each other. */
const TIE = 5;

const dayNumber = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
const isCommon = (minor: number): boolean => minor <= 50_000 && minor % 1000 === 0;
/** How far a typed amount may be off: 5%, at least ₹2. */
const tolerance = (minor: number): number => Math.max(200, minor * 0.05);

const words = (names: readonly (string | null)[]): Set<string> => new Set(names.flatMap((n) => normalizeMerchant(n).split(' ')).filter((w) => w.length >= 3));

interface Prepared<X> {
  x: X;
  day: number;
  words: Set<string>;
}

function amountScore(bank: number, e: LedgerEntry): number {
  const diff = Math.abs(bank - e.amountMinor);
  if (diff === 0) return SAME_AMOUNT - (isCommon(bank) ? COMMON : 0);
  if (diff < 100) return SAME_RUPEES;
  const fee = bank > e.amountMinor && diff <= Math.max(200, bank * 0.04);
  const base = fee || e.converted || e.amountMinor % 1000 === 0 ? ROUNDED_OR_FEE : ODD;
  return base - (20 * diff) / tolerance(bank);
}

function closeness(p: Prepared<BankPayment>, e: Prepared<LedgerEntry>): number {
  const amount = amountScore(p.x.amountMinor, e.x);
  const named = [...p.words].some((w) => e.words.has(w));
  return amount + SAME_DAY - PER_DAY * Math.abs(p.day - e.day) + (named ? NAME : 0);
}

const prepPayment = (x: BankPayment): Prepared<BankPayment> => ({ x, day: dayNumber(x.on), words: words([x.name]) });
const prepEntry = <E extends LedgerEntry>(x: E): Prepared<E> => ({ x, day: dayNumber(x.on), words: words(x.names) });

/** The best entry for each payment that has one. Payments without an entry left are not in the map. */
export function suggestMatches<E extends LedgerEntry>(payments: readonly BankPayment[], entries: readonly E[]): Map<string, Match<E>> {
  const free = entries
    .filter((e) => !e.linked)
    .map(prepEntry)
    .sort((a, b) => a.day - b.day);
  const pairs: { p: BankPayment; e: E; score: number; days: number }[] = [];
  for (const p of payments.map(prepPayment)) {
    // First entry inside the window (the list is sorted by day).
    let lo = 0;
    for (let hi = free.length; lo < hi; ) {
      const mid = (lo + hi) >> 1;
      if (free[mid].day < p.day - MAX_DAYS) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < free.length && free[i].day <= p.day + MAX_DAYS; i++) {
      const e = free[i];
      if (e.x.direction !== p.x.direction || p.x.notSame.includes(e.x.id)) continue;
      if (Math.abs(p.x.amountMinor - e.x.amountMinor) > tolerance(p.x.amountMinor)) continue;
      const score = closeness(p, e);
      if (score >= ENOUGH) pairs.push({ p: p.x, e: e.x, score, days: Math.abs(p.day - e.day) });
    }
  }
  // Best pairs first; ids settle ties, so every look at the inbox shows the same suggestion.
  pairs.sort((a, b) => b.score - a.score || (a.p.id < b.p.id ? -1 : a.p.id > b.p.id ? 1 : 0) || (a.e.id < b.e.id ? -1 : 1));

  const byPayment = new Map<string, typeof pairs>();
  const byEntry = new Map<string, typeof pairs>();
  for (const pair of pairs) {
    for (const [m, k] of [[byPayment, pair.p.id], [byEntry, pair.e.id]] as const) {
      const list = m.get(k);
      if (list) list.push(pair);
      else m.set(k, [pair]);
    }
  }
  const out = new Map<string, Match<E>>();
  const taken = new Set<string>();
  for (const pair of pairs) {
    if (out.has(pair.p.id) || taken.has(pair.e.id)) continue;
    taken.add(pair.e.id);
    const rival = [...byPayment.get(pair.p.id)!, ...byEntry.get(pair.e.id)!].some((o) => o !== pair && o.score > pair.score - TIE);
    out.set(pair.p.id, { entry: pair.e, score: pair.score, sure: pair.p.amountMinor === pair.e.amountMinor && pair.days <= 1 && !rival });
  }
  return out;
}

/** Every entry of the payment's direction, the likeliest first: the list to pick another one from. */
export function closestFirst<E extends LedgerEntry>(payment: BankPayment, entries: readonly E[]): E[] {
  const p = prepPayment(payment);
  return entries
    .filter((e) => e.direction === payment.direction)
    .map((e) => ({ e, score: closeness(p, prepEntry(e)) }))
    .sort((a, b) => b.score - a.score || (a.e.id < b.e.id ? -1 : 1))
    .map((x) => x.e);
}
