/**
 * Read models: load ledger rows and derive balances with the pure domain
 * functions. Nothing here writes.
 */
import { and, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import {
  counterpartyBalances,
  groupDebts,
  myTotals,
  netBalances,
  sortDebts,
  type Debt,
  type LedgerExpense,
  type LedgerSettlement,
} from '../../domain/balances';
import { simplifyDebts } from '../../domain/simplify';
import { activityLog, expenses, groupMembers, groups, people, settlements, type Activity, type Group } from '../schema';
import type { AppDB } from '../types';

export interface Ledger {
  expenses: LedgerExpense[];
  settlements: LedgerSettlement[];
}

/** Load the live ledger for one group, or for every group when groupId is omitted. */
export function loadLedger(db: AppDB, groupId?: string): Ledger {
  const expRows = db
    .select({ id: expenses.id, groupId: expenses.groupId, currency: expenses.currency })
    .from(expenses)
    .where(and(isNull(expenses.deletedAt), groupId ? eq(expenses.groupId, groupId) : isNotNull(expenses.groupId)))
    .all();
  const byId = new Map<string, LedgerExpense>(expRows.map((e) => [e.id, { ...e, payers: [], splits: [] }]));

  // One joined scan per child table (served by the covering expense_id indexes) instead of
  // hundreds of chunked IN (...) lookups: ~2x faster at 50k expenses.
  const groupFilter = groupId ? sql`e.group_id = ${groupId}` : sql`e.group_id IS NOT NULL`;
  const payers = db.all<{ expense_id: string; person_id: string; amount_minor: number }>(sql`
    SELECT p.expense_id, p.person_id, p.amount_minor
    FROM expense_payers p JOIN expenses e ON e.id = p.expense_id
    WHERE e.deleted_at IS NULL AND ${groupFilter}`);
  for (const p of payers) byId.get(p.expense_id)?.payers.push({ personId: p.person_id, amountMinor: p.amount_minor });
  const splits = db.all<{ expense_id: string; person_id: string; amount_minor: number }>(sql`
    SELECT s.expense_id, s.person_id, s.amount_minor
    FROM expense_splits s JOIN expenses e ON e.id = s.expense_id
    WHERE e.deleted_at IS NULL AND ${groupFilter}`);
  for (const sp of splits) byId.get(sp.expense_id)?.splits.push({ personId: sp.person_id, amountMinor: sp.amount_minor });

  const setRows = db
    .select()
    .from(settlements)
    .where(and(isNull(settlements.deletedAt), groupId ? eq(settlements.groupId, groupId) : isNotNull(settlements.groupId)))
    .all();

  return {
    expenses: [...byId.values()],
    settlements: setRows.map((s) => ({
      id: s.id,
      groupId: s.groupId,
      currency: s.currency,
      fromPersonId: s.fromPersonId,
      toPersonId: s.toPersonId,
      amountMinor: s.amountMinor,
    })),
  };
}

export interface GroupLedger {
  group: Group;
  /** True when the group has any live expense or settlement. */
  hasActivity: boolean;
  /** The debts the group displays (respecting its simplify toggle). */
  debts: Debt[];
  /** currency -> person -> net (paid - share + settlements paid - settlements received) */
  net: Map<string, Map<string, number>>;
}

/**
 * Per group, currency and person: paid - share + settled out - settled in, over live rows.
 * Read from balance_totals, which SQLite triggers keep exact on every write (migration 0005),
 * so this costs a few hundred rows instead of re-summing every payer and split.
 */
function sqlNets(db: AppDB): Map<string, Map<string, Map<string, number>>> {
  const rows = db.all<{ g: string; c: string; p: string; v: number }>(sql`
    SELECT group_id AS g, currency AS c, person_id AS p, net_minor AS v FROM balance_totals`);
  const out = new Map<string, Map<string, Map<string, number>>>();
  for (const r of rows) {
    let byCur = out.get(r.g);
    if (!byCur) out.set(r.g, (byCur = new Map()));
    let m = byCur.get(r.c);
    if (!m) byCur.set(r.c, (m = new Map()));
    m.set(r.p, r.v);
  }
  return out;
}

/**
 * Every live group with its displayed debts and nets, computed once per database change and
 * shared by Home, Groups and Balances.
 *
 * - Simplified groups (the default) need only each person's net, which SQLite sums directly.
 * - Groups with simplification off show per-expense pairwise debts, so only those load their
 *   full ledger.
 *
 * The cache key is SQLite's total_changes() for this connection: it moves on EVERY write made
 * through it (repos, sync, raw SQL), so a stale read is impossible without relying on callers
 * to emit change events. Results are shared: callers must treat them as read-only.
 */
const groupLedgerCache = new WeakMap<object, { key: number; value: GroupLedger[] }>();

export function groupLedgers(db: AppDB): GroupLedger[] {
  const key = db.get<{ n: number }>(sql`SELECT total_changes() AS n`)?.n ?? -1;
  const hit = groupLedgerCache.get(db);
  if (hit && hit.key === key) return hit.value;

  const nets = sqlNets(db);
  // Settled-up groups (all nets zero) still count as active for Home's per-group list.
  const hasLiveRows = new Set(
    db.all<{ g: string }>(sql`
      SELECT DISTINCT group_id AS g FROM expenses WHERE deleted_at IS NULL AND group_id IS NOT NULL
      UNION SELECT DISTINCT group_id FROM settlements WHERE deleted_at IS NULL AND group_id IS NOT NULL`).map((r) => r.g),
  );
  const value = db
    .select()
    .from(groups)
    .where(isNull(groups.deletedAt))
    .all()
    .map((group): GroupLedger => {
      const net = nets.get(group.id) ?? new Map<string, Map<string, number>>();
      // A currency bucket survives with all-zero rows once everything in it is deleted.
      const hasActivity = [...net.values()].some((m) => [...m.values()].some((v) => v !== 0)) || hasLiveRows.has(group.id);
      if (!hasActivity) return { group, hasActivity, debts: [], net };
      if (!group.simplifyDebts) {
        const l = loadLedger(db, group.id);
        return { group, hasActivity, debts: groupDebts(l.expenses, l.settlements, false), net };
      }
      const debts: Debt[] = [];
      for (const [currency, balances] of net) for (const t of simplifyDebts(balances)) debts.push({ ...t, currency });
      return { group, hasActivity, debts: sortDebts(debts), net };
    });
  groupLedgerCache.set(db, { key, value });
  return value;
}

export interface GroupBalanceView {
  group: Group;
  debts: Debt[]; // what the group screen shows (simplified or pairwise)
  net: Map<string, Map<string, number>>; // currency -> person -> net
  totalSpendByCurrency: Map<string, number>;
}

export function groupBalanceView(db: AppDB, group: Group): GroupBalanceView {
  const ledger = loadLedger(db, group.id);
  const totalSpendByCurrency = new Map<string, number>();
  const amounts = new Map(
    db
      .select({ id: expenses.id, amountMinor: expenses.amountMinor })
      .from(expenses)
      .where(and(eq(expenses.groupId, group.id), isNull(expenses.deletedAt)))
      .all()
      .map((r) => [r.id, r.amountMinor]),
  );
  for (const e of ledger.expenses) {
    totalSpendByCurrency.set(e.currency, (totalSpendByCurrency.get(e.currency) ?? 0) + (amounts.get(e.id) ?? 0));
  }
  return {
    group,
    debts: groupDebts(ledger.expenses, ledger.settlements, group.simplifyDebts),
    net: netBalances(ledger.expenses, ledger.settlements),
    totalSpendByCurrency,
  };
}

export interface Dashboard {
  /** personId -> currency -> amount (+ they owe me). */
  friends: Map<string, Map<string, number>>;
  totals: Map<string, { owedToMe: number; iOwe: number }>;
  /** groupId -> currency -> my net in that group. */
  myNetByGroup: Map<string, Map<string, number>>;
  /** All debts involving me, tagged with group, for "settle up" lists. */
  myDebts: (Debt & { groupId: string })[];
}

/**
 * Cross-group dashboard for `me`. Each group contributes the debts it
 * displays (respecting its simplify toggle), so Home and the group screen
 * always agree.
 */
export function dashboard(db: AppDB, me: string): Dashboard {
  const allDebts: (Debt & { groupId: string })[] = [];
  const myNetByGroup = new Map<string, Map<string, number>>();
  for (const g of groupLedgers(db)) {
    if (!g.hasActivity) continue;
    for (const d of g.debts) allDebts.push({ ...d, groupId: g.group.id });
    const mine = new Map<string, number>();
    for (const [cur, m] of g.net) {
      const v = m.get(me) ?? 0;
      if (v !== 0) mine.set(cur, v);
    }
    myNetByGroup.set(g.group.id, mine);
  }
  const friends = counterpartyBalances(me, allDebts);
  return {
    friends,
    totals: myTotals(friends),
    myNetByGroup,
    myDebts: allDebts.filter((d) => d.from === me || d.to === me),
  };
}

export function recentActivity(db: AppDB, opts: { groupId?: string; limit?: number } = {}): Activity[] {
  return db
    .select()
    .from(activityLog)
    .where(opts.groupId ? eq(activityLog.groupId, opts.groupId) : undefined)
    .orderBy(desc(activityLog.createdAt), desc(activityLog.id))
    .limit(opts.limit ?? 50)
    .all();
}

// ---------------------------------------------------------------------------
// Groups list previews & global (per-friend) balances
// ---------------------------------------------------------------------------

/** Every live group with the debts it currently displays (respecting its simplify toggle). */
function debtsByGroup(db: AppDB): { group: Group; debts: Debt[]; net: Map<string, Map<string, number>> }[] {
  return groupLedgers(db);
}

export interface PreviewLine {
  fromId: string;
  toId: string;
  amountMinor: number;
  currency: string;
  /** 'in' = someone pays me, 'out' = I pay someone, 'other' = between two others. */
  direction: 'in' | 'out' | 'other';
}

export interface GroupPreview {
  groupId: string;
  /** currency -> my net in this group (non-zero only). */
  myNet: Map<string, number>;
  /** Up to `maxLines` debts, mine first (largest first), then others'. */
  lines: PreviewLine[];
  /** How many more debts exist beyond `lines`. */
  more: number;
  /** True when no one owes anyone. */
  settled: boolean;
}

/** Per-group preview for the Groups list ("Asha pays you ₹500", "+2 more"). */
export function groupListPreview(db: AppDB, me: string, maxLines = 2): Map<string, GroupPreview> {
  const out = new Map<string, GroupPreview>();
  for (const { group, debts, net } of debtsByGroup(db)) {
    const myNet = new Map<string, number>();
    for (const [cur, m] of net) {
      const v = m.get(me) ?? 0;
      if (v !== 0) myNet.set(cur, v);
    }
    const all: PreviewLine[] = debts.map((d) => ({
      fromId: d.from,
      toId: d.to,
      amountMinor: d.amountMinor,
      currency: d.currency,
      direction: d.to === me ? 'in' : d.from === me ? 'out' : 'other',
    }));
    const rank = (l: PreviewLine) => (l.direction === 'other' ? 1 : 0);
    // Stable sort keeps groupDebts' largest-first order within each bucket.
    const sorted = all.map((l, i) => [l, i] as const).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([l]) => l);
    out.set(group.id, { groupId: group.id, myNet, lines: sorted.slice(0, maxLines), more: Math.max(0, sorted.length - maxLines), settled: all.length === 0 });
  }
  return out;
}

export type FriendStatus = 'will_get' | 'will_pay' | 'settled' | 'mixed';

export interface FriendBalance {
  personId: string;
  name: string;
  upiVpa: string | null;
  /** currency -> net from my side (+ they owe me, - I owe them); non-zero only. */
  net: Map<string, number>;
  status: FriendStatus;
  /** Group debts between me and this person (what Settle Up acts on), largest first. */
  debts: (Debt & { groupId: string; groupName: string })[];
  /** Groups we share (live), for context. */
  sharedGroupIds: string[];
}

/**
 * Everyone I share a group with, with our net across all groups. Uses the
 * debts each group displays (simplified or not), so this always agrees with
 * Home and with each group's Balances tab.
 */
export function friendBalances(db: AppDB, me: string): FriendBalance[] {
  const perGroup = debtsByGroup(db);
  const liveGroupIds = new Set(perGroup.map((g) => g.group.id));
  const groupName = new Map(perGroup.map((g) => [g.group.id, g.group.name]));

  // Co-members: people sharing at least one live group with me.
  const myGroupIds = new Set(
    db
      .select({ groupId: groupMembers.groupId })
      .from(groupMembers)
      .where(and(eq(groupMembers.personId, me), isNull(groupMembers.deletedAt)))
      .all()
      .map((r) => r.groupId)
      .filter((g) => liveGroupIds.has(g)),
  );
  const shared = new Map<string, Set<string>>();
  const memberRows = db.select({ groupId: groupMembers.groupId, personId: groupMembers.personId }).from(groupMembers).where(isNull(groupMembers.deletedAt)).all();
  for (const r of memberRows) {
    if (r.personId === me || !myGroupIds.has(r.groupId)) continue;
    const set = shared.get(r.personId) ?? new Set<string>();
    set.add(r.groupId);
    shared.set(r.personId, set);
  }

  const mine: (Debt & { groupId: string; groupName: string })[] = [];
  for (const { group, debts } of perGroup) {
    for (const d of debts) if (d.from === me || d.to === me) mine.push({ ...d, groupId: group.id, groupName: groupName.get(group.id) ?? '' });
  }
  const counter = counterpartyBalances(me, mine);
  // Someone removed from a group can still have an open debt there: include them too.
  for (const d of mine) {
    const other = d.from === me ? d.to : d.from;
    if (!shared.has(other)) shared.set(other, new Set());
  }

  const ids = [...shared.keys()];
  const persons = new Map(
    (ids.length ? db.select().from(people).where(inArray(people.id, ids)).all() : []).map((p) => [p.id, p]),
  );
  const result: FriendBalance[] = ids.map((pid) => {
    const net = counter.get(pid) ?? new Map<string, number>();
    const values = [...net.values()];
    const status: FriendStatus =
      values.length === 0 ? 'settled' : values.every((v) => v > 0) ? 'will_get' : values.every((v) => v < 0) ? 'will_pay' : 'mixed';
    return {
      personId: pid,
      name: persons.get(pid)?.displayName ?? 'Someone',
      upiVpa: persons.get(pid)?.upiVpa ?? null,
      net,
      status,
      debts: mine.filter((d) => d.from === pid || d.to === pid).sort((a, b) => b.amountMinor - a.amountMinor),
      sharedGroupIds: [...(shared.get(pid) ?? [])],
    };
  });
  // Open balances first (largest first), then settled by name.
  const size = (f: FriendBalance) => Math.max(0, ...[...f.net.values()].map(Math.abs));
  return result.sort((a, b) => size(b) - size(a) || a.name.localeCompare(b.name));
}

/**
 * Which group a "Settle up with X" from the global list should open.
 *
 * A friend's overall balance can be spread over several groups (and even
 * point in opposite directions, e.g. I owe Asha ₹100 for the trip, she owes
 * me ₹300 for the flat). A settlement is recorded inside one group, so we
 * open the group holding the LARGEST debt that points the same way as the
 * overall net. Settling it moves the most money in one step; any remaining
 * groups stay visible in the list for a follow-up. With no directional match
 * (mixed currencies), fall back to the largest debt, then to the 1:1 group.
 */
export function pickSettleTarget(f: FriendBalance, me: string): (Debt & { groupId: string }) | null {
  if (f.debts.length === 0) return null;
  const primary = [...f.net.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
  if (primary) {
    const [cur, v] = primary;
    const sameWay = f.debts.filter((d) => d.currency === cur && (v > 0 ? d.to === me : d.from === me));
    if (sameWay.length) return sameWay[0];
  }
  return f.debts[0];
}
