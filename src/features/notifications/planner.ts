/**
 * Local-notification planner. PURE: no React Native, no expo-notifications, no DB.
 *
 * Given a snapshot of the ledger (PlanState), the user's preferences and "now", it returns the
 * complete set of notifications that SHOULD be scheduled. The imperative layer (service.ts)
 * diff-applies that set against what the OS has queued, so planning is idempotent: run it as
 * often as you like (every data change, every foreground, the daily background task).
 *
 * Every notification has a stable, deterministic id derived from WHAT it is about (rule + date,
 * week, budget + month + threshold). The same reminder planned twice is the same OS notification,
 * never a duplicate, and one that is no longer true (bill paused, balance settled) is cancelled.
 *
 * Times are device-local wall-clock times. Nothing here leaves the phone.
 */
import { formatMoney } from '../../domain/money';

export const NOTIFICATION_ID_PREFIX = 'h:';

/** Most OSes cap pending local notifications (iOS: 64). Keep well under it. */
export const MAX_SCHEDULED = 48;

/** How far ahead bill reminders are planned. The daily background task re-plans before this runs out. */
export const HORIZON_DAYS = 8;

export interface NotificationPrefs {
  /** "Rent due tomorrow" for repeating bills and income (default ON: the user set those bills up). */
  recurring: boolean;
  /** Weekly nudge about money owed TO you. Only ever notifies you, never your friends. Default OFF. */
  nudge: { enabled: boolean; weekday: number; thresholdMinor: number };
  /** Sunday-evening spending summary. Default OFF: a weekly ping is opt-in, not something we impose. */
  weekly: { enabled: boolean };
  /** Category budget crossing 80% / 100% (default ON: you set the budget to hear about it). */
  budgets: boolean;
  /** "Asha added “Dinner” · ₹2,640": other members' changes in shared groups (default ON). */
  changes: boolean;
  /** "New message in Goa" when a sync brings group chat messages (default ON). */
  messages: boolean;
  /** No notification is delivered inside quiet hours; it moves to the end of them. */
  quiet: { enabled: boolean; start: string; end: string };
}

export const DEFAULT_PREFS: NotificationPrefs = {
  recurring: true,
  nudge: { enabled: false, weekday: 6, thresholdMinor: 50_000 }, // Saturday, ₹500
  weekly: { enabled: false },
  budgets: true,
  changes: true,
  messages: true,
  quiet: { enabled: true, start: '22:00', end: '08:00' },
};

/** Parse stored prefs (JSON), filling anything missing or malformed with defaults. */
export function parsePrefs(json: string | undefined | null): NotificationPrefs {
  let raw: Partial<NotificationPrefs> = {};
  try {
    const v = json ? JSON.parse(json) : {};
    if (v && typeof v === 'object') raw = v;
  } catch {
    // fall back to defaults
  }
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
  const hhmm = (v: unknown, d: string) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : d);
  const n = raw.nudge ?? DEFAULT_PREFS.nudge;
  const q = raw.quiet ?? DEFAULT_PREFS.quiet;
  const weekday = Number.isInteger(n.weekday) && n.weekday >= 0 && n.weekday <= 6 ? n.weekday : DEFAULT_PREFS.nudge.weekday;
  const threshold = Number.isSafeInteger(n.thresholdMinor) && n.thresholdMinor >= 0 ? n.thresholdMinor : DEFAULT_PREFS.nudge.thresholdMinor;
  return {
    recurring: bool(raw.recurring, DEFAULT_PREFS.recurring),
    nudge: { enabled: bool(n.enabled, DEFAULT_PREFS.nudge.enabled), weekday, thresholdMinor: threshold },
    weekly: { enabled: bool(raw.weekly?.enabled, DEFAULT_PREFS.weekly.enabled) },
    budgets: bool(raw.budgets, DEFAULT_PREFS.budgets),
    changes: bool(raw.changes, DEFAULT_PREFS.changes),
    messages: bool(raw.messages, DEFAULT_PREFS.messages),
    quiet: { enabled: bool(q.enabled, DEFAULT_PREFS.quiet.enabled), start: hhmm(q.start, DEFAULT_PREFS.quiet.start), end: hhmm(q.end, DEFAULT_PREFS.quiet.end) },
  };
}

export function anyEnabled(p: NotificationPrefs): boolean {
  return p.recurring || p.nudge.enabled || p.weekly.enabled || p.budgets;
}

// ---------------------------------------------------------------------------
// Input snapshot
// ---------------------------------------------------------------------------

export interface RecurringDue {
  ruleId: string;
  kind: 'expense' | 'income';
  mode: 'auto' | 'remind';
  description: string;
  amountMinor: number;
  currency: string;
  nextRunOn: string; // YYYY-MM-DD
  paused: boolean;
  finished: boolean;
}

/** A "remind me" occurrence already waiting in the Bills inbox. */
export interface PendingReminder {
  ruleId: string;
  date: string;
  description: string;
  amountMinor: number;
  currency: string;
  kind: 'expense' | 'income';
}

export interface OwedToMe {
  personId: string;
  name: string;
  /** In base currency, > 0. */
  amountMinor: number;
  /** First local date we saw this person owing you (tracked by the app, see state.ts). */
  since: string;
}

export interface BudgetSnapshot {
  id: string;
  name: string;
  month: string; // YYYY-MM
  spentMinor: number;
  limitMinor: number;
  currency: string;
}

export interface WeekSpend {
  /** Monday (YYYY-MM-DD) of the week the summary describes. */
  weekStart: string;
  spentMinor: number;
  /** Average of previous full weeks since first activity; null with no history. */
  avgWeekMinor: number | null;
}

export interface PlanState {
  baseCurrency: string;
  recurring: RecurringDue[];
  pendingReminders: PendingReminder[];
  owedToMe: OwedToMe[];
  /** Spending for the week whose summary would be delivered next. */
  week: WeekSpend | null;
  budgets: BudgetSnapshot[];
  /** Budget alert ids already delivered/scheduled (fire once per budget per month per threshold). */
  firedBudgetAlerts: string[];
}

export interface PlannedNotification {
  id: string;
  triggerAt: Date;
  title: string;
  body: string;
  data: { url: string; kind: NotificationKind };
}

export type NotificationKind = 'recurring' | 'nudge' | 'weekly' | 'budget';

// ---------------------------------------------------------------------------
// Time helpers (local wall clock)
// ---------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, '0');

export function localIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local Date for a calendar date at HH:MM. */
export function atLocal(date: string, hhmm: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0);
}

export function addDaysIso(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return localIsoDate(new Date(y, m - 1, d + days));
}

export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

/** Monday of the week containing `date`. */
export function weekStartOf(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const dow = new Date(y, m - 1, d).getDay(); // 0 = Sunday
  return addDaysIso(date, -((dow + 6) % 7));
}

/** Next local date (today included) falling on `weekday` (0 = Sunday … 6 = Saturday). */
export function nextWeekday(today: string, weekday: number): string {
  const [y, m, d] = today.split('-').map(Number);
  const dow = new Date(y, m - 1, d).getDay();
  return addDaysIso(today, (weekday - dow + 7) % 7);
}

const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/**
 * Move a trigger out of quiet hours to the moment they end. Handles windows that wrap
 * midnight (22:00–08:00) and same-day windows (13:00–15:00). start == end means "no window".
 */
export function shiftOutOfQuietHours(at: Date, quiet: NotificationPrefs['quiet']): Date {
  if (!quiet.enabled) return at;
  const s = minutesOf(quiet.start);
  const e = minutesOf(quiet.end);
  if (s === e) return at;
  const t = at.getHours() * 60 + at.getMinutes();
  const day = localIsoDate(at);
  if (s < e) {
    return t >= s && t < e ? atLocal(day, quiet.end) : at;
  }
  if (t >= s) return atLocal(addDaysIso(day, 1), quiet.end); // late evening → tomorrow morning
  if (t < e) return atLocal(day, quiet.end); // early morning → this morning
  return at;
}

// ---------------------------------------------------------------------------
// Planner
// ---------------------------------------------------------------------------

export const TIMES = {
  billEve: '19:00',
  billMorning: '09:00',
  nudge: '19:00',
  weekly: '19:00',
} as const;

/** Budget alerts go out promptly (a few seconds after the crossing is noticed). */
export const BUDGET_DELAY_MS = 5_000;

export function recurringIds(ruleId: string, date: string) {
  return { eve: `${NOTIFICATION_ID_PREFIX}rec:${ruleId}:${date}:eve`, day: `${NOTIFICATION_ID_PREFIX}rec:${ruleId}:${date}:day` };
}
export const nudgeId = (date: string) => `${NOTIFICATION_ID_PREFIX}nudge:${date}`;
export const weeklyId = (weekStart: string) => `${NOTIFICATION_ID_PREFIX}weekly:${weekStart}`;
export const budgetAlertId = (budgetId: string, month: string, pct: 80 | 100) => `${NOTIFICATION_ID_PREFIX}budget:${budgetId}:${month}:${pct}`;

function money(minor: number, currency: string) {
  return formatMoney(minor, currency, { compact: Math.abs(minor) >= 100_000 });
}

export function planNotifications(state: PlanState, prefs: NotificationPrefs, now: Date): PlannedNotification[] {
  const today = localIsoDate(now);
  const out: PlannedNotification[] = [];
  const push = (n: Omit<PlannedNotification, 'triggerAt'> & { triggerAt: Date }) => {
    const at = shiftOutOfQuietHours(n.triggerAt, prefs.quiet);
    if (at.getTime() > now.getTime()) out.push({ ...n, triggerAt: at });
  };

  // a) Repeating bills / income.
  if (prefs.recurring) {
    const horizonEnd = addDaysIso(today, HORIZON_DAYS);
    for (const r of state.recurring) {
      if (r.paused || r.finished) continue;
      if (r.nextRunOn < today || r.nextRunOn > horizonEnd) continue;
      const amt = money(r.amountMinor, r.currency);
      const ids = recurringIds(r.ruleId, r.nextRunOn);
      push({
        id: ids.eve,
        triggerAt: atLocal(addDaysIso(r.nextRunOn, -1), TIMES.billEve),
        title: r.kind === 'income' ? `${r.description} expected tomorrow` : `${r.description} due tomorrow`,
        body:
          r.kind === 'income'
            ? `${amt}${r.mode === 'auto' ? ' will be added to your income automatically.' : '. We’ll put it in your Bills inbox to confirm.'}`
            : `${amt}${r.mode === 'auto' ? ' will be added automatically.' : '. We’ll put it in your Bills inbox to confirm.'}`,
        data: { url: '/bills?tab=recurring', kind: 'recurring' },
      });
      // Morning-of reminder for "remind me" bills, planned while the occurrence is still upcoming…
      if (r.mode === 'remind') {
        push({
          id: ids.day,
          triggerAt: atLocal(r.nextRunOn, TIMES.billMorning),
          title: r.kind === 'income' ? `Did ${r.description} arrive?` : `${r.description} is due today`,
          body: `${amt} · confirm it in your Bills inbox.`,
          data: { url: '/bills', kind: 'recurring' },
        });
      }
    }
    // …and kept (same id) once the occurrence has been materialized into the inbox, so opening the
    // app on the due date (which advances next_run_on) doesn't cancel the morning reminder.
    for (const p of state.pendingReminders) {
      if (p.date !== today) continue;
      push({
        id: recurringIds(p.ruleId, p.date).day,
        triggerAt: atLocal(p.date, TIMES.billMorning),
        title: p.kind === 'income' ? `Did ${p.description} arrive?` : `${p.description} is due today`,
        body: `${money(p.amountMinor, p.currency)} · confirm it in your Bills inbox.`,
        data: { url: '/bills', kind: 'recurring' },
      });
    }
  }

  // b) Settle-up nudge: only about money owed to YOU, only to you, only past a week and a threshold.
  if (prefs.nudge.enabled) {
    const date = nextWeekday(today, prefs.nudge.weekday);
    const at = atLocal(date, TIMES.nudge);
    const fire = at.getTime() > now.getTime() ? date : addDaysIso(date, 7);
    const eligible = state.owedToMe
      .filter((o) => o.amountMinor > 0 && daysBetween(o.since, fire) >= 7)
      .sort((a, b) => b.amountMinor - a.amountMinor || a.name.localeCompare(b.name));
    const total = eligible.reduce((s, o) => s + o.amountMinor, 0);
    if (eligible.length > 0 && total >= prefs.nudge.thresholdMinor) {
      const who =
        eligible.length === 1
          ? eligible[0].name
          : `${eligible[0].name} and ${eligible.length - 1} other${eligible.length === 2 ? '' : 's'}`;
      push({
        id: nudgeId(fire),
        triggerAt: atLocal(fire, TIMES.nudge),
        title: `${who} ${eligible.length === 1 ? 'owes' : 'owe'} you ${money(total, state.baseCurrency)}`,
        body: 'Open balances to send a reminder or record a payment.',
        data: { url: '/balances', kind: 'nudge' },
      });
    }
  }

  // c) Weekly summary, Sunday evening, about the week ending that Sunday. A week with nothing spent
  //    gets no ping (the plan is refreshed on every change, so a later expense brings it back).
  if (prefs.weekly.enabled && state.week && state.week.spentMinor > 0) {
    const sunday = addDaysIso(state.week.weekStart, 6);
    const { spentMinor, avgWeekMinor } = state.week;
    push({
      id: weeklyId(state.week.weekStart),
      triggerAt: atLocal(sunday, TIMES.weekly),
      title: `You spent ${money(spentMinor, state.baseCurrency)} this week`,
      body: weeklyComparison(spentMinor, avgWeekMinor),
      data: { url: '/insights', kind: 'weekly' },
    });
  }

  // d) Budgets crossing 80% / 100%: once per budget, month and threshold.
  if (prefs.budgets) {
    const fired = new Set(state.firedBudgetAlerts);
    const month = today.slice(0, 7);
    for (const b of state.budgets) {
      if (b.month !== month || b.limitMinor <= 0) continue;
      const pct = (b.spentMinor / b.limitMinor) * 100;
      const level: 80 | 100 | null = pct >= 100 ? 100 : pct >= 80 ? 80 : null;
      if (!level) continue;
      const id = budgetAlertId(b.id, b.month, level);
      if (fired.has(id)) continue;
      // Reaching 100% directly also counts as having passed 80%: only the 100% alert goes out.
      push({
        id,
        triggerAt: new Date(now.getTime() + BUDGET_DELAY_MS),
        title: level === 100 ? `${b.name} budget used up` : `${b.name} budget at ${Math.floor(pct)}%`,
        body:
          level === 100
            ? `${money(b.spentMinor, b.currency)} of ${money(b.limitMinor, b.currency)} spent this month.`
            : `${money(b.limitMinor - b.spentMinor, b.currency)} left of ${money(b.limitMinor, b.currency)} this month.`,
        data: { url: '/insights', kind: 'budget' },
      });
    }
  }

  // Deterministic order; keep the soonest within the OS limit.
  const byId = new Map(out.map((n) => [n.id, n]));
  return [...byId.values()]
    .sort((a, b) => a.triggerAt.getTime() - b.triggerAt.getTime() || a.id.localeCompare(b.id))
    .slice(0, MAX_SCHEDULED);
}

export function weeklyComparison(spentMinor: number, avgWeekMinor: number | null): string {
  if (avgWeekMinor === null || avgWeekMinor <= 0) return 'Tap to see where it went.';
  const pct = Math.round(((spentMinor - avgWeekMinor) / avgWeekMinor) * 100);
  if (pct === 0) return 'About the same as your weekly average.';
  return `${Math.abs(pct)}% ${pct < 0 ? 'less' : 'more'} than your weekly average.`;
}

/** A short fingerprint of a planned notification, to detect content/time changes for the same id. */
export function fingerprint(n: PlannedNotification): string {
  return `${n.triggerAt.getTime()}|${n.title}|${n.body}|${n.data.url}`;
}
