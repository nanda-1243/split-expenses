/**
 * Query benchmark on a realistic heavy ledger (roadmap M3 item 9).
 *
 *   npx tsx scripts/bench.ts            # file-backed DB in the OS temp dir (default)
 *   npx tsx scripts/bench.ts --memory   # in-memory DB
 *   npx tsx scripts/bench.ts --runs 50
 *   npx tsx scripts/bench.ts --indexes  # apply PROPOSED_INDEXES first, to compare
 *   KEEP_DB=1 npx tsx scripts/bench.ts   # keep the seeded DB file (path printed) for EXPLAIN QUERY PLAN
 *
 * Seeds through the app's real migrations: 50,000 expenses (with payers and
 * splits) over 3 years in 30 groups among 200 people, 5,000 settlements,
 * 2,000 incomes and 60,000 activity rows. Then times every query that Home,
 * Insights, Groups, the group screen, Balances, Search and Statements run
 * (2 warm-ups, then p50/p95 over N runs). Budget: 100 ms per query on a dev
 * machine; low-end phones are roughly 3–6x slower.
 */
import Database from 'better-sqlite3';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  avgDailyLastNDays,
  categoryBreakdown,
  categoryMonthMatrix,
  dailySpend,
  incomeSummary,
  monthlyTrend,
  moneyFlow,
  periodSummary,
  sixMonthAverage,
  topMerchants,
} from '../src/db/queries/analytics';
import { groupSummary } from '../src/db/queries/groupReports';
import { suggestCategoryFromHistory } from '../src/db/queries/merchantLearning';
import { searchExpenses } from '../src/db/queries/search';
import { runMigrations } from '../src/db/migrate';
import { listExpenses } from '../src/db/repo/expenses';
import { getGroup, listGroups } from '../src/db/repo/groups';
import { listIncomes } from '../src/db/repo/incomes';
import { dashboard, friendBalances, groupBalanceView, groupListPreview, loadLedger, recentActivity } from '../src/db/repo/ledger';
import * as schema from '../src/db/schema';
import { seed, DEFAULT_CATEGORIES } from '../src/db/seed';
import type { AppDB } from '../src/db/types';
import { emitChange } from '../src/db/events';
import { loadStatement } from '../src/features/reports/statementData';

const args = process.argv.slice(2);
const MEMORY = args.includes('--memory');
const WITH_INDEXES = args.includes('--indexes');
const RUNS = Number(args[args.indexOf('--runs') + 1]) || 20;
const N_EXPENSES = 50_000;
const N_PEOPLE = 200;
const N_GROUPS = 30;
const N_SETTLEMENTS = 5_000;
const N_INCOMES = 2_000;
const N_ACTIVITY = 60_000;
const TODAY = '2026-12-17';
const START = Date.UTC(2024, 0, 1);
const DAYS = Math.round((Date.UTC(2026, 11, 17) - START) / 86_400_000);

// Deterministic PRNG (same as test/helpers.ts) so every run seeds the same ledger.
let s = 42;
const rnd = () => {
  s |= 0;
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
const pick = <T>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
const uuid = (() => {
  let n = 0;
  return () => `00000000-0000-7000-8000-${(n++).toString(16).padStart(12, '0')}`;
})();
const isoDay = (offset: number) => new Date(START + offset * 86_400_000).toISOString().slice(0, 10);

function seedHeavy(db: AppDB, sqlite: Database.Database, me: string) {
  const t0 = performance.now();
  const merchants = Array.from({ length: 300 }, (_, i) => pick(['Swiggy', 'Zomato', 'Uber', 'Ola', 'BigBasket', 'Amazon', 'DMart', 'Cafe', 'Petrol', 'Airbnb']) + ` ${i}`);
  const cats = DEFAULT_CATEGORIES.map((c) => c.id);

  const insPerson = sqlite.prepare('INSERT INTO people (id, display_name) VALUES (?, ?)');
  const insGroup = sqlite.prepare("INSERT INTO groups (id, name, type) VALUES (?, ?, 'trip')");
  const insMember = sqlite.prepare('INSERT INTO group_members (id, group_id, person_id) VALUES (?, ?, ?)');
  const insExp = sqlite.prepare(
    `INSERT INTO expenses (id, group_id, description, merchant, category_id, amount_minor, currency, spent_on, split_type, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'INR', ?, 'equal', ?, ?, ?)`,
  );
  const insPayer = sqlite.prepare('INSERT INTO expense_payers (id, expense_id, person_id, amount_minor) VALUES (?, ?, ?, ?)');
  const insSplit = sqlite.prepare('INSERT INTO expense_splits (id, expense_id, person_id, amount_minor) VALUES (?, ?, ?, ?)');
  const insSettle = sqlite.prepare(
    "INSERT INTO settlements (id, group_id, from_person_id, to_person_id, amount_minor, currency, settled_on, method) VALUES (?, ?, ?, ?, ?, 'INR', ?, 'upi')",
  );
  const insIncome = sqlite.prepare("INSERT INTO incomes (id, description, category_id, amount_minor, currency, received_on) VALUES (?, ?, ?, ?, 'INR', ?)");
  const insAct = sqlite.prepare(
    "INSERT INTO activity_log (id, entity_type, entity_id, group_id, action, actor_person_id, summary, created_at) VALUES (?, 'expense', ?, ?, 'create', ?, ?, ?)",
  );

  const people = [me];
  const groupMembers: string[][] = [];
  const groupIds: string[] = [];
  const expenseIds: string[] = [];

  sqlite.transaction(() => {
    for (let i = 1; i < N_PEOPLE; i++) {
      const id = uuid();
      insPerson.run(id, `Person ${i}`);
      people.push(id);
    }
    for (let g = 0; g < N_GROUPS; g++) {
      const id = uuid();
      insGroup.run(id, `Group ${g}`);
      groupIds.push(id);
      const members = new Set([me]);
      const size = int(4, 12);
      while (members.size < size) members.add(pick(people));
      groupMembers.push([...members]);
      for (const p of members) insMember.run(uuid(), id, p);
    }
    for (let i = 0; i < N_EXPENSES; i++) {
      const id = uuid();
      expenseIds.push(id);
      const personal = rnd() < 0.15;
      const gi = int(0, N_GROUPS - 1);
      const members = personal ? [me] : groupMembers[gi];
      const amount = int(50, 20_000) * 100;
      const day = isoDay(int(0, DAYS));
      const merchant = pick(merchants);
      const at = `${day}T12:00:00.000Z`;
      insExp.run(id, personal ? null : groupIds[gi], `${merchant} order`, merchant, pick(cats), amount, day, personal ? me : pick(members), at, at);
      // 1–2 payers, 2–8 people in the split (always conserving the total).
      const payers = personal ? [me] : rnd() < 0.8 ? [pick(members)] : [...new Set([pick(members), pick(members)])];
      const pBase = Math.floor(amount / payers.length);
      payers.forEach((p, k) => insPayer.run(uuid(), id, p, pBase + (k === 0 ? amount - pBase * payers.length : 0)));
      const splitters = personal ? [me] : [...new Set(Array.from({ length: int(2, Math.min(8, members.length)) }, () => pick(members)))];
      const sBase = Math.floor(amount / splitters.length);
      splitters.forEach((p, k) => insSplit.run(uuid(), id, p, sBase + (k === 0 ? amount - sBase * splitters.length : 0)));
    }
    for (let i = 0; i < N_SETTLEMENTS; i++) {
      const gi = int(0, N_GROUPS - 1);
      const m = groupMembers[gi];
      const a = pick(m);
      let b = pick(m);
      while (b === a) b = pick(m);
      insSettle.run(uuid(), groupIds[gi], a, b, int(100, 5_000) * 100, isoDay(int(0, DAYS)));
    }
    for (let i = 0; i < N_INCOMES; i++) insIncome.run(uuid(), 'Salary', pick(['inc_salary', 'inc_freelance', 'inc_refund', 'inc_interest']), int(1_000, 200_000) * 100, isoDay(int(0, DAYS)));
    for (let i = 0; i < N_ACTIVITY; i++) {
      const day = isoDay(int(0, DAYS));
      insAct.run(uuid(), pick(expenseIds), pick(groupIds), pick(people), 'Added an expense', `${day}T10:00:00.000Z`);
    }
  })();
  if (WITH_INDEXES) for (const ddl of PROPOSED_INDEXES) sqlite.exec(ddl);
  sqlite.exec('ANALYZE');
  emitChange('bench');
  return { ms: performance.now() - t0, groupIds, people };
}

/**
 * Index proposal measured with --indexes. It REPLACES the four single-column
 * child indexes with covering ones that are strict supersets (same leading
 * column), so writes maintain the same number of indexes, while the hot joins
 * read only index b-trees (no table fetches):
 *  - (expense_id, person_id, amount_minor): date-first analytics (expense → my row)
 *  - (person_id, expense_id, amount_minor): person-first balances (my rows → expense)
 * The expenses(id, deleted_at, group_id, currency) index is the one net addition:
 * it covers the expense side of the balance joins.
 */
export const PROPOSED_INDEXES = [
  'DROP INDEX IF EXISTS expense_splits_expense_idx',
  'DROP INDEX IF EXISTS expense_splits_person_idx',
  'DROP INDEX IF EXISTS expense_payers_expense_idx',
  'DROP INDEX IF EXISTS expense_payers_person_idx',
  'CREATE INDEX IF NOT EXISTS expense_splits_expense_cover_idx ON expense_splits (expense_id, person_id, amount_minor)',
  'CREATE INDEX IF NOT EXISTS expense_splits_person_cover_idx ON expense_splits (person_id, expense_id, amount_minor)',
  'CREATE INDEX IF NOT EXISTS expense_payers_expense_cover_idx ON expense_payers (expense_id, person_id, amount_minor)',
  'CREATE INDEX IF NOT EXISTS expense_payers_person_cover_idx ON expense_payers (person_id, expense_id, amount_minor)',
  'CREATE INDEX IF NOT EXISTS expenses_id_live_cover_idx ON expenses (id, deleted_at, group_id, currency)',
];

function time(fn: () => unknown, runs = RUNS): { p50: number; p95: number; max: number } {
  fn();
  fn();
  const xs: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    fn();
    xs.push(performance.now() - t);
  }
  xs.sort((a, b) => a - b);
  const q = (p: number) => xs[Math.min(xs.length - 1, Math.ceil(p * xs.length) - 1)];
  return { p50: q(0.5), p95: q(0.95), max: xs[xs.length - 1] };
}

function main() {
  const dir = MEMORY ? null : mkdtempSync(join(tmpdir(), 'hisaab-bench-'));
  const sqlite = new Database(dir ? join(dir, 'bench.db') : ':memory:');
  sqlite.pragma('journal_mode = WAL');
  const db = drizzle(sqlite, { schema }) as unknown as AppDB;
  runMigrations(db);
  const { selfPersonId: me } = seed(db, { selfName: 'Me' });
  const seeded = seedHeavy(db, sqlite, me);
  const count = (t: string) => (sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
  console.log(
    `Seeded in ${(seeded.ms / 1000).toFixed(1)} s (${MEMORY ? 'memory' : 'file + WAL'}${WITH_INDEXES ? ', + proposed indexes' : ''}): ${count('expenses')} expenses, ${count('expense_payers')} payers, ${count('expense_splits')} splits, ` +
      `${count('settlements')} settlements, ${count('incomes')} incomes, ${count('activity_log')} activity rows, ${count('people')} people, ${count('groups')} groups.`,
  );

  const month = { from: '2026-12-01', to: '2026-12-31' };
  const lastMonth = { from: '2026-11-01', to: '2026-11-30' };
  const year = { from: '2026-01-01', to: TODAY };
  const sixMonths = { from: '2026-07-01', to: '2026-12-31' };
  const gid = seeded.groupIds[0];
  const group = getGroup(db, gid)!;
  const payer = seeded.people[5];

  const cases: [string, string, () => unknown][] = [
    ['Home', 'dashboard (warm: no write since last read)', () => dashboard(db, me)],
    // Cold: a no-op write moves total_changes(), so every run rebuilds balances for all groups,
    // which is what the first Home/Groups/Balances render after any edit pays.
    ['Home', 'dashboard (cold: right after a write)', () => {
      db.run(sql`UPDATE groups SET name = name WHERE id = ${gid}`); // touches one row
      return dashboard(db, me);
    }],
    ['Group', 'loadLedger (one group, pairwise detail)', () => loadLedger(db, gid)],
    ['Home', 'periodSummary × 3 (month, last month, today)', () => [periodSummary(db, me, month), periodSummary(db, me, lastMonth), periodSummary(db, me, { from: TODAY, to: TODAY })]],
    ['Home', 'incomeSummary month', () => incomeSummary(db, month)],
    ['Home', 'categoryBreakdown month', () => categoryBreakdown(db, me, month)],
    ['Home', 'recentActivity 8', () => recentActivity(db, { limit: 8 })],
    ['Groups', 'listGroups + groupListPreview', () => [listGroups(db, { includeDirect: true, includeArchived: true }), groupListPreview(db, me)]],
    ['Balances', 'friendBalances', () => friendBalances(db, me)],
    ['Group', 'groupBalanceView', () => groupBalanceView(db, group)],
    ['Group', 'listExpenses (group timeline)', () => listExpenses(db, me, { groupId: gid })],
    ['Group', 'groupSummary (Summary tab)', () => groupSummary(db, gid)],
    ['Insights', 'periodSummary month', () => periodSummary(db, me, month)],
    ['Insights', 'periodSummary year', () => periodSummary(db, me, year)],
    ['Insights', 'sixMonthAverage', () => sixMonthAverage(db, me, '2026-12')],
    ['Insights', 'avgDailyLastNDays 30', () => avgDailyLastNDays(db, me, '2026-11-30', 30)],
    ['Insights', 'dailySpend month', () => dailySpend(db, me, month)],
    ['Insights', 'dailySpend year', () => dailySpend(db, me, year)],
    ['Insights', 'categoryBreakdown year', () => categoryBreakdown(db, me, year)],
    ['Insights', 'topMerchants month', () => topMerchants(db, me, month, 5)],
    ['Insights', 'topMerchants year', () => topMerchants(db, me, year, 5)],
    ['Insights', 'monthlyTrend 6 months', () => monthlyTrend(db, me, sixMonths)],
    ['Insights', 'categoryMonthMatrix 6 months', () => categoryMonthMatrix(db, me, sixMonths)],
    ['Insights', 'moneyFlow month', () => moneyFlow(db, me, month)],
    ['Insights', 'listIncomes month', () => listIncomes(db, month)],
    ['Search', 'text "swiggy"', () => searchExpenses(db, { text: 'swiggy', payerIds: [], categoryIds: [], from: null, to: null, minMinor: null, maxMinor: null }, { limit: 200 })],
    ['Search', 'paid by X this year', () => searchExpenses(db, { text: '', payerIds: [payer], categoryIds: [], from: year.from, to: year.to, minMinor: null, maxMinor: null }, { limit: 200 })],
    ['Search', 'food > ₹1000, all time', () => searchExpenses(db, { text: '', payerIds: [], categoryIds: ['cat_food'], from: null, to: null, minMinor: 100000, maxMinor: null }, { limit: 200 })],
    ['Statement', 'loadStatement month', () => loadStatement(db, me, month, 'December 2026', TODAY)],
    ['Editor', 'suggestCategoryFromHistory (warm)', () => suggestCategoryFromHistory(db, 'Swiggy 12 dinner', TODAY)],
  ];

  // Cold build of the learned merchant map happens once per DB change.
  emitChange('bench');
  const cold = performance.now();
  suggestCategoryFromHistory(db, 'Swiggy 12', TODAY);
  const coldMs = performance.now() - cold;

  const rows = cases.map(([screen, name, fn]) => ({ screen, name, ...time(fn) }));
  rows.push({ screen: 'Editor', name: 'merchant map build (cold, once per change)', p50: coldMs, p95: coldMs, max: coldMs });
  const pad = (x: string, n: number) => x.padEnd(n);
  const f = (x: number) => x.toFixed(1).padStart(7);
  console.log(`\n${pad('Screen', 10)}${pad('Query', 48)}${'p50 ms'.padStart(7)}${'p95 ms'.padStart(8)}${'max'.padStart(8)}`);
  for (const r of rows) console.log(`${pad(r.screen, 10)}${pad(r.name, 48)}${f(r.p50)} ${f(r.p95)} ${f(r.max)}${r.p95 > 100 ? '  ⚠ over 100 ms' : ''}`);
  const over = rows.filter((r) => r.p95 > 100);
  console.log(over.length ? `\n${over.length} quer${over.length === 1 ? 'y' : 'ies'} over the 100 ms budget.` : '\nAll queries within the 100 ms budget.');

  sqlite.close();
  if (dir && !process.env.KEEP_DB) rmSync(dir, { recursive: true, force: true });
  else if (dir) console.log(`DB kept at ${join(dir, 'bench.db')}`);
}

main();
