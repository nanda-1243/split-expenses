/**
 * The Bills inbox beside the ledger: which expense, income or payment a bank message is about, and which
 * friend it could be settling up with. Read when the inbox is drawn, never stored, so it works for messages
 * that came in long ago and follows every edit. Rules: domain/matchPayment.ts.
 *
 * Linking only closes the message (status 'added', result_id = the entry). The entry itself is not touched:
 * it may be shared with a group, and nothing about it changed. Several messages can be linked to one entry
 * (a bill paid in parts); what they add up to is compared with it, so what is still open can be said.
 */
import { and, between, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { normalizeMerchant } from '../../domain/merchant';
import { closestFirst, oneBill, openPart, suggestMatches, type BankPayment, type LedgerEntry, type Match } from '../../domain/matchPayment';
import { minorToDecimalString } from '../../domain/money';
import { bankOf, theirVpa } from '../../domain/sms';
import { emitChange } from '../events';
import { drafts, type Draft } from '../schema';
import type { AppDB } from '../types';
import { draftInstant, draftNotes, draftTime, getDraft, noteOnDraft, resolveDrafts } from './drafts';
import { getBaseCurrency } from './fx';
import { friendBalances } from './ledger';
import { recordSettlement } from './settlements';

export interface HisaabEntry extends LedgerEntry {
  kind: 'expense' | 'discount' | 'income' | 'payment' | 'deposit';
  title: string;
  /** null: personal. */
  groupName: string | null;
  /** The amount as it was entered (amountMinor is in rupees, like the bank's). */
  shownMinor: number;
  currency: string;
}

/** Bank messages are in rupees; a reminder for a bill in dollars has nothing to compare. */
const CURRENCY = 'INR';
/** How far around the message the list to pick from goes when nothing is searched. */
const PICK_DAYS = 45;
const PICK_LIMIT = 40;
/** How many other payments are listed to take along. */
const NEARBY = 8;
const DAY_MS = 86_400_000;

const shiftDay = (iso: string, days: number): string => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** What tells payees apart. A reminder or a shared order may be about the same payment as a text, so it has none. */
function payeeOf(d: Draft): string | null {
  if (d.source === 'recurring' || d.source === 'share') return null;
  const name = normalizeMerchant(d.merchant);
  if (name) return name;
  // A shop's QR code or a phone number: no name, but still the same place.
  return theirVpa(d.rawText ?? '', d.direction);
}

function asPayment(d: Draft): BankPayment {
  const n = draftNotes(d);
  return {
    id: d.id,
    direction: d.direction,
    amountMinor: d.amountMinor,
    on: d.occurredOn,
    at: draftInstant(d),
    via: n.sender ? bankOf(n.sender) : (n.pkg ?? d.source),
    name: d.merchant,
    payee: payeeOf(d),
    notSame: n.notSame ?? [],
    apart: n.apart ?? [],
  };
}

/** A reminder ("rent is due") says nothing about money that moved, unless the bank's message joined it. */
const IS_PAYMENT = sql`(${drafts.source} <> 'recurring' OR instr(${drafts.payloadJson}, '"pairedWith"') > 0)`;
/** The messages an entry was added from, or that were linked to it. */
const linkedTo = (ids: readonly string[]) => and(eq(drafts.status, 'added'), inArray(drafts.resultId, [...ids]), IS_PAYMENT);

interface Linked {
  sum: number;
  /** Nothing can be open: they said so, or it can't be counted. */
  whole: boolean;
  names: string[];
}

/** What is linked to each entry. */
function linkedSums(db: AppDB): Map<string, { debit: Linked; credit: Linked }> {
  const none = (): Linked => ({ sum: 0, whole: false, names: [] });
  const out = new Map<string, { debit: Linked; credit: Linked }>();
  const rows = db.all<{ id: string; m: number; c: string; dir: 'debit' | 'credit'; n: string | null; w: number | null }>(sql`
    SELECT result_id AS id, amount_minor AS m, currency AS c, direction AS dir, merchant AS n, instr(payload_json, '"whole":true') AS w
    FROM drafts WHERE status = 'added' AND result_id IS NOT NULL AND ${IS_PAYMENT}`);
  for (const r of rows) {
    let both = out.get(r.id);
    if (!both) out.set(r.id, (both = { debit: none(), credit: none() }));
    const l = both[r.dir];
    l.sum += r.m;
    if (r.w || r.c !== CURRENCY) l.whole = true;
    if (r.n) l.names.push(r.n);
    // Money the other way on the same entry: not something to subtract from.
    both[r.dir === 'debit' ? 'credit' : 'debit'].whole = true;
  }
  return out;
}

type Which = { from: string; to: string } | { id: string };

/** Everything between two days (or the one entry) that moved money in or out of my account, as far as Hisaab knows. */
function loadEntries(db: AppDB, me: string, which: Which): HisaabEntry[] {
  const base = getBaseCurrency(db);
  const links = linkedSums(db);
  const wanted = (id: SQL, day: SQL): SQL => ('id' in which ? sql`${id} = ${which.id}` : sql`${day} BETWEEN ${which.from} AND ${which.to}`);
  const out: HisaabEntry[] = [];
  const add = (e: Omit<HisaabEntry, 'amountMinor' | 'direction' | 'linkedMinor' | 'whole'>, minor: number, rate: { fx: number; base: string }, linkedAs: (string | null)[]) => {
    const rupees = e.currency === CURRENCY ? minor : rate.base === CURRENCY ? Math.round(minor * rate.fx) : null;
    if (!rupees) return;
    const direction = rupees > 0 ? 'debit' : 'credit';
    const linked = linkedAs.flatMap((id) => (id && links.get(id)?.[direction]) || []);
    out.push({
      ...e,
      amountMinor: Math.abs(rupees),
      direction,
      converted: e.currency !== CURRENCY,
      names: [...e.names, ...linked.flatMap((l) => l.names)],
      ...(linked.length ? { linkedMinor: linked.reduce((a, l) => a + l.sum, 0), whole: linked.some((l) => l.whole) } : {}),
    });
  };

  // What I handed over for a bill, not my share of it. A discount is stored with a minus: money back to me.
  const bills = db.all<{ id: string; m: number; c: string; fx: number; b: string; d: string; t: string; x: string | null; g: string | null }>(sql`
    SELECT e.id, p.amount_minor AS m, e.currency AS c, e.fx_rate_to_base AS fx, e.base_currency AS b, e.spent_on AS d,
           e.description AS t, e.merchant AS x, g.name AS g
    FROM expense_payers p JOIN expenses e ON e.id = p.expense_id LEFT JOIN groups g ON g.id = e.group_id
    WHERE p.person_id = ${me} AND e.deleted_at IS NULL AND ${wanted(sql`e.id`, sql`e.spent_on`)}`);
  for (const r of bills)
    add({ id: r.id, kind: r.m < 0 ? 'discount' : 'expense', on: r.d, title: r.t, names: [r.t, r.x ?? ''], groupName: r.g, shownMinor: Math.abs(r.m), currency: r.c }, r.m, { fx: r.fx, base: r.b }, [r.id]);

  const payments = db.all<{ id: string; m: number; c: string; fx: number; d: string; k: string; n: string | null; src: string | null; g: string | null; f: string; other: string }>(sql`
    SELECT s.id, s.amount_minor AS m, s.currency AS c, s.fx_rate_to_base AS fx, s.settled_on AS d, s.kind AS k, s.note AS n,
           s.source_expense_id AS src, g.name AS g, s.from_person_id AS f, o.display_name AS other
    FROM settlements s LEFT JOIN groups g ON g.id = s.group_id
    JOIN people o ON o.id = CASE WHEN s.from_person_id = ${me} THEN s.to_person_id ELSE s.from_person_id END
    WHERE (s.from_person_id = ${me} OR s.to_person_id = ${me}) AND s.deleted_at IS NULL AND ${wanted(sql`s.id`, sql`s.settled_on`)}`);
  for (const r of payments) {
    const mine = r.f === me;
    const deposit = r.k === 'deposit';
    const title = deposit ? (mine ? `You gave ${r.other} a deposit` : `${r.other} gave you a deposit`) : mine ? `You paid ${r.other}` : `${r.other} paid you`;
    // A deposit may have been an expense first, added from the message then.
    add({ id: r.id, kind: deposit ? 'deposit' : 'payment', on: r.d, title, names: [r.other, r.n ?? ''], groupName: r.g, shownMinor: r.m, currency: r.c }, mine ? r.m : -r.m, { fx: r.fx, base }, [r.id, r.src]);
  }

  const money = db.all<{ id: string; m: number; c: string; fx: number; d: string; t: string; s: string | null }>(sql`
    SELECT id, amount_minor AS m, currency AS c, fx_rate_to_base AS fx, received_on AS d, description AS t, source AS s
    FROM incomes WHERE deleted_at IS NULL AND ${wanted(sql`id`, sql`received_on`)}`);
  for (const r of money) add({ id: r.id, kind: 'income', on: r.d, title: r.t, names: [r.t, r.s ?? ''], groupName: null, shownMinor: r.m, currency: r.c }, -r.m, { fx: r.fx, base }, [r.id]);
  return out;
}

/** The entry each waiting message is most likely about. Messages without one are not in the map. */
export function matchDrafts(db: AppDB, me: string, list: readonly Draft[]): Map<string, Match<HisaabEntry>> {
  const payments = list.filter((d) => d.currency === CURRENCY).map(asPayment);
  if (payments.length === 0) return new Map();
  let [from, to] = [payments[0].on, payments[0].on];
  for (const p of payments) {
    if (p.on < from) from = p.on;
    if (p.on > to) to = p.on;
  }
  return suggestMatches(payments, loadEntries(db, me, { from: shiftDay(from, -15), to: shiftDay(to, 15) }));
}

/**
 * Payments to one place within the hour that nothing in Hisaab explains: maybe one bill that wasn't added
 * yet. Not the ones that look like paying a friend back; each of those is recorded with that friend.
 */
export function oneNewBill(list: readonly Draft[], matches: ReadonlyMap<string, unknown>, hints: ReadonlyMap<string, unknown>): string[][] {
  return oneBill(list.filter((d) => d.currency === CURRENCY && !matches.has(d.id) && !hints.has(d.id)).map(asPayment));
}

/**
 * Entries to pick from by hand: around the day of the message (or messages that are one payment), the
 * likeliest first; with a search, all of them. Ones that have a message already are listed too.
 */
export function pickList(db: AppDB, me: string, list: readonly Draft[], search = ''): HisaabEntry[] {
  const q = search.trim().toLowerCase();
  const day = list[0].occurredOn;
  const all = loadEntries(db, me, q ? { from: '0000-01-01', to: '9999-12-31' } : { from: shiftDay(day, -PICK_DAYS), to: shiftDay(day, PICK_DAYS) });
  const digits = q.replace(/[,₹\s]/g, '');
  const hit = (e: HisaabEntry) =>
    [e.title, e.groupName ?? '', ...e.names].some((n) => n.toLowerCase().includes(q)) || (/^\d/.test(digits) && minorToDecimalString(e.shownMinor, e.currency).startsWith(digits));
  return closestFirst(list.map(asPayment), q ? all.filter(hit) : all).slice(0, PICK_LIMIT);
}

export function linkDrafts(db: AppDB, links: readonly { draftId: string; entryId: string }[]): void {
  resolveDrafts(db, links.map((l) => ({ id: l.draftId, resultId: l.entryId })), 'added');
}

const withNew = (known: readonly string[] | undefined, more: readonly string[]): string[] => [...new Set([...(known ?? []), ...more])];

/** "It's a new one": don't suggest this entry for these messages again. */
export function sayNotSame(db: AppDB, draftIds: readonly string[], entryId: string): void {
  changeNotes(db, draftIds, (d) => ({ notSame: withNew(draftNotes(d).notSame, [entryId]) }));
}

/** "They're separate": don't take these messages for one payment again. */
export function sayApart(db: AppDB, draftIds: readonly string[]): void {
  changeNotes(db, draftIds, (d) => ({ apart: withNew(draftNotes(d).apart, draftIds.filter((id) => id !== d.id)) }));
}

function changeNotes(db: AppDB, draftIds: readonly string[], change: (d: Draft) => Parameters<typeof noteOnDraft>[2]): void {
  db.transaction((tx) => {
    for (const id of draftIds) {
      const d = tx.select().from(drafts).where(eq(drafts.id, id)).get();
      if (d) noteOnDraft(tx, id, change(d));
    }
  });
  emitChange('drafts');
}

// ---- the payments behind an entry ---------------------------------------------------------------

export interface BillPayments {
  entry: HisaabEntry;
  /** Linked to it, the first one first. */
  payments: Draft[];
  /** What they don't cover. 0: nothing that's worth mentioning. */
  openMinor: number;
  /** They said nothing is missing. */
  whole: boolean;
  /** Others of about that day that could belong to it, the likeliest first; dismissed ones too. */
  more: Draft[];
}

const byTime = (a: Draft, b: Draft): number => (a.occurredOn < b.occurredOn ? -1 : a.occurredOn > b.occurredOn ? 1 : (draftInstant(a) ?? 0) - (draftInstant(b) ?? 0) || (a.createdAt < b.createdAt ? -1 : 1));

/** Which bank messages are behind an entry, and what is still open. null: it's gone, or I didn't pay it. */
export function billPayments(db: AppDB, me: string, entryId: string): BillPayments | null {
  const [entry] = loadEntries(db, me, { id: entryId });
  if (!entry) return null;
  const payments = db.select().from(drafts).where(linkedTo(idsOf(db, entryId))).all().sort(byTime);
  const openMinor = openPart(entry);
  const near = { direction: entry.direction, on: payments[0]?.occurredOn ?? entry.on, at: payments.length ? draftInstant(payments[0]) : null, payees: payments.map(payeeOf), openMinor };
  return { entry, payments, openMinor, whole: payments.some((d) => draftNotes(d).whole), more: around(db, near) };
}

/** A deposit may have been an expense first, and its messages linked to that. */
function idsOf(db: AppDB, entryId: string): string[] {
  const src = db.get<{ s: string | null }>(sql`SELECT source_expense_id AS s FROM settlements WHERE id = ${entryId}`)?.s;
  return src ? [entryId, src] : [entryId];
}

/** Other payments of about the same day as these, to take along: the same payee first, then by time. */
export function nearbyPayments(db: AppDB, list: readonly Draft[]): Draft[] {
  const [first] = [...list].sort(byTime);
  return around(db, { direction: first.direction, on: first.occurredOn, at: draftInstant(first), payees: list.map(payeeOf), openMinor: 0 }, list.map((d) => d.id));
}

function around(db: AppDB, near: { direction: Draft['direction']; on: string; at: number | null; payees: (string | null)[]; openMinor: number }, except: readonly string[] = []): Draft[] {
  const rank = (d: Draft): number => {
    const at = draftInstant(d);
    const payee = payeeOf(d);
    const gap = at !== null && near.at !== null ? Math.abs(at - near.at) : d.occurredOn === near.on ? DAY_MS / 2 : DAY_MS;
    return gap - (d.amountMinor === near.openMinor ? 4 * DAY_MS : 0) - (payee && near.payees.includes(payee) ? 2 * DAY_MS : 0);
  };
  return db
    .select()
    .from(drafts)
    .where(and(inArray(drafts.status, ['pending', 'dismissed']), eq(drafts.direction, near.direction), eq(drafts.currency, CURRENCY), IS_PAYMENT, between(drafts.occurredOn, shiftDay(near.on, -1), shiftDay(near.on, 1))))
    .all()
    .filter((d) => !except.includes(d.id))
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, NEARBY);
}

/** "That's all of it": the rest was cash, a tip, or typed wrong. Nothing is open on the entry then. */
export function sayWhole(db: AppDB, entryId: string, whole: boolean): void {
  const ids = db.select({ id: drafts.id }).from(drafts).where(linkedTo(idsOf(db, entryId))).all().map((d) => d.id);
  changeNotes(db, ids, () => ({ whole: whole || undefined }));
}

// ---- settling up --------------------------------------------------------------------------------

export interface SettleWith {
  personId: string;
  name: string;
  groupId: string;
  groupName: string;
  from: string;
  to: string;
  /** What is open between us in that direction, in that group. 0: nothing. */
  debtMinor: number;
}

interface Friend extends SettleWith {
  upiVpa: string | null;
  /** All rupee debts in that direction (one per group). */
  debts: { groupId: string; groupName: string; amountMinor: number }[];
}

function friends(db: AppDB, me: string, direction: Draft['direction']): Friend[] {
  const groupName = new Map(db.all<{ id: string; name: string }>(sql`SELECT id, name FROM groups`).map((g) => [g.id, g.name]));
  return friendBalances(db, me)
    .map((f): Friend | null => {
      const debts = f.debts.filter((d) => d.currency === CURRENCY && (direction === 'debit' ? d.from : d.to) === me);
      const groupId = debts[0]?.groupId ?? f.debts[0]?.groupId ?? f.sharedGroupIds[0];
      if (!groupId) return null;
      const [from, to] = direction === 'debit' ? [me, f.personId] : [f.personId, me];
      return { personId: f.personId, name: f.name, groupId, groupName: groupName.get(groupId) ?? '', from, to, debtMinor: debts[0]?.amountMinor ?? 0, upiVpa: f.upiVpa, debts };
    })
    .filter((f): f is Friend => f !== null);
}

const strip = ({ upiVpa: _u, debts: _d, ...f }: Friend): SettleWith => f;

/** Everyone I share a group with; an open balance in that direction first, the largest on top. */
export function friendsToSettleWith(db: AppDB, me: string, direction: Draft['direction']): SettleWith[] {
  return friends(db, me, direction)
    .map(strip)
    .sort((a, b) => b.debtMinor - a.debtMinor || a.name.localeCompare(b.name));
}

/**
 * Messages that look like settling up: a balance is open in that direction, and the message has the
 * friend's UPI ID, their name, or exactly the amount that is open. With two friends to choose from there
 * is no hint; the person can still pick someone.
 */
export function settleHints(db: AppDB, me: string, list: readonly Draft[]): Map<string, SettleWith> {
  const open = { debit: friends(db, me, 'debit').filter((f) => f.debts.length), credit: friends(db, me, 'credit').filter((f) => f.debts.length) };
  const wordsOf = new Map([...open.debit, ...open.credit].map((f) => [f.personId, normalizeMerchant(f.name).split(' ').filter((w) => w.length >= 3)]));
  const out = new Map<string, SettleWith>();
  for (const d of list) {
    if (d.currency !== CURRENCY || d.source === 'recurring') continue;
    const text = (d.rawText ?? '').toLowerCase();
    const payee = new Set(normalizeMerchant(d.merchant).split(' '));
    const tests: ((f: Friend) => boolean)[] = [
      (f) => !!f.upiVpa && text.includes(f.upiVpa.toLowerCase()),
      (f) => wordsOf.get(f.personId)!.some((w) => payee.has(w)),
      (f) => f.debts.some((x) => x.amountMinor === d.amountMinor),
    ];
    for (const test of tests) {
      const found = open[d.direction].filter(test);
      if (found.length === 0) continue;
      if (found.length === 1) {
        const f = found[0];
        const debt = f.debts.find((x) => x.amountMinor === d.amountMinor) ?? f.debts[0];
        out.set(d.id, { ...strip(f), groupId: debt.groupId, groupName: debt.groupName, debtMinor: debt.amountMinor });
      }
      break;
    }
  }
  return out;
}

/** Record messages as one payment between friends, on the day and time of the first, and close them. Returns the payment's id. */
export function settleFromDrafts(db: AppDB, draftIds: readonly string[], p: { groupId: string; from: string; to: string; amountMinor: number }): string {
  const list = draftIds.map((id) => getDraft(db, id));
  if (!list.length || !list.every((d): d is Draft => !!d && d.status !== 'added')) throw new Error('This message was already dealt with');
  list.sort(byTime);
  const upi = list.some((d) => draftNotes(d).via === 'notification' || /\bupi\b|@/i.test(d.rawText ?? ''));
  const id = recordSettlement(db, {
    groupId: p.groupId,
    fromPersonId: p.from,
    toPersonId: p.to,
    amountMinor: p.amountMinor,
    currency: CURRENCY,
    method: upi ? 'upi' : 'bank',
    settledOn: list[0].occurredOn,
    settledTime: draftTime(list[0]),
    externalRef: list.map((d) => d.reference).filter(Boolean).join(', ') || null,
  });
  linkDrafts(db, list.map((d) => ({ draftId: d.id, entryId: id })));
  return id;
}
