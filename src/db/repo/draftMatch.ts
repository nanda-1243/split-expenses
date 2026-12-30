/**
 * The Bills inbox beside the ledger: which expense, income or payment a bank message is about, and which
 * friend it could be settling up with. Read when the inbox is drawn, never stored, so it works for messages
 * that came in long ago and follows every edit. Rules: domain/matchPayment.ts.
 *
 * Linking only closes the message (status 'added', result_id = the entry). The entry itself is not touched:
 * it may be shared with a group, and nothing about it changed.
 */
import { eq, sql } from 'drizzle-orm';
import { normalizeMerchant } from '../../domain/merchant';
import { closestFirst, suggestMatches, type BankPayment, type LedgerEntry, type Match } from '../../domain/matchPayment';
import { minorToDecimalString } from '../../domain/money';
import { emitChange } from '../events';
import { drafts, type Draft } from '../schema';
import type { AppDB } from '../types';
import { draftTime, getDraft, resolveDrafts } from './drafts';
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

const shiftDay = (iso: string, days: number): string => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

function notes(d: Pick<Draft, 'payloadJson'>): { notSame?: string[] } & Record<string, unknown> {
  try {
    const v = JSON.parse(d.payloadJson ?? 'null') as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const asPayment = (d: Draft): BankPayment => ({ id: d.id, direction: d.direction, amountMinor: d.amountMinor, on: d.occurredOn, name: d.merchant, notSame: notes(d).notSame ?? [] });

/** Everything between two days that moved money in or out of my account, as far as Hisaab knows. */
function loadEntries(db: AppDB, me: string, from: string, to: string): HisaabEntry[] {
  const base = getBaseCurrency(db);
  const linkedIds = new Set(db.all<{ id: string }>(sql`SELECT result_id AS id FROM drafts WHERE status = 'added' AND result_id IS NOT NULL`).map((r) => r.id));
  const out: HisaabEntry[] = [];
  const add = (e: Omit<HisaabEntry, 'amountMinor' | 'direction' | 'linked'>, minor: number, rate: { fx: number; base: string }, linkedAs: (string | null)[]) => {
    const rupees = e.currency === CURRENCY ? minor : rate.base === CURRENCY ? Math.round(minor * rate.fx) : null;
    if (!rupees) return;
    out.push({ ...e, amountMinor: Math.abs(rupees), direction: rupees > 0 ? 'debit' : 'credit', converted: e.currency !== CURRENCY, linked: linkedAs.some((id) => id !== null && linkedIds.has(id)) });
  };

  // What I handed over for a bill, not my share of it. A discount is stored with a minus: money back to me.
  const bills = db.all<{ id: string; m: number; c: string; fx: number; b: string; d: string; t: string; x: string | null; g: string | null }>(sql`
    SELECT e.id, p.amount_minor AS m, e.currency AS c, e.fx_rate_to_base AS fx, e.base_currency AS b, e.spent_on AS d,
           e.description AS t, e.merchant AS x, g.name AS g
    FROM expense_payers p JOIN expenses e ON e.id = p.expense_id LEFT JOIN groups g ON g.id = e.group_id
    WHERE p.person_id = ${me} AND e.deleted_at IS NULL AND e.spent_on BETWEEN ${from} AND ${to}`);
  for (const r of bills)
    add({ id: r.id, kind: r.m < 0 ? 'discount' : 'expense', on: r.d, title: r.t, names: [r.t, r.x ?? ''], groupName: r.g, shownMinor: Math.abs(r.m), currency: r.c }, r.m, { fx: r.fx, base: r.b }, [r.id]);

  const payments = db.all<{ id: string; m: number; c: string; fx: number; d: string; k: string; n: string | null; src: string | null; g: string | null; f: string; other: string }>(sql`
    SELECT s.id, s.amount_minor AS m, s.currency AS c, s.fx_rate_to_base AS fx, s.settled_on AS d, s.kind AS k, s.note AS n,
           s.source_expense_id AS src, g.name AS g, s.from_person_id AS f, o.display_name AS other
    FROM settlements s LEFT JOIN groups g ON g.id = s.group_id
    JOIN people o ON o.id = CASE WHEN s.from_person_id = ${me} THEN s.to_person_id ELSE s.from_person_id END
    WHERE (s.from_person_id = ${me} OR s.to_person_id = ${me}) AND s.deleted_at IS NULL AND s.settled_on BETWEEN ${from} AND ${to}`);
  for (const r of payments) {
    const mine = r.f === me;
    const deposit = r.k === 'deposit';
    const title = deposit ? (mine ? `You gave ${r.other} a deposit` : `${r.other} gave you a deposit`) : mine ? `You paid ${r.other}` : `${r.other} paid you`;
    // A deposit may have been an expense first, added from the message then.
    add({ id: r.id, kind: deposit ? 'deposit' : 'payment', on: r.d, title, names: [r.other, r.n ?? ''], groupName: r.g, shownMinor: r.m, currency: r.c }, mine ? r.m : -r.m, { fx: r.fx, base }, [r.id, r.src]);
  }

  const money = db.all<{ id: string; m: number; c: string; fx: number; d: string; t: string; s: string | null }>(sql`
    SELECT id, amount_minor AS m, currency AS c, fx_rate_to_base AS fx, received_on AS d, description AS t, source AS s
    FROM incomes WHERE deleted_at IS NULL AND received_on BETWEEN ${from} AND ${to}`);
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
  return suggestMatches(payments, loadEntries(db, me, shiftDay(from, -15), shiftDay(to, 15)));
}

/**
 * Entries to pick from by hand: around the message's day, the likeliest first; with a search, all of them.
 * Ones that are linked to another message are listed too (one bill, paid in two goes), marked as such.
 */
export function pickList(db: AppDB, me: string, d: Draft, search = ''): HisaabEntry[] {
  const q = search.trim().toLowerCase();
  const all = q ? loadEntries(db, me, '0000-01-01', '9999-12-31') : loadEntries(db, me, shiftDay(d.occurredOn, -PICK_DAYS), shiftDay(d.occurredOn, PICK_DAYS));
  const digits = q.replace(/[,₹\s]/g, '');
  const hit = (e: HisaabEntry) =>
    [e.title, e.groupName ?? '', ...e.names].some((n) => n.toLowerCase().includes(q)) || (/^\d/.test(digits) && minorToDecimalString(e.shownMinor, e.currency).startsWith(digits));
  return closestFirst(asPayment(d), q ? all.filter(hit) : all).slice(0, PICK_LIMIT);
}

export function linkDrafts(db: AppDB, links: readonly { draftId: string; entryId: string }[]): void {
  resolveDrafts(db, links.map((l) => ({ id: l.draftId, resultId: l.entryId })), 'added');
}

/** "It's a new one": don't suggest this entry for this message again. */
export function sayNotSame(db: AppDB, draftId: string, entryId: string): void {
  const d = getDraft(db, draftId);
  if (!d) return;
  const known = notes(d);
  db.update(drafts)
    .set({ payloadJson: JSON.stringify({ ...known, notSame: [...new Set([...(known.notSame ?? []), entryId])] }) })
    .where(eq(drafts.id, draftId))
    .run();
  emitChange('drafts');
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

/** Record a message as a payment between friends, on its own day and time, and close it. Returns the payment's id. */
export function settleFromDraft(db: AppDB, draftId: string, p: { groupId: string; from: string; to: string; amountMinor: number }): string {
  const d = getDraft(db, draftId);
  if (!d || d.status !== 'pending') throw new Error('This message was already dealt with');
  const { via } = notes(d);
  const upi = via === 'notification' || /\bupi\b|@/i.test(d.rawText ?? '');
  const id = recordSettlement(db, {
    groupId: p.groupId,
    fromPersonId: p.from,
    toPersonId: p.to,
    amountMinor: p.amountMinor,
    currency: CURRENCY,
    method: upi ? 'upi' : 'bank',
    settledOn: d.occurredOn,
    settledTime: draftTime(d),
    externalRef: d.reference,
  });
  linkDrafts(db, [{ draftId, entryId: id }]);
  return id;
}
