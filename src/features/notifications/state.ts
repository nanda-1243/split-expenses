/**
 * Builds the planner's snapshot from the local database. No React Native imports, so it runs in
 * tests, in the app and in the headless background task alike.
 *
 * Side effect (intentional, idempotent): keeps the "owed since" tracker and the budget-alert ledger
 * in the device-local settings table. Neither table syncs.
 */
import { and, eq } from 'drizzle-orm';
import { periodSummary } from '../../db/queries/analytics';
import { budgetProgress } from '../../db/queries/budgets';
import { getSetting, setSetting } from '../../db/repo/common';
import { friendBalances } from '../../db/repo/ledger';
import { listRecurring } from '../../db/repo/recurring';
import { drafts } from '../../db/schema';
import type { AppDB } from '../../db/types';
import {
  addDaysIso,
  atLocal,
  localIsoDate,
  parsePrefs,
  TIMES,
  weekStartOf,
  type BudgetSnapshot,
  type NotificationPrefs,
  type OwedToMe,
  type PendingReminder,
  type PlanState,
  type WeekSpend,
} from './planner';

export const PREFS_KEY = 'notification_prefs';
const OWED_SINCE_KEY = 'notif_owed_since';
const BUDGET_FIRED_KEY = 'notif_budget_fired';

export function loadPrefs(db: AppDB): NotificationPrefs {
  return parsePrefs(getSetting(db, PREFS_KEY));
}

export function savePrefs(db: AppDB, prefs: NotificationPrefs): void {
  setSetting(db, PREFS_KEY, JSON.stringify(prefs));
}

function readJson<T>(db: AppDB, key: string, fallback: T): T {
  try {
    const raw = getSetting(db, key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/**
 * "How long has Asha owed me?" Balances are derived, not stored, so there is no timestamp to read.
 * The app records the first local date it SAW each person owing you, and forgets them as soon as
 * they're settled. The nudge waits until that is at least a week old.
 */
export function trackOwedSince(db: AppDB, me: string, today: string, baseCurrency: string, persist = true): OwedToMe[] {
  const prev = readJson<Record<string, string>>(db, OWED_SINCE_KEY, {});
  const next: Record<string, string> = {};
  const owed: OwedToMe[] = [];
  for (const f of friendBalances(db, me)) {
    const amount = f.net.get(baseCurrency) ?? 0;
    if (amount <= 0) continue;
    const since = prev[f.personId] && prev[f.personId] <= today ? prev[f.personId] : today;
    next[f.personId] = since;
    owed.push({ personId: f.personId, name: f.name, amountMinor: amount, since });
  }
  if (persist && JSON.stringify(prev) !== JSON.stringify(next)) setSetting(db, OWED_SINCE_KEY, JSON.stringify(next));
  return owed;
}

/** Alert ids already handed to the OS. Entries from earlier months are pruned. */
export function readFiredBudgetAlerts(db: AppDB, month: string): string[] {
  return readJson<string[]>(db, BUDGET_FIRED_KEY, []).filter((id) => id.includes(`:${month}:`));
}

export function markBudgetAlertsFired(db: AppDB, ids: string[], month: string): void {
  if (ids.length === 0) return;
  const kept = readFiredBudgetAlerts(db, month);
  setSetting(db, BUDGET_FIRED_KEY, JSON.stringify([...new Set([...kept, ...ids])]));
}

/**
 * The week whose summary goes out next: this week, unless it's already past Sunday 19:00, in which
 * case the summary for this week has gone and the next one is about next week.
 */
export function weekSpend(db: AppDB, me: string, now: Date): WeekSpend {
  const today = localIsoDate(now);
  let weekStart = weekStartOf(today);
  const sunday = addDaysIso(weekStart, 6);
  if (today === sunday && now.getTime() >= atLocal(sunday, TIMES.weekly).getTime()) weekStart = addDaysIso(weekStart, 7);
  const to = addDaysIso(weekStart, 6);
  const spentMinor = weekStart > today ? 0 : periodSummary(db, me, { from: weekStart, to: today < to ? today : to }).my_share;

  // Average over up to 8 previous full weeks, ignoring weeks before the first activity.
  const weeks: number[] = [];
  for (let k = 8; k >= 1; k--) {
    const from = addDaysIso(weekStart, -7 * k);
    weeks.push(periodSummary(db, me, { from, to: addDaysIso(from, 6) }).my_share);
  }
  const first = weeks.findIndex((w) => w !== 0);
  const counted = first < 0 ? [] : weeks.slice(first);
  const avgWeekMinor = counted.length ? Math.round(counted.reduce((a, b) => a + b, 0) / counted.length) : null;
  return { weekStart, spentMinor, avgWeekMinor };
}

/**
 * Budget progress for the current month (my true spending, base currency). Only budgets already
 * in effect this month are judged; "all spending" budgets are labelled "Monthly".
 */
export function loadBudgets(db: AppDB, me: string, month: string, today: string): BudgetSnapshot[] {
  return budgetProgress(db, me, month, today).map((p) => ({
    id: p.budget.id,
    name: p.budget.categoryId ? (p.budget.categoryName ?? 'Category') : 'Monthly',
    month,
    spentMinor: p.spentMinor,
    limitMinor: p.amountMinor,
    currency: p.budget.currency,
  }));
}

export function collectPlanState(db: AppDB, me: string, now: Date, opts: { persist?: boolean } = {}): PlanState {
  const today = localIsoDate(now);
  const baseCurrency = getSetting(db, 'base_currency') ?? 'INR';

  const recurring = listRecurring(db).map((r) => ({
    ruleId: r.rule.id,
    kind: r.rule.kind,
    mode: r.rule.mode,
    description: r.description,
    amountMinor: r.amountMinor,
    currency: r.currency,
    nextRunOn: r.rule.nextRunOn,
    paused: r.paused,
    finished: r.finished,
  }));

  const pendingReminders: PendingReminder[] = db
    .select()
    .from(drafts)
    .where(and(eq(drafts.source, 'recurring'), eq(drafts.status, 'pending'), eq(drafts.occurredOn, today)))
    .all()
    .flatMap((d) => {
      const m = /^rec:(.+):(\d{4}-\d{2}-\d{2})$/.exec(d.dedupeKey);
      if (!m) return [];
      return [
        {
          ruleId: m[1],
          date: m[2],
          description: d.merchant ?? 'Repeating bill',
          amountMinor: d.amountMinor,
          currency: d.currency,
          kind: d.direction === 'credit' ? ('income' as const) : ('expense' as const),
        },
      ];
    });

  const month = today.slice(0, 7);
  return {
    baseCurrency,
    recurring,
    pendingReminders,
    owedToMe: trackOwedSince(db, me, today, baseCurrency, opts.persist ?? true),
    week: weekSpend(db, me, now),
    budgets: loadBudgets(db, me, month, today),
    firedBudgetAlerts: readFiredBudgetAlerts(db, month),
  };
}
