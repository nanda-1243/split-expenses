/**
 * Analytics: free, local, offline. Every number on the Insights screen comes
 * from one of these queries over the on-device SQLite DB.
 *
 * Definitions (from the perspective of person `me`, in base currency):
 *  - my_share          what I consumed: sum of my expense_splits (true spending)
 *  - i_paid            cash I fronted: sum of my expense_payers
 *  - settlements_sent  money I paid others to settle up
 *  - settlements_recv  money others paid me
 *  - cash_outflow      i_paid + settlements_sent - settlements_recv
 *                      (what actually left my pocket in the period)
 * Over a fully-settled period, my_share == cash_outflow.
 *
 * Currency: amounts are converted with the fx_rate_to_base SNAPSHOT stored on
 * each row (historical rate at entry time), never today's rate.
 *
 * Index support: expenses_date_idx (spent_on), expense_splits_person_idx,
 * expense_payers_person_idx, settlements_date_idx.
 */
import { sql } from 'drizzle-orm';
import type { AppDB } from '../types';

export interface DateRange {
  from: string; // inclusive YYYY-MM-DD
  to: string; // inclusive YYYY-MM-DD
}

export interface PeriodSummary {
  my_share: number;
  personal_share: number; // part of my_share from non-group expenses
  shared_share: number; // part of my_share from group expenses
  i_paid: number;
  settlements_sent: number;
  settlements_recv: number;
  cash_outflow: number;
  expense_count: number;
}

/**
 * One pass over my split and payer rows (UNION ALL + conditional sums). An
 * earlier form referenced a CTE four times, which SQLite evaluated four times:
 * 3x slower on a 50k-expense ledger (scripts/bench.ts) with identical results.
 */
export function periodSummary(db: AppDB, me: string, r: DateRange): PeriodSummary {
  const row = db.get<PeriodSummary>(sql`
    WITH
    flows AS (
      SELECT e.group_id AS gid, ROUND(s.amount_minor * e.fx_rate_to_base) AS share, 0 AS paid, 1 AS is_split
      FROM expenses e
      JOIN expense_splits s ON s.expense_id = e.id
      WHERE e.deleted_at IS NULL AND s.person_id = ${me}
        AND e.spent_on BETWEEN ${r.from} AND ${r.to}
      UNION ALL
      SELECT NULL, 0, ROUND(p.amount_minor * e.fx_rate_to_base), 0
      FROM expenses e
      JOIN expense_payers p ON p.expense_id = e.id
      WHERE e.deleted_at IS NULL AND p.person_id = ${me}
        AND e.spent_on BETWEEN ${r.from} AND ${r.to}
    ),
    f AS (
      SELECT COALESCE(SUM(share), 0)                                                  AS my_share,
             COALESCE(SUM(CASE WHEN is_split = 1 AND gid IS NULL THEN share END), 0)     AS personal_share,
             COALESCE(SUM(CASE WHEN is_split = 1 AND gid IS NOT NULL THEN share END), 0) AS shared_share,
             COALESCE(SUM(paid), 0)                                                   AS i_paid,
             COALESCE(SUM(is_split), 0)                                               AS expense_count
      FROM flows
    ),
    st AS (
      SELECT
        COALESCE(SUM(CASE WHEN from_person_id = ${me} THEN ROUND(amount_minor * fx_rate_to_base) ELSE 0 END), 0) AS sent,
        COALESCE(SUM(CASE WHEN to_person_id   = ${me} THEN ROUND(amount_minor * fx_rate_to_base) ELSE 0 END), 0) AS recv
      FROM settlements
      WHERE deleted_at IS NULL AND settled_on BETWEEN ${r.from} AND ${r.to}
        AND (from_person_id = ${me} OR to_person_id = ${me})
    )
    SELECT f.my_share, f.personal_share, f.shared_share, f.i_paid,
           st.sent AS settlements_sent, st.recv AS settlements_recv,
           f.i_paid + st.sent - st.recv AS cash_outflow,
           f.expense_count
    FROM f, st
  `);
  return row!;
}

export interface CategoryTotal {
  category_id: string;
  name: string;
  icon: string;
  color: string;
  total: number;
  count: number;
}

/** Donut / bar chart: my share by category. */
export function categoryBreakdown(db: AppDB, me: string, r: DateRange, groupId?: string): CategoryTotal[] {
  return db.all<CategoryTotal>(sql`
    SELECT c.id AS category_id, c.name, c.icon, c.color,
           SUM(ROUND(s.amount_minor * e.fx_rate_to_base)) AS total,
           COUNT(*) AS count
    FROM expenses e
    JOIN expense_splits s ON s.expense_id = e.id AND s.person_id = ${me}
    JOIN categories c     ON c.id = e.category_id
    WHERE e.deleted_at IS NULL
      AND e.spent_on BETWEEN ${r.from} AND ${r.to}
      AND (${groupId ?? null} IS NULL OR e.group_id = ${groupId ?? null})
      AND s.amount_minor <> 0
    GROUP BY c.id
    ORDER BY total DESC
  `);
}

export interface MonthPoint {
  ym: string; // YYYY-MM
  my_share: number;
  i_paid: number;
  settlements_sent: number;
  settlements_recv: number;
  cash_outflow: number;
}

/** Monthly trend lines. Months with no activity are filled with zeros. */
export function monthlyTrend(db: AppDB, me: string, r: DateRange): MonthPoint[] {
  const rows = db.all<MonthPoint>(sql`
    WITH flows AS (
      SELECT substr(e.spent_on, 1, 7) AS ym, ROUND(s.amount_minor * e.fx_rate_to_base) AS share, 0 AS paid, 0 AS sent, 0 AS recv
      FROM expenses e JOIN expense_splits s ON s.expense_id = e.id
      WHERE e.deleted_at IS NULL AND s.person_id = ${me} AND e.spent_on BETWEEN ${r.from} AND ${r.to}
      UNION ALL
      SELECT substr(e.spent_on, 1, 7), 0, ROUND(p.amount_minor * e.fx_rate_to_base), 0, 0
      FROM expenses e JOIN expense_payers p ON p.expense_id = e.id
      WHERE e.deleted_at IS NULL AND p.person_id = ${me} AND e.spent_on BETWEEN ${r.from} AND ${r.to}
      UNION ALL
      SELECT substr(settled_on, 1, 7), 0, 0,
             CASE WHEN from_person_id = ${me} THEN ROUND(amount_minor * fx_rate_to_base) ELSE 0 END,
             CASE WHEN to_person_id   = ${me} THEN ROUND(amount_minor * fx_rate_to_base) ELSE 0 END
      FROM settlements
      WHERE deleted_at IS NULL AND settled_on BETWEEN ${r.from} AND ${r.to}
        AND (from_person_id = ${me} OR to_person_id = ${me})
    )
    SELECT ym,
           SUM(share) AS my_share,
           SUM(paid)  AS i_paid,
           SUM(sent)  AS settlements_sent,
           SUM(recv)  AS settlements_recv,
           SUM(paid) + SUM(sent) - SUM(recv) AS cash_outflow
    FROM flows
    GROUP BY ym
    ORDER BY ym
  `);
  return fillMonths(rows, r);
}

export interface MerchantTotal {
  merchant: string;
  total: number;
  count: number;
}

/** Top merchants/payees by my share. Falls back to the description when no merchant is set. */
export function topMerchants(db: AppDB, me: string, r: DateRange, limit = 10): MerchantTotal[] {
  return db.all<MerchantTotal>(sql`
    SELECT MAX(COALESCE(NULLIF(TRIM(e.merchant), ''), e.description)) AS merchant,
           SUM(ROUND(s.amount_minor * e.fx_rate_to_base)) AS total,
           COUNT(*) AS count
    FROM expenses e
    JOIN expense_splits s ON s.expense_id = e.id AND s.person_id = ${me}
    WHERE e.deleted_at IS NULL AND e.spent_on BETWEEN ${r.from} AND ${r.to}
    GROUP BY LOWER(TRIM(COALESCE(NULLIF(TRIM(e.merchant), ''), e.description)))
    HAVING total > 0
    ORDER BY total DESC
    LIMIT ${limit}
  `);
}

export interface CategoryMonth {
  ym: string;
  category_id: string;
  total: number;
}

/** Stacked bars: category x month. */
export function categoryByMonth(db: AppDB, me: string, r: DateRange): CategoryMonth[] {
  return db.all<CategoryMonth>(sql`
    SELECT substr(e.spent_on, 1, 7) AS ym, e.category_id,
           SUM(ROUND(s.amount_minor * e.fx_rate_to_base)) AS total
    FROM expenses e
    JOIN expense_splits s ON s.expense_id = e.id AND s.person_id = ${me}
    WHERE e.deleted_at IS NULL AND e.spent_on BETWEEN ${r.from} AND ${r.to}
    GROUP BY ym, e.category_id
    ORDER BY ym, total DESC
  `);
}

export interface MemberSummary {
  person_id: string;
  display_name: string;
  paid: number; // cash fronted for the group
  share: number; // consumption within the group
}

/** Group report: who paid vs who consumed. Uses the expense's own currency (per-group default). */
export function groupMemberSummary(db: AppDB, groupId: string): MemberSummary[] {
  return db.all<MemberSummary>(sql`
    SELECT pe.id AS person_id, pe.display_name,
           COALESCE(pd.paid, 0)  AS paid,
           COALESCE(sh.share, 0) AS share
    FROM group_members gm
    JOIN people pe ON pe.id = gm.person_id
    LEFT JOIN (
      SELECT p.person_id, SUM(p.amount_minor) AS paid
      FROM expense_payers p JOIN expenses e ON e.id = p.expense_id
      WHERE e.group_id = ${groupId} AND e.deleted_at IS NULL
      GROUP BY p.person_id
    ) pd ON pd.person_id = pe.id
    LEFT JOIN (
      SELECT s.person_id, SUM(s.amount_minor) AS share
      FROM expense_splits s JOIN expenses e ON e.id = s.expense_id
      WHERE e.group_id = ${groupId} AND e.deleted_at IS NULL
      GROUP BY s.person_id
    ) sh ON sh.person_id = pe.id
    WHERE gm.group_id = ${groupId} AND gm.deleted_at IS NULL
    ORDER BY share DESC
  `);
}

export interface DailyTotal {
  day: string;
  total: number;
}

/** Calendar heatmap / daily average. */
export function dailySpend(db: AppDB, me: string, r: DateRange): DailyTotal[] {
  return db.all<DailyTotal>(sql`
    SELECT e.spent_on AS day, SUM(ROUND(s.amount_minor * e.fx_rate_to_base)) AS total
    FROM expenses e
    JOIN expense_splits s ON s.expense_id = e.id AND s.person_id = ${me}
    WHERE e.deleted_at IS NULL AND e.spent_on BETWEEN ${r.from} AND ${r.to}
    GROUP BY e.spent_on
    ORDER BY e.spent_on
  `);
}

function fillMonths(rows: MonthPoint[], r: DateRange): MonthPoint[] {
  const byYm = new Map(rows.map((x) => [x.ym, x]));
  const out: MonthPoint[] = [];
  let [y, m] = r.from.slice(0, 7).split('-').map(Number);
  const [ty, tm] = r.to.slice(0, 7).split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    out.push(byYm.get(ym) ?? { ym, my_share: 0, i_paid: 0, settlements_sent: 0, settlements_recv: 0, cash_outflow: 0 });
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// M1.5: income, money flow, month view, baselines for comparisons & forecast
// ---------------------------------------------------------------------------

export interface IncomeSummary {
  total: number;
  count: number;
  byCategory: CategoryTotal[];
}

/** Income in base currency (incomes are always personal, so all of it is "mine"). */
export function incomeSummary(db: AppDB, r: DateRange): IncomeSummary {
  const byCategory = db.all<CategoryTotal>(sql`
    SELECT c.id AS category_id, c.name, c.icon, c.color,
           SUM(ROUND(i.amount_minor * i.fx_rate_to_base)) AS total,
           COUNT(*) AS count
    FROM incomes i
    JOIN categories c ON c.id = i.category_id
    WHERE i.deleted_at IS NULL AND i.received_on BETWEEN ${r.from} AND ${r.to}
    GROUP BY c.id
    ORDER BY total DESC
  `);
  return {
    total: byCategory.reduce((a, c) => a + c.total, 0),
    count: byCategory.reduce((a, c) => a + c.count, 0),
    byCategory,
  };
}

export interface MoneyFlow {
  incomeMinor: number;
  /** My true spending (my share of everything), not the cash I fronted. */
  spendMinor: number;
  /** income − true spending: what I actually kept. */
  netMinor: number;
  /** Settlements friends paid me / I paid friends (repayments, not income or spend). */
  settlementsInMinor: number;
  settlementsOutMinor: number;
}

export function moneyFlow(db: AppDB, me: string, r: DateRange): MoneyFlow {
  const s = periodSummary(db, me, r);
  const income = incomeSummary(db, r).total;
  return {
    incomeMinor: income,
    spendMinor: s.my_share,
    netMinor: income - s.my_share,
    settlementsInMinor: s.settlements_recv,
    settlementsOutMinor: s.settlements_sent,
  };
}

/** My share per day for every day of month `ym` (YYYY-MM), zero-filled. */
export function monthDaily(db: AppDB, me: string, ym: string): DailyTotal[] {
  const [y, m] = ym.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const from = `${ym}-01`;
  const to = `${ym}-${String(days).padStart(2, '0')}`;
  const byDay = new Map(dailySpend(db, me, { from, to }).map((d) => [d.day, d.total]));
  return Array.from({ length: days }, (_, i) => {
    const day = `${ym}-${String(i + 1).padStart(2, '0')}`;
    return { day, total: byDay.get(day) ?? 0 };
  });
}

/** Average of my share per calendar day over the n days ending on `end` (inclusive). */
export function avgDailyLastNDays(db: AppDB, me: string, end: string, n: number): number {
  if (n <= 0) return 0;
  const [y, m, d] = end.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, d - (n - 1))).toISOString().slice(0, 10);
  const total = periodSummary(db, me, { from: start, to: end }).my_share;
  return Math.round(total / n);
}

/**
 * Average monthly true spending over the `months` full months before `ym`.
 * Leading months before the user's first activity are not counted, so a new
 * user isn't compared against months when they weren't using the app.
 * Returns avgMinor = null when there is no history at all.
 */
export function sixMonthAverage(db: AppDB, me: string, ym: string, months = 6): { avgMinor: number | null; monthsCounted: number } {
  const [y, m] = ym.split('-').map(Number);
  const startD = new Date(Date.UTC(y, m - 1 - months, 1));
  const endD = new Date(Date.UTC(y, m - 1, 0)); // last day of the previous month
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const pts = monthlyTrend(db, me, { from: iso(startD), to: iso(endD) });
  const firstActive = pts.findIndex((p) => p.my_share !== 0 || p.i_paid !== 0);
  if (firstActive < 0) return { avgMinor: null, monthsCounted: 0 };
  const counted = pts.slice(firstActive);
  return { avgMinor: Math.round(counted.reduce((a, p) => a + p.my_share, 0) / counted.length), monthsCounted: counted.length };
}

// ---------------------------------------------------------------------------
// M3: stacked category × month, statements
// ---------------------------------------------------------------------------

export interface CategoryMonthDetail {
  ym: string;
  category_id: string;
  name: string;
  icon: string;
  color: string;
  total: number;
}

/** Stacked bars: my share per category per month, with the category's display fields. */
export function categoryMonthMatrix(db: AppDB, me: string, r: DateRange): CategoryMonthDetail[] {
  return db.all<CategoryMonthDetail>(sql`
    SELECT substr(e.spent_on, 1, 7) AS ym, e.category_id, c.name, c.icon, c.color,
           SUM(ROUND(s.amount_minor * e.fx_rate_to_base)) AS total
    FROM expenses e
    JOIN expense_splits s ON s.expense_id = e.id AND s.person_id = ${me}
    JOIN categories c     ON c.id = e.category_id
    WHERE e.deleted_at IS NULL AND e.spent_on BETWEEN ${r.from} AND ${r.to} AND s.amount_minor <> 0
    GROUP BY ym, e.category_id
    ORDER BY ym, total DESC
  `);
}

export interface StatementExpense {
  id: string;
  spent_on: string;
  description: string;
  group_name: string | null;
  category: string;
  category_icon: string;
  amount_minor: number;
  currency: string;
  /** My share in base currency (0 when I only paid). */
  my_share: number;
  /** What I paid, in base currency. */
  i_paid: number;
}

/**
 * Every live expense in the range that I took part in (as payer or in the
 * split), oldest first. Date-first: the range picks the expenses, then my
 * split/payer rows are looked up per expense (index on expense_id), so a
 * month costs the same whether the ledger holds 1k or 100k expenses.
 */
export function statementExpenses(db: AppDB, me: string, r: DateRange): StatementExpense[] {
  return db.all<StatementExpense>(sql`
    SELECT * FROM (
      SELECT e.id, e.spent_on, e.description, g.name AS group_name, c.name AS category, c.icon AS category_icon,
             e.amount_minor, e.currency, e.created_at, COALESCE(e.spent_time, '') AS spent_time,
             ROUND(COALESCE((SELECT SUM(s.amount_minor) FROM expense_splits s WHERE s.expense_id = e.id AND s.person_id = ${me}), 0) * e.fx_rate_to_base) AS my_share,
             ROUND(COALESCE((SELECT SUM(p.amount_minor) FROM expense_payers p WHERE p.expense_id = e.id AND p.person_id = ${me}), 0) * e.fx_rate_to_base) AS i_paid,
             EXISTS (SELECT 1 FROM expense_splits s WHERE s.expense_id = e.id AND s.person_id = ${me})
               OR EXISTS (SELECT 1 FROM expense_payers p WHERE p.expense_id = e.id AND p.person_id = ${me}) AS involved
      FROM expenses e
      JOIN categories c ON c.id = e.category_id
      LEFT JOIN groups g ON g.id = e.group_id
      WHERE e.deleted_at IS NULL AND e.spent_on BETWEEN ${r.from} AND ${r.to}
    )
    WHERE involved
    ORDER BY spent_on, spent_time, created_at
  `);
}

export interface StatementSettlement {
  id: string;
  settled_on: string;
  from_name: string;
  to_name: string;
  from_me: number; // 1 when I paid
  amount_minor: number;
  currency: string;
  method: string;
  group_name: string | null;
}

export function statementSettlements(db: AppDB, me: string, r: DateRange): StatementSettlement[] {
  return db.all<StatementSettlement>(sql`
    SELECT st.id, st.settled_on, pf.display_name AS from_name, pt.display_name AS to_name,
           CASE WHEN st.from_person_id = ${me} THEN 1 ELSE 0 END AS from_me,
           st.amount_minor, st.currency, st.method, g.name AS group_name
    FROM settlements st
    JOIN people pf ON pf.id = st.from_person_id
    JOIN people pt ON pt.id = st.to_person_id
    LEFT JOIN groups g ON g.id = st.group_id
    WHERE st.deleted_at IS NULL AND st.settled_on BETWEEN ${r.from} AND ${r.to}
      AND (st.from_person_id = ${me} OR st.to_person_id = ${me})
    ORDER BY st.settled_on, COALESCE(st.settled_time, ''), st.created_at
  `);
}

export interface MyGroupNet {
  group_id: string;
  group_name: string;
  currency: string;
  /** + others owe me, − I owe. Same value netBalances() gives, without loading the whole ledger. */
  net_minor: number;
}

/**
 * My current net balance in every live group I've taken part in, per currency:
 * paid − share + settle-ups I paid − settle-ups I received. Simplification
 * changes who pays whom, never a person's net, so this equals the ledger view
 * at a fraction of the cost (one aggregate instead of every payer/split row).
 */
export function myGroupNets(db: AppDB, me: string): MyGroupNet[] {
  return db.all<MyGroupNet>(sql`
    WITH flows AS (
      SELECT e.group_id AS gid, e.currency AS cur, p.amount_minor AS amt
      FROM expense_payers p JOIN expenses e ON e.id = p.expense_id
      WHERE p.person_id = ${me} AND e.deleted_at IS NULL AND e.group_id IS NOT NULL
      UNION ALL
      SELECT e.group_id, e.currency, -s.amount_minor
      FROM expense_splits s JOIN expenses e ON e.id = s.expense_id
      WHERE s.person_id = ${me} AND e.deleted_at IS NULL AND e.group_id IS NOT NULL
      UNION ALL
      SELECT group_id, currency, CASE WHEN from_person_id = ${me} THEN amount_minor ELSE -amount_minor END
      FROM settlements
      WHERE deleted_at IS NULL AND group_id IS NOT NULL AND (from_person_id = ${me} OR to_person_id = ${me})
    )
    SELECT f.gid AS group_id, g.name AS group_name, f.cur AS currency, SUM(f.amt) AS net_minor
    FROM flows f JOIN groups g ON g.id = f.gid
    WHERE g.deleted_at IS NULL
    GROUP BY f.gid, f.cur
    ORDER BY ABS(SUM(f.amt)) DESC, g.name
  `);
}
