/**
 * Group Summary tab + group CSV export. Read-only.
 *
 * Statement per member, in one currency (the group's default unless asked):
 *   A  paid           what they paid for group expenses
 *   B  share          their share of those expenses
 *   C  settled paid   payments to other members they made (settle-ups and deposits)
 *   D  settled recv   payments from other members they received (settle-ups and deposits)
 *   final = A − B + C − D   (+ = gets money back, − = owes)
 * This is exactly netBalances() from the ledger, broken into its parts, so
 * the Summary tab and the Balances tab can never disagree.
 */
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { toCsv } from '../../domain/csv';
import { minorToDecimalString } from '../../domain/money';
import { listExpenses, type ExpenseListItem } from '../repo/expenses';
import { categories, expensePayers, expenseSplits, expenses, groupMembers, groups, people, settlements } from '../schema';
import type { AppDB } from '../types';

export interface MemberStatement {
  personId: string;
  name: string;
  /** False for people removed from the group who still appear in its history. */
  isMember: boolean;
  paidMinor: number; // A
  shareMinor: number; // B
  settledPaidMinor: number; // C
  settledReceivedMinor: number; // D
  depositPaidMinor: number; // part of C
  depositReceivedMinor: number; // part of D
  finalBalanceMinor: number; // A − B + C − D
}

export interface CategoryTotal {
  categoryId: string;
  name: string;
  emoji: string;
  color: string;
  amountMinor: number;
}

export interface GroupSummary {
  groupId: string;
  currency: string;
  /** Every currency used in this group (the UI shows a switcher when > 1). */
  currencies: string[];
  /** Sum of expense amounts; settlements are money moving, not spending. */
  totalSpendMinor: number;
  expenseCount: number;
  byCategory: CategoryTotal[];
  /** Spend per day (feed to dayWiseTotals for trip/all/custom views); dayExpenses has what is behind one. */
  dayRows: { spentOn: string; amountMinor: number }[];
  members: MemberStatement[];
}

export function groupSummary(db: AppDB, groupId: string, currency?: string): GroupSummary | null {
  const group = db.select().from(groups).where(eq(groups.id, groupId)).get();
  if (!group) return null;

  const live = and(eq(expenses.groupId, groupId), isNull(expenses.deletedAt));
  const currencies = [
    ...new Set([
      ...db.selectDistinct({ c: expenses.currency }).from(expenses).where(live).all().map((r) => r.c),
      ...db
        .selectDistinct({ c: settlements.currency })
        .from(settlements)
        .where(and(eq(settlements.groupId, groupId), isNull(settlements.deletedAt)))
        .all()
        .map((r) => r.c),
    ]),
  ].sort();
  const cur = currency ?? (currencies.length === 0 || currencies.includes(group.defaultCurrency) ? group.defaultCurrency : currencies[0]);
  const inCur = and(live, eq(expenses.currency, cur));

  const totals = db
    .select({ total: sql<number>`coalesce(sum(${expenses.amountMinor}), 0)`, n: sql<number>`count(*)` })
    .from(expenses)
    .where(inCur)
    .get()!;

  const byCategory = db
    .select({
      categoryId: categories.id,
      name: categories.name,
      emoji: categories.icon,
      color: categories.color,
      amountMinor: sql<number>`sum(${expenses.amountMinor})`,
    })
    .from(expenses)
    .innerJoin(categories, eq(categories.id, expenses.categoryId))
    .where(inCur)
    .groupBy(categories.id)
    .orderBy(sql`sum(${expenses.amountMinor}) desc`, asc(categories.name))
    .all();

  const dayRows = db
    .select({ spentOn: expenses.spentOn, amountMinor: sql<number>`sum(${expenses.amountMinor})` })
    .from(expenses)
    .where(inCur)
    .groupBy(expenses.spentOn)
    .orderBy(asc(expenses.spentOn))
    .all();

  const paid = db
    .select({ personId: expensePayers.personId, v: sql<number>`sum(${expensePayers.amountMinor})` })
    .from(expensePayers)
    .innerJoin(expenses, eq(expenses.id, expensePayers.expenseId))
    .where(inCur)
    .groupBy(expensePayers.personId)
    .all();
  const share = db
    .select({ personId: expenseSplits.personId, v: sql<number>`sum(${expenseSplits.amountMinor})` })
    .from(expenseSplits)
    .innerJoin(expenses, eq(expenses.id, expenseSplits.expenseId))
    .where(inCur)
    .groupBy(expenseSplits.personId)
    .all();
  const liveSettlements = and(eq(settlements.groupId, groupId), isNull(settlements.deletedAt), eq(settlements.currency, cur));
  const depositSum = sql<number>`sum(case when ${settlements.kind} = 'deposit' then ${settlements.amountMinor} else 0 end)`;
  const sentRows = db
    .select({ personId: settlements.fromPersonId, v: sql<number>`sum(${settlements.amountMinor})`, dep: depositSum })
    .from(settlements)
    .where(liveSettlements)
    .groupBy(settlements.fromPersonId)
    .all();
  const recvRows = db
    .select({ personId: settlements.toPersonId, v: sql<number>`sum(${settlements.amountMinor})`, dep: depositSum })
    .from(settlements)
    .where(liveSettlements)
    .groupBy(settlements.toPersonId)
    .all();

  const memberIds = new Set(
    db
      .select({ personId: groupMembers.personId })
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, groupId), isNull(groupMembers.deletedAt)))
      .all()
      .map((r) => r.personId),
  );
  const toMap = (rows: { personId: string; v: number }[]) => new Map(rows.map((r) => [r.personId, Number(r.v)]));
  const A = toMap(paid);
  const B = toMap(share);
  const C = toMap(sentRows);
  const D = toMap(recvRows);
  const depPaid = toMap(sentRows.map((r) => ({ personId: r.personId, v: r.dep })));
  const depRecv = toMap(recvRows.map((r) => ({ personId: r.personId, v: r.dep })));
  const everyone = [...new Set([...memberIds, ...A.keys(), ...B.keys(), ...C.keys(), ...D.keys()])];
  const names = new Map(
    (everyone.length ? db.select({ id: people.id, name: people.displayName }).from(people).where(inArray(people.id, everyone)).all() : []).map(
      (p) => [p.id, p.name],
    ),
  );

  const members: MemberStatement[] = everyone
    .map((personId) => {
      const a = A.get(personId) ?? 0;
      const b = B.get(personId) ?? 0;
      const c = C.get(personId) ?? 0;
      const d = D.get(personId) ?? 0;
      return {
        personId,
        name: names.get(personId) ?? 'Someone',
        isMember: memberIds.has(personId),
        paidMinor: a,
        shareMinor: b,
        settledPaidMinor: c,
        settledReceivedMinor: d,
        depositPaidMinor: depPaid.get(personId) ?? 0,
        depositReceivedMinor: depRecv.get(personId) ?? 0,
        finalBalanceMinor: a - b + c - d,
      };
    })
    .sort((x, y) => Number(y.isMember) - Number(x.isMember) || x.name.localeCompare(y.name));

  return {
    groupId,
    currency: cur,
    currencies,
    totalSpendMinor: Number(totals.total),
    expenseCount: Number(totals.n),
    byCategory: byCategory.map((c) => ({ ...c, amountMinor: Number(c.amountMinor) })),
    dayRows: dayRows.map((r) => ({ spentOn: r.spentOn, amountMinor: Number(r.amountMinor) })),
    members,
  };
}

/**
 * The expenses behind one of groupSummary's dayRows. They add up to its amount: discounts are in with
 * their minus, payments and deposits aren't spending and are in neither.
 */
export function dayExpenses(db: AppDB, me: string, groupId: string, currency: string, date: string): ExpenseListItem[] {
  return listExpenses(db, me, { groupId, currency, spentOn: date, limit: 5000 });
}

export interface GroupMonth {
  /** YYYY-MM */
  ym: string;
  /** What the group spent that month; below zero when refunds outweigh the bills. */
  totalMinor: number;
  /** `personId`'s share of those expenses, whoever paid. */
  shareMinor: number;
  expenseCount: number;
}

/**
 * Spending per calendar month in one currency, oldest first; months without expenses are left out.
 * Counts what groupSummary counts, so the months add up to its totalSpendMinor and to that
 * member's shareMinor: discounts come off, settle-ups and deposits aren't spending.
 */
export function groupMonths(db: AppDB, groupId: string, currency: string, personId: string): GroupMonth[] {
  const ym = sql<string>`substr(${expenses.spentOn}, 1, 7)`;
  const inCur = and(eq(expenses.groupId, groupId), isNull(expenses.deletedAt), eq(expenses.currency, currency));
  const shares = new Map(
    db
      .select({ ym, v: sql<number>`sum(${expenseSplits.amountMinor})` })
      .from(expenseSplits)
      .innerJoin(expenses, eq(expenses.id, expenseSplits.expenseId))
      .where(and(inCur, eq(expenseSplits.personId, personId)))
      .groupBy(ym)
      .all()
      .map((r) => [r.ym, Number(r.v)]),
  );
  return db
    .select({ ym, total: sql<number>`sum(${expenses.amountMinor})`, n: sql<number>`count(*)` })
    .from(expenses)
    .where(inCur)
    .groupBy(ym)
    .orderBy(asc(ym))
    .all()
    .map((r) => ({ ym: r.ym, totalMinor: Number(r.total), shareMinor: shares.get(r.ym) ?? 0, expenseCount: Number(r.n) }));
}

/**
 * Whole-group CSV: one row per expense (with each person's share as its own
 * column) and one row per settle-up payment. Amounts are plain decimals
 * (e.g. 1500.00) so spreadsheets can sum them; all currencies are included.
 * Formula injection is neutralized by toCsv.
 */
export function groupCsv(db: AppDB, groupId: string): string {
  const expRows = db
    .select({
      id: expenses.id,
      date: expenses.spentOn,
      description: expenses.description,
      category: categories.name,
      amountMinor: expenses.amountMinor,
      currency: expenses.currency,
      notes: expenses.notes,
      createdAt: expenses.createdAt,
      time: sql<string>`COALESCE(${expenses.spentTime}, '')`,
    })
    .from(expenses)
    .innerJoin(categories, eq(categories.id, expenses.categoryId))
    .where(and(eq(expenses.groupId, groupId), isNull(expenses.deletedAt)))
    .orderBy(asc(expenses.spentOn), asc(expenses.createdAt))
    .all();
  const setRows = db
    .select()
    .from(settlements)
    .where(and(eq(settlements.groupId, groupId), isNull(settlements.deletedAt)))
    .orderBy(asc(settlements.settledOn), asc(settlements.createdAt)) // sorted with the expenses below
    .all();

  const ids = expRows.map((e) => e.id);
  const payers = new Map<string, { personId: string; amountMinor: number }[]>();
  const shares = new Map<string, Map<string, number>>();
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    for (const p of db.select().from(expensePayers).where(inArray(expensePayers.expenseId, chunk)).all()) {
      payers.set(p.expenseId, [...(payers.get(p.expenseId) ?? []), { personId: p.personId, amountMinor: p.amountMinor }]);
    }
    for (const s of db.select().from(expenseSplits).where(inArray(expenseSplits.expenseId, chunk)).all()) {
      const m = shares.get(s.expenseId) ?? new Map<string, number>();
      m.set(s.personId, s.amountMinor);
      shares.set(s.expenseId, m);
    }
  }

  // Columns: current members plus anyone who appears in the history.
  const personIds = new Set<string>(
    db
      .select({ personId: groupMembers.personId })
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, groupId), isNull(groupMembers.deletedAt)))
      .all()
      .map((r) => r.personId),
  );
  for (const list of payers.values()) for (const p of list) personIds.add(p.personId);
  for (const m of shares.values()) for (const pid of m.keys()) personIds.add(pid);
  for (const s of setRows) personIds.add(s.fromPersonId).add(s.toPersonId);
  const ppl = personIds.size ? db.select({ id: people.id, name: people.displayName }).from(people).where(inArray(people.id, [...personIds])).all() : [];
  ppl.sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
  const name = new Map(ppl.map((p) => [p.id, p.name]));

  type Line = {
    date: string;
    time: string;
    type: 'expense' | 'discount' | 'settlement' | 'deposit';
    description: string;
    category: string;
    amountMinor: number;
    currency: string;
    paidBy: string;
    shares: Map<string, number> | null;
    notes: string | null;
    sortKey: string;
  };
  const dec = (minor: number, cur: string) => minorToDecimalString(minor, cur);
  const lines: Line[] = [
    ...expRows.map((e) => {
      const ps = [...(payers.get(e.id) ?? [])].sort((a, b) => (name.get(a.personId) ?? '').localeCompare(name.get(b.personId) ?? ''));
      return {
        date: e.date,
        time: e.time,
        type: e.amountMinor < 0 ? ('discount' as const) : ('expense' as const),
        description: e.description,
        category: e.category,
        amountMinor: e.amountMinor,
        currency: e.currency,
        paidBy:
          ps.length === 1
            ? (name.get(ps[0].personId) ?? '?')
            : ps.map((p) => `${name.get(p.personId) ?? '?'} ${dec(p.amountMinor, e.currency)}`).join('; '),
        shares: shares.get(e.id) ?? new Map(),
        notes: e.notes,
        sortKey: `${e.date} ${e.time} ${e.createdAt}`,
      };
    }),
    ...setRows.map((s) => ({
      date: s.settledOn,
      time: s.settledTime ?? '',
      type: s.kind === 'deposit' ? ('deposit' as const) : ('settlement' as const),
      description: `${name.get(s.fromPersonId) ?? '?'} paid ${name.get(s.toPersonId) ?? '?'}`,
      category: s.kind === 'deposit' ? 'Deposit' : 'Settle up',
      amountMinor: s.amountMinor,
      currency: s.currency,
      paidBy: name.get(s.fromPersonId) ?? '?',
      shares: null,
      notes: [s.method.toUpperCase(), s.externalRef ? `ref ${s.externalRef}` : null, s.note].filter(Boolean).join(' · ') || null,
      sortKey: `${s.settledOn} ${s.settledTime ?? ''} ${s.createdAt}`,
    })),
  ].sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));

  return toCsv(lines, [
    { header: 'Date', value: (l) => l.date },
    { header: 'Time', value: (l) => l.time },
    { header: 'Type', value: (l) => l.type },
    { header: 'Description', value: (l) => l.description },
    { header: 'Category', value: (l) => l.category },
    { header: 'Amount', value: (l) => dec(l.amountMinor, l.currency) },
    { header: 'Currency', value: (l) => l.currency },
    { header: 'Paid by', value: (l) => l.paidBy },
    ...ppl.map((p) => ({
      header: `Share: ${p.name}`,
      value: (l: Line) => (l.shares ? dec(l.shares.get(p.id) ?? 0, l.currency) : ''),
    })),
    { header: 'Notes', value: (l) => l.notes },
  ]);
}
