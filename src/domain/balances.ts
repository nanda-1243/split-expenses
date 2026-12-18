/**
 * Balance derivation. Balances are NEVER stored; they are always recomputed
 * from the ledger (expenses + settlements). That is what makes editing or
 * deleting an old (even already-settled) expense safe: the numbers simply
 * re-derive.
 */
import type { CurrencyCode } from './money';
import { allocate } from './money';
import { simplifyDebts, type Transfer } from './simplify';

export interface LedgerExpense {
  id: string;
  groupId: string | null;
  currency: CurrencyCode;
  payers: { personId: string; amountMinor: number }[];
  splits: { personId: string; amountMinor: number }[];
}

export interface LedgerSettlement {
  id: string;
  groupId: string | null;
  currency: CurrencyCode;
  fromPersonId: string; // who paid money
  toPersonId: string; // who received it
  amountMinor: number;
}

export interface Debt extends Transfer {
  currency: CurrencyCode;
}

/** currency -> personId -> net (positive = is owed money). */
export type NetBalances = Map<CurrencyCode, Map<string, number>>;

/**
 * net(person) = paid - owed + settlementsSent - settlementsReceived
 * O(E * (P + S)) where P/S = payers/splits per expense.
 */
export function netBalances(expenses: LedgerExpense[], settlements: LedgerSettlement[]): NetBalances {
  const out: NetBalances = new Map();
  const bucket = (c: CurrencyCode) => {
    let m = out.get(c);
    if (!m) out.set(c, (m = new Map()));
    return m;
  };
  const add = (m: Map<string, number>, id: string, v: number) => m.set(id, (m.get(id) ?? 0) + v);

  for (const e of expenses) {
    const m = bucket(e.currency);
    for (const p of e.payers) add(m, p.personId, p.amountMinor);
    for (const s of e.splits) add(m, s.personId, -s.amountMinor);
  }
  for (const s of settlements) {
    const m = bucket(s.currency);
    add(m, s.fromPersonId, s.amountMinor); // paying off debt raises your balance
    add(m, s.toPersonId, -s.amountMinor);
  }
  return out;
}

/**
 * Who owes whom within ONE expense. Each person's position in the expense is
 * net = paid - share. Debtors (net < 0) are matched to creditors (net > 0)
 * proportionally to each creditor's REMAINING capacity. Allocating against
 * the remaining capacity, rather than the original amounts, conserves both margins
 * exactly: every debtor pays exactly their deficit and every creditor
 * receives exactly their surplus, with no rounding drift. (Per-split
 * proportional rounding can attribute 2001 paise to someone who paid 2000.)
 */
export function expenseAttribution(e: LedgerExpense): Transfer[] {
  const net = new Map<string, number>();
  for (const p of e.payers) net.set(p.personId, (net.get(p.personId) ?? 0) + p.amountMinor);
  for (const s of e.splits) net.set(s.personId, (net.get(s.personId) ?? 0) - s.amountMinor);
  const byId = (a: [string, number], b: [string, number]) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  const creditors = [...net].filter(([, v]) => v > 0).sort(byId);
  const debtors = [...net].filter(([, v]) => v < 0).sort(byId);
  const remaining = creditors.map(([, v]) => v);
  const out: Transfer[] = [];
  for (const [debtor, v] of debtors) {
    const live = remaining.map((r, i) => [r, i] as const).filter(([r]) => r > 0);
    const parts = allocate(-v, live.map(([r]) => r));
    parts.forEach((amt, k) => {
      const i = live[k][1];
      remaining[i] -= amt;
      if (amt > 0) out.push({ from: debtor, to: creditors[i][0], amountMinor: amt });
    });
  }
  return out;
}

/**
 * Non-simplified "who owes whom", as recorded: per-expense attribution
 * (above), then opposite directions between each pair are netted.
 */
export function pairwiseDebts(expenses: LedgerExpense[], settlements: LedgerSettlement[]): Debt[] {
  // key: currency|debtor|creditor -> amount
  const owed = new Map<string, number>();
  const add = (cur: string, from: string, to: string, v: number) => {
    if (from === to || v === 0) return;
    const k = `${cur}|${from}|${to}`;
    owed.set(k, (owed.get(k) ?? 0) + v);
  };

  for (const e of expenses) {
    for (const t of expenseAttribution(e)) add(e.currency, t.from, t.to, t.amountMinor);
  }
  for (const s of settlements) add(s.currency, s.toPersonId, s.fromPersonId, s.amountMinor);

  // Net opposite directions.
  const result: Debt[] = [];
  const done = new Set<string>();
  for (const [k, v] of owed) {
    if (done.has(k)) continue;
    const [cur, a, b] = k.split('|');
    const reverseKey = `${cur}|${b}|${a}`;
    done.add(k).add(reverseKey);
    const net = v - (owed.get(reverseKey) ?? 0);
    if (net > 0) result.push({ currency: cur, from: a, to: b, amountMinor: net });
    else if (net < 0) result.push({ currency: cur, from: b, to: a, amountMinor: -net });
  }
  return sortDebts(result);
}

/** The debts a group shows: simplified (default) or as-recorded. */
export function groupDebts(
  expenses: LedgerExpense[],
  settlements: LedgerSettlement[],
  simplify: boolean,
): Debt[] {
  if (!simplify) return pairwiseDebts(expenses, settlements);
  const out: Debt[] = [];
  for (const [currency, balances] of netBalances(expenses, settlements)) {
    for (const t of simplifyDebts(balances)) out.push({ ...t, currency });
  }
  return sortDebts(out);
}

/**
 * From "my" point of view, collapse debts (possibly across many groups) into
 * one number per counterparty per currency. Positive = they owe me.
 */
export function counterpartyBalances(me: string, debts: Debt[]): Map<string, Map<CurrencyCode, number>> {
  const out = new Map<string, Map<CurrencyCode, number>>();
  const add = (person: string, cur: string, v: number) => {
    let m = out.get(person);
    if (!m) out.set(person, (m = new Map()));
    const next = (m.get(cur) ?? 0) + v;
    if (next === 0) m.delete(cur);
    else m.set(cur, next);
    if (m.size === 0) out.delete(person);
  };
  for (const d of debts) {
    if (d.to === me) add(d.from, d.currency, d.amountMinor);
    else if (d.from === me) add(d.to, d.currency, -d.amountMinor);
  }
  return out;
}

/**
 * Totals for the dashboard header: { owedToMe, iOwe } per currency.
 * Computed from per-friend nets, so "I owe Asha 100 in Goa trip, Asha owes me
 * 300 in Flat" shows as owed 200, like the friends list.
 */
export function myTotals(
  counterparties: Map<string, Map<CurrencyCode, number>>,
): Map<CurrencyCode, { owedToMe: number; iOwe: number }> {
  const out = new Map<CurrencyCode, { owedToMe: number; iOwe: number }>();
  for (const perCurrency of counterparties.values()) {
    for (const [cur, v] of perCurrency) {
      let t = out.get(cur);
      if (!t) out.set(cur, (t = { owedToMe: 0, iOwe: 0 }));
      if (v > 0) t.owedToMe += v;
      else t.iOwe += -v;
    }
  }
  return out;
}

export function sortDebts(d: Debt[]): Debt[] {
  return d.sort((x, y) => y.amountMinor - x.amountMinor || (x.from + x.to < y.from + y.to ? -1 : 1));
}
