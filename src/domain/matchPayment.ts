/**
 * Which entry already in Hisaab a bank message is about. Pure: the rows come from db/repo/draftMatch.ts.
 *
 * The bank and the person rarely agree to the paisa and the day: ₹498.50 is typed as 500, a fee is left
 * out, last night's dinner is added two days later. So a pair is scored on the amount, the day and the
 * payee's name, and the further off one is, the closer the others have to be. This only ever suggests:
 * linking is always the person's tap.
 *
 * A bill can be paid in parts (₹850 for lunch, then ₹40 for a soda): payments close together to one place
 * are also tried as a sum, and an entry whose payments don't cover it yet stays open for the rest. Each
 * payment goes to one entry, and an entry to one payment or one such set, so two real payments of ₹480 on
 * one day never share a bill of ₹480.
 */
import { normalizeMerchant } from './merchant';

export interface BankPayment {
  id: string;
  direction: 'debit' | 'credit';
  amountMinor: number;
  /** YYYY-MM-DD */
  on: string;
  /** The instant it arrived (ms), or null: pasted and shared messages only have a day. */
  at: number | null;
  /** Who told us: the bank that sent the text, or the app that showed it. */
  via: string | null;
  /** Payee or payer, as the message names them. */
  name: string | null;
  /** What tells payees apart: the name in a common form, else their UPI ID. null: the message has neither. */
  payee: string | null;
  /** Entries the person said this is not. */
  notSame: readonly string[];
  /** Payments the person said this has nothing to do with. */
  apart: readonly string[];
}

export interface LedgerEntry {
  id: string;
  /** What it did to my bank balance: a bill I paid is a debit, whoever shared it. */
  direction: 'debit' | 'credit';
  /** What I paid or got, not my share. */
  amountMinor: number;
  on: string;
  /** Description, merchant, the other person, payees of its messages: whatever a payee's name could be found in. */
  names: readonly string[];
  /** Entered in another currency: the rupees are only what it came to at that day's rate. */
  converted?: boolean;
  /** What the messages that are linked to it, or that it was added from, add up to. Left out: there are none. */
  linkedMinor?: number;
  /** They said nothing is missing. */
  whole?: boolean;
}

export interface Match<E extends LedgerEntry = LedgerEntry> {
  entry: E;
  score: number;
  /** All the payments it takes, in the order they were made. */
  payments: string[];
  /** The entry has a payment already, and this is (a part of) what was still open. */
  rest: boolean;
  /** One payment of the very same amount within a day, and nothing else fits as well: fit for "link all". */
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
/** For what is still open on a bill, from a place its other payment didn't go to. */
const ELSEWHERE = 10;
/** Less than what is still open on a bill, but at the same place. */
const PART_OF_REST = 30;
const SAME_DAY = 30;
const PER_DAY = 5;
const NAME = 25;
/** A sum has more ways to fit by accident than one payment has. */
const SEVERAL = 5;
/** No score reaches ENOUGH further apart than this. */
const MAX_DAYS = 11;
/** ₹20 tea, ₹200 petrol: such amounts repeat all week, so they need a closer day. */
const COMMON = 15;
/** Two candidates this close are as good as each other. */
const TIE = 5;

const MINUTE = 60_000;
/** Payments of one bill, when their sum is on a bill: lunch, and dessert an hour later. */
const ONE_VISIT = 180 * MINUTE;
/** Without a name to go by, or without a bill that proves it, they have to be closer. */
const MOMENTS = 30 * MINUTE;
const ONE_HOUR = 60 * MINUTE;
/** More payments than this in one visit are not one bill, and only so many are tried as a sum. */
const MOST_PARTS = 6;

const dayNumber = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
const isCommon = (minor: number): boolean => minor <= 50_000 && minor % 1000 === 0;
/** How far a typed amount may be off: 5%, at least ₹2. */
const tolerance = (minor: number): number => Math.max(200, minor * 0.05);

const words = (names: readonly (string | null)[]): Set<string> => new Set(names.flatMap((n) => normalizeMerchant(n).split(' ')).filter((w) => w.length >= 3));

/** What its messages leave uncovered, to the paisa. null: no message yet, or nothing to say about it. */
function uncovered(e: LedgerEntry): number | null {
  if (e.linkedMinor === undefined || e.whole || e.converted) return null;
  return Math.max(0, e.amountMinor - e.linkedMinor);
}

/** What is still open on an entry that has a payment, when it's enough to mention: not 1.50 of 500, not 15 of 24,000. */
export function openPart(e: LedgerEntry): number {
  const left = uncovered(e) ?? 0;
  return left >= 1000 && left >= e.amountMinor * 0.01 ? left : 0;
}

// ---- payments that belong together --------------------------------------------------------------

type Company = 'same place' | 'unnamed' | null;

/** Whether two payments could be parts of one bill, by who got them and when. */
function company(a: BankPayment, b: BankPayment, named: number): Company {
  if (a.direction !== b.direction || a.apart.includes(b.id) || b.apart.includes(a.id)) return null;
  if (a.amountMinor === b.amountMinor && a.via !== b.via) return null; // likely one payment that two of them told us about
  const gap = a.at !== null && b.at !== null ? Math.abs(a.at - b.at) : a.on === b.on ? 0 : Infinity;
  if (a.payee && b.payee) {
    if (gap > named) return null;
    const [x, y] = [a.payee.split(' '), b.payee.split(' ')].sort((p, q) => p.length - q.length);
    return x.every((w) => y.includes(w)) ? 'same place' : null; // "swiggy" and "swiggy instamart"
  }
  return gap <= MOMENTS && a.at !== null && b.at !== null ? 'unnamed' : null;
}

const inOrder = (list: readonly BankPayment[]): BankPayment[] => [...list].sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : (a.at ?? 0) - (b.at ?? 0)));

/** Everything that keeps company with the first one (it's sorted by time), at most `most`. */
function companions(sorted: readonly BankPayment[], i: number, most: number, ok: (a: BankPayment, b: BankPayment) => boolean): BankPayment[] {
  const out = [sorted[i]];
  for (let j = i + 1; j < sorted.length && out.length < most; j++) {
    const b = sorted[j];
    if (dayNumber(b.on) - dayNumber(sorted[i].on) > 1) break;
    if (out.every((a) => ok(a, b))) out.push(b);
  }
  return out;
}

/** Every set of two or more payments that could be one bill, if a bill has their sum. */
function possibleSets(payments: readonly BankPayment[]): { parts: BankPayment[]; exactOnly: boolean }[] {
  const sorted = inOrder(payments);
  const out: { parts: BankPayment[]; exactOnly: boolean }[] = [];
  sorted.forEach((first, i) => {
    const near = companions(sorted, i, MOST_PARTS, (a, b) => company(a, b, ONE_VISIT) !== null);
    // All choices that include the first: the ones without it come up when a later payment is first.
    for (let bits = 1; bits < 1 << (near.length - 1); bits++) {
      const parts = [first, ...near.slice(1).filter((_, k) => bits & (1 << k))];
      out.push({ parts, exactOnly: parts.some((p) => !p.payee) });
    }
  });
  return out;
}

/** Payments to one place within the hour that no entry explains: maybe one bill that wasn't added yet. */
export function oneBill(payments: readonly BankPayment[]): string[][] {
  const sorted = inOrder(payments.filter((p) => p.direction === 'debit'));
  const used = new Set<string>();
  const out: string[][] = [];
  sorted.forEach((first, i) => {
    if (used.has(first.id)) return;
    const near = companions(sorted, i, Infinity, (a, b) => !used.has(b.id) && company(a, b, ONE_HOUR) === 'same place');
    for (const p of near) used.add(p.id);
    if (near.length > 1 && near.length <= MOST_PARTS) out.push(near.map((p) => p.id));
  });
  return out;
}

// ---- scoring ------------------------------------------------------------------------------------

/** One payment, or several taken as one. */
interface Unit {
  parts: readonly BankPayment[];
  total: number;
  day: number;
  words: Set<string>;
  exactOnly: boolean;
}

interface Prepared<E> {
  x: E;
  day: number;
  words: Set<string>;
}

const unit = (parts: readonly BankPayment[], exactOnly = false): Unit => ({ parts, total: parts.reduce((a, p) => a + p.amountMinor, 0), day: dayNumber(parts[0].on), words: words(parts.map((p) => p.name)), exactOnly });
const prepEntry = <E extends LedgerEntry>(x: E): Prepared<E> => ({ x, day: dayNumber(x.on), words: words(x.names) });

function amountScore(bank: number, entry: number, converted = false): number {
  const diff = Math.abs(bank - entry);
  if (diff === 0) return SAME_AMOUNT - (isCommon(bank) ? COMMON : 0);
  if (diff < 100) return SAME_RUPEES;
  const fee = bank > entry && diff <= Math.max(200, bank * 0.04);
  const base = fee || converted || entry % 1000 === 0 ? ROUNDED_OR_FEE : ODD;
  return base - (20 * diff) / tolerance(bank);
}

const daysApart = (u: Unit, e: Prepared<LedgerEntry>): number => Math.abs(u.day - e.day);
const sameName = (u: Unit, e: Prepared<LedgerEntry>): boolean => [...u.words].some((w) => e.words.has(w));

/** How well a unit fits an entry, or null when it's out of the question. */
function fit(u: Unit, e: Prepared<LedgerEntry>): number | null {
  if (e.x.direction !== u.parts[0].direction || u.parts.some((p) => p.notSame.includes(e.x.id))) return null;
  const left = uncovered(e.x);
  const days = daysApart(u, e);
  const near = SAME_DAY - PER_DAY * days + (sameName(u, e) ? NAME : 0) - (u.parts.length > 1 ? SEVERAL : 0);
  if (e.x.linkedMinor !== undefined) {
    if (!left) return null;
    if (Math.abs(u.total - left) < 100) return amountScore(u.total, left) + near - (sameName(u, e) ? 0 : ELSEWHERE);
    return u.total < left && u.parts.length === 1 && days <= 1 && sameName(u, e) ? PART_OF_REST + near : null;
  }
  const diff = Math.abs(u.total - e.x.amountMinor);
  if (diff > (u.exactOnly ? 0 : tolerance(u.total))) return null;
  return amountScore(u.total, e.x.amountMinor, e.x.converted) + near;
}

/** The best entry for each payment that has one. Payments that are parts of one bill share their match. */
export function suggestMatches<E extends LedgerEntry>(payments: readonly BankPayment[], entries: readonly E[]): Map<string, Match<E>> {
  const free = entries
    .filter((e) => e.linkedMinor === undefined || !!uncovered(e))
    .map(prepEntry)
    .sort((a, b) => a.day - b.day);
  const units = [...payments.map((p) => unit([p])), ...possibleSets(payments).map((s) => unit(s.parts, s.exactOnly))];
  const pairs: { u: Unit; e: E; score: number; days: number }[] = [];
  for (const u of units) {
    // First entry inside the window (the list is sorted by day).
    let lo = 0;
    for (let hi = free.length; lo < hi; ) {
      const mid = (lo + hi) >> 1;
      if (free[mid].day < u.day - MAX_DAYS) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < free.length && free[i].day <= u.day + MAX_DAYS; i++) {
      const score = fit(u, free[i]);
      if (score !== null && score >= ENOUGH) pairs.push({ u, e: free[i].x, score, days: daysApart(u, free[i]) });
    }
  }
  // Best pairs first; ids settle ties, so every look at the inbox shows the same suggestion.
  const key = (u: Unit) => u.parts.map((p) => p.id).join();
  pairs.sort((a, b) => b.score - a.score || a.u.parts.length - b.u.parts.length || (key(a.u) < key(b.u) ? -1 : key(a.u) > key(b.u) ? 1 : 0) || (a.e.id < b.e.id ? -1 : 1));

  const byPayment = new Map<string, typeof pairs>();
  const byEntry = new Map<string, typeof pairs>();
  const file = (m: typeof byEntry, k: string, pair: (typeof pairs)[number]) => {
    const list = m.get(k);
    if (list) list.push(pair);
    else m.set(k, [pair]);
  };
  for (const pair of pairs) {
    for (const p of pair.u.parts) file(byPayment, p.id, pair);
    file(byEntry, pair.e.id, pair);
  }
  const out = new Map<string, Match<E>>();
  const taken = new Set<string>();
  for (const pair of pairs) {
    const { parts } = pair.u;
    if (taken.has(pair.e.id) || parts.some((p) => out.has(p.id))) continue;
    taken.add(pair.e.id);
    const rest = pair.e.linkedMinor !== undefined;
    const single = parts.length === 1 && !rest && pair.u.total === pair.e.amountMinor && pair.days <= 1;
    const rival = single && [...byPayment.get(parts[0].id)!, ...byEntry.get(pair.e.id)!].some((o) => o !== pair && o.score > pair.score - TIE);
    const match: Match<E> = { entry: pair.e, score: pair.score, payments: parts.map((p) => p.id), rest, sure: single && !rival };
    for (const p of parts) out.set(p.id, match);
  }
  return out;
}

/** Every entry of the payments' direction, the likeliest first: the list to pick another one from. */
export function closestFirst<E extends LedgerEntry>(payments: readonly BankPayment[], entries: readonly E[]): E[] {
  const u = unit(inOrder(payments));
  const score = (x: E): number => {
    const e = prepEntry(x);
    const near = SAME_DAY - PER_DAY * daysApart(u, e) + (sameName(u, e) ? NAME : 0);
    const left = uncovered(x);
    if (x.linkedMinor === undefined) return amountScore(u.total, x.amountMinor, x.converted) + near;
    // It has its payment: only what is open counts, and a full one goes below those that wait for theirs.
    return (left ? amountScore(u.total, left) : -SAME_AMOUNT) + near;
  };
  return entries
    .filter((e) => e.direction === payments[0].direction)
    .map((e) => ({ e, score: score(e) }))
    .sort((a, b) => b.score - a.score || (a.e.id < b.e.id ? -1 : 1))
    .map((x) => x.e);
}
