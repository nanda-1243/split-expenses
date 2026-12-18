/**
 * Budget progress for one month: my true spending (my share, base currency, converted with each
 * row's fx snapshot) against each live budget, with a month-end projection for the current month.
 */
import { and, gte, isNull, lte, sql } from 'drizzle-orm';
import { forecastMonth } from '../../domain/forecast';
import { listBudgets, type BudgetRow } from '../repo/budgets';
import { expenses } from '../schema';
import type { AppDB } from '../types';
import { categoryBreakdown, periodSummary, type DateRange } from './analytics';

export type BudgetStatus = 'ok' | 'warn' | 'over';

export interface BudgetProgress {
  budget: BudgetRow;
  spentMinor: number;
  amountMinor: number;
  /** spent / amount (0.5 = 50 %). Can exceed 1. */
  pct: number;
  /** Expected month-end spend: equals spent for a past month. */
  projectedMinor: number;
  remainingMinor: number;
  /** ok < 80 % and on track; warn ≥ 80 % or projected over; over = already over. */
  status: BudgetStatus;
}

export const BUDGET_WARN_PCT = 0.8;

function monthRange(ym: string): DateRange & { days: number } {
  const [y, m] = ym.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(days).padStart(2, '0')}`, days };
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

export function budgetStatus(spent: number, amount: number, projected: number): BudgetStatus {
  if (spent > amount) return 'over';
  if (spent >= amount * BUDGET_WARN_PCT || projected > amount) return 'warn';
  return 'ok';
}

/**
 * @param ym    month to judge, YYYY-MM
 * @param today YYYY-MM-DD; decides whether `ym` is past, current or future
 */
export function budgetProgress(db: AppDB, me: string, ym: string, today: string): BudgetProgress[] {
  const r = monthRange(ym);
  const live = listBudgets(db).filter((b) => b.startsOn <= r.to);
  if (live.length === 0) return [];

  const overall = periodSummary(db, me, r).my_share;
  const byCat = new Map(categoryBreakdown(db, me, r).map((c) => [c.category_id, c.total]));

  const isCurrent = today.slice(0, 7) === ym;
  const isFuture = ym > today.slice(0, 7);
  const daysElapsed = isCurrent ? Number(today.slice(8, 10)) : r.days;

  // History for projections: the previous 6 months, from the first month with any spending.
  let history: { overall: number; byCat: Map<string, number>; months: number } | null = null;
  if (isCurrent) {
    const h: DateRange = { from: `${shiftMonth(ym, -6)}-01`, to: monthRange(shiftMonth(ym, -1)).to };
    const first = db
      .select({ d: sql<string | null>`MIN(${expenses.spentOn})` })
      .from(expenses)
      .where(and(isNull(expenses.deletedAt), gte(expenses.spentOn, h.from), lte(expenses.spentOn, h.to)))
      .get()?.d;
    if (first) {
      const from = `${first.slice(0, 7)}-01`;
      const [fy, fm] = from.split('-').map(Number);
      const [ty, tm] = ym.split('-').map(Number);
      const months = Math.max(1, (ty - fy) * 12 + (tm - fm));
      history = {
        overall: periodSummary(db, me, { from, to: h.to }).my_share,
        byCat: new Map(categoryBreakdown(db, me, { from, to: h.to }).map((c) => [c.category_id, c.total])),
        months,
      };
    }
  }

  return live.map((budget) => {
    const spent = isFuture ? 0 : budget.categoryId ? byCat.get(budget.categoryId) ?? 0 : overall;
    let projected = spent;
    if (isCurrent) {
      const histTotal = history ? (budget.categoryId ? history.byCat.get(budget.categoryId) ?? 0 : history.overall) : null;
      projected = forecastMonth({
        daysElapsed,
        daysInMonth: r.days,
        spentSoFarMinor: spent,
        avg6MonthMinor: history && histTotal !== null ? Math.round(histTotal / history.months) : null,
      }).projectedMinor;
    }
    const amount = budget.amountMinor;
    return {
      budget,
      spentMinor: spent,
      amountMinor: amount,
      pct: amount > 0 ? spent / amount : 0,
      projectedMinor: projected,
      remainingMinor: amount - spent,
      status: budgetStatus(spent, amount, projected),
    };
  });
}
