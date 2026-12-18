import { describe, expect, it } from 'vitest';
import { saveBudget } from '../src/db/repo/budgets';
import { saveExpense } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers } from '../src/db/repo/groups';
import { createRecurring, materializeDue, pauseRecurring } from '../src/db/repo/recurring';
import { recordSettlement } from '../src/db/repo/settlements';
import {
  budgetAlertId,
  DEFAULT_PREFS,
  nextWeekday,
  nudgeId,
  parsePrefs,
  planNotifications,
  recurringIds,
  shiftOutOfQuietHours,
  weekStartOf,
  weeklyComparison,
  weeklyId,
  type NotificationPrefs,
  type PlanState,
} from '../src/features/notifications/planner';
import { collectPlanState, markBudgetAlertsFired, readFiredBudgetAlerts, trackOwedSince, weekSpend } from '../src/features/notifications/state';
import { makeDb } from './helpers';

// All times are device-local; tests build them with the local Date constructor so they hold in any TZ.
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min);
const prefs = (p: Partial<NotificationPrefs> = {}): NotificationPrefs => ({ ...DEFAULT_PREFS, ...p });
const empty = (s: Partial<PlanState> = {}): PlanState => ({
  baseCurrency: 'INR',
  recurring: [],
  pendingReminders: [],
  owedToMe: [],
  week: null,
  budgets: [],
  firedBudgetAlerts: [],
  ...s,
});
const rentRule = (over: Partial<PlanState['recurring'][number]> = {}): PlanState['recurring'][number] => ({
  ruleId: 'r1',
  kind: 'expense',
  mode: 'auto',
  description: 'Rent',
  amountMinor: 1_500_000,
  currency: 'INR',
  nextRunOn: '2026-12-18',
  paused: false,
  finished: false,
  ...over,
});

describe('quiet hours', () => {
  const q = { enabled: true, start: '22:00', end: '08:00' };
  it('moves late-evening triggers to the next morning and early-morning ones to this morning', () => {
    expect(shiftOutOfQuietHours(at(2026, 12, 17, 23, 30), q)).toEqual(at(2026, 12, 18, 8, 0));
    expect(shiftOutOfQuietHours(at(2026, 12, 17, 6, 0), q)).toEqual(at(2026, 12, 17, 8, 0));
    expect(shiftOutOfQuietHours(at(2026, 12, 17, 19, 0), q)).toEqual(at(2026, 12, 17, 19, 0));
    expect(shiftOutOfQuietHours(at(2026, 12, 17, 22, 0), q)).toEqual(at(2026, 12, 18, 8, 0));
    expect(shiftOutOfQuietHours(at(2026, 12, 17, 8, 0), q)).toEqual(at(2026, 12, 17, 8, 0)); // end is exclusive
  });
  it('handles same-day windows, a disabled window and start == end', () => {
    expect(shiftOutOfQuietHours(at(2026, 12, 17, 14, 0), { enabled: true, start: '13:00', end: '15:00' })).toEqual(at(2026, 12, 17, 15, 0));
    expect(shiftOutOfQuietHours(at(2026, 12, 17, 23, 0), { ...q, enabled: false })).toEqual(at(2026, 12, 17, 23, 0));
    expect(shiftOutOfQuietHours(at(2026, 12, 17, 23, 0), { enabled: true, start: '09:00', end: '09:00' })).toEqual(at(2026, 12, 17, 23, 0));
  });
});

describe('recurring reminders', () => {
  const now = at(2026, 12, 17, 12);

  it('plans "due tomorrow" the evening before, with a stable id', () => {
    const plan = planNotifications(empty({ recurring: [rentRule()] }), prefs(), now);
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ id: recurringIds('r1', '2026-12-18').eve, title: 'Rent due tomorrow', data: { url: '/bills?tab=recurring', kind: 'recurring' } });
    expect(plan[0].triggerAt).toEqual(at(2026, 12, 17, 19, 0));
    expect(plan[0].body).toMatch(/^₹15,000.*added automatically/);
    // Same input, same plan: ids are deterministic.
    expect(planNotifications(empty({ recurring: [rentRule()] }), prefs(), now)).toEqual(plan);
  });

  it('adds the morning-of reminder for "remind me" bills; income is worded as expected money', () => {
    const plan = planNotifications(empty({ recurring: [rentRule({ mode: 'remind' }), rentRule({ ruleId: 'r2', kind: 'income', description: 'Salary', nextRunOn: '2026-12-20' })] }), prefs(), now);
    expect(plan.map((n) => n.id)).toEqual([recurringIds('r1', '2026-12-18').eve, recurringIds('r1', '2026-12-18').day, recurringIds('r2', '2026-12-20').eve]);
    expect(plan[1]).toMatchObject({ title: 'Rent is due today', data: { url: '/bills' } });
    expect(plan[1].triggerAt).toEqual(at(2026, 12, 18, 9, 0));
    expect(plan[2].title).toBe('Salary expected tomorrow');
  });

  it('skips paused, finished, past-trigger and beyond-horizon rules, and respects the pref', () => {
    const rules = [
      rentRule({ ruleId: 'p', paused: true }),
      rentRule({ ruleId: 'f', finished: true }),
      rentRule({ ruleId: 'today-auto', nextRunOn: '2026-12-17' }), // eve trigger was yesterday
      rentRule({ ruleId: 'far', nextRunOn: '2027-02-01' }),
    ];
    expect(planNotifications(empty({ recurring: rules }), prefs(), now)).toEqual([]);
    expect(planNotifications(empty({ recurring: [rentRule()] }), prefs({ recurring: false }), now)).toEqual([]);
  });

  it('keeps the morning reminder (same id) after the occurrence moved into the inbox', () => {
    const early = at(2026, 12, 18, 6, 0);
    const pending = [{ ruleId: 'r1', date: '2026-12-18', description: 'Rent', amountMinor: 1_500_000, currency: 'INR', kind: 'expense' as const }];
    // next_run_on already advanced to January after materialization; the inbox draft carries the reminder.
    const plan = planNotifications(empty({ recurring: [rentRule({ mode: 'remind', nextRunOn: '2027-01-18' })], pendingReminders: pending }), prefs(), early);
    expect(plan.map((n) => n.id)).toEqual([recurringIds('r1', '2026-12-18').day]);
  });

  it('shifts reminders out of quiet hours', () => {
    const late = { ...DEFAULT_PREFS.quiet, start: '18:00', end: '08:00' };
    const plan = planNotifications(empty({ recurring: [rentRule()] }), prefs({ quiet: late }), now);
    expect(plan[0].triggerAt).toEqual(at(2026, 12, 18, 8, 0));
  });
});

describe('settle-up nudge', () => {
  const friday = at(2026, 12, 18, 12); // Fri 18 Dec 2026
  const on = (p: Partial<NotificationPrefs['nudge']> = {}) => prefs({ nudge: { enabled: true, weekday: 6, thresholdMinor: 50_000, ...p } });
  const owed = [
    { personId: 'a', name: 'Asha', amountMinor: 200_000, since: '2026-12-01' },
    { personId: 'r', name: 'Ravi', amountMinor: 80_000, since: '2026-12-05' },
    { personId: 'n', name: 'New', amountMinor: 40_000, since: '2026-12-18' }, // < 7 days at fire time
  ];

  it('is off by default', () => {
    expect(planNotifications(empty({ owedToMe: owed }), prefs(), friday)).toEqual([]);
  });

  it('fires on the chosen weekday at 7 pm about people owing for at least a week', () => {
    const plan = planNotifications(empty({ owedToMe: owed }), on(), friday);
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ id: nudgeId('2026-12-19'), title: 'Asha and 1 other owe you ₹2,800', data: { url: '/balances' } });
    expect(plan[0].triggerAt).toEqual(at(2026, 12, 19, 19, 0));
  });

  it('applies the threshold, the age rule and rolls over to next week after 7 pm', () => {
    expect(planNotifications(empty({ owedToMe: owed }), on({ thresholdMinor: 500_000 }), friday)).toEqual([]);
    expect(planNotifications(empty({ owedToMe: [owed[2]] }), on(), friday)).toEqual([]);
    const satLate = at(2026, 12, 19, 20);
    const plan = planNotifications(empty({ owedToMe: [owed[0]] }), on(), satLate);
    expect(plan[0]).toMatchObject({ id: nudgeId('2026-12-26'), title: 'Asha owes you ₹2,000' });
  });
});

describe('weekly summary', () => {
  const week = { weekStart: '2026-12-14', spentMinor: 435_000, avgWeekMinor: 494_000 };
  it('is off by default and lands Sunday 7 pm with a comparison', () => {
    const now = at(2026, 12, 17, 12);
    expect(planNotifications(empty({ week }), prefs(), now)).toEqual([]);
    const plan = planNotifications(empty({ week }), prefs({ weekly: { enabled: true } }), now);
    expect(plan[0]).toMatchObject({ id: weeklyId('2026-12-14'), title: 'You spent ₹4,350 this week', body: '12% less than your weekly average.' });
    expect(plan[0].triggerAt).toEqual(at(2026, 12, 20, 19, 0));
    expect(planNotifications(empty({ week: { ...week, spentMinor: 0 } }), prefs({ weekly: { enabled: true } }), now)).toEqual([]);
  });
  it('words the comparison sensibly', () => {
    expect(weeklyComparison(100, null)).toBe('Tap to see where it went.');
    expect(weeklyComparison(100, 100)).toBe('About the same as your weekly average.');
    expect(weeklyComparison(150, 100)).toBe('50% more than your weekly average.');
  });
});

describe('budget alerts', () => {
  const now = at(2026, 12, 17, 12);
  const food = (spentMinor: number) => ({ id: 'b1', name: 'Food', month: '2026-12', spentMinor, limitMinor: 1_000_000, currency: 'INR' });
  it('alerts at 80% and 100%, once per budget per month', () => {
    expect(planNotifications(empty({ budgets: [food(700_000)] }), prefs(), now)).toEqual([]);
    const at80 = planNotifications(empty({ budgets: [food(850_000)] }), prefs(), now);
    expect(at80[0]).toMatchObject({ id: budgetAlertId('b1', '2026-12', 80), title: 'Food budget at 85%' });
    expect(at80[0].triggerAt.getTime()).toBeGreaterThan(now.getTime());
    expect(planNotifications(empty({ budgets: [food(850_000)], firedBudgetAlerts: [at80[0].id] }), prefs(), now)).toEqual([]);
    const over = planNotifications(empty({ budgets: [food(1_200_000)], firedBudgetAlerts: [at80[0].id] }), prefs(), now);
    expect(over[0]).toMatchObject({ id: budgetAlertId('b1', '2026-12', 100), title: 'Food budget used up' });
    expect(planNotifications(empty({ budgets: [{ ...food(1_200_000), month: '2026-11' }] }), prefs(), now)).toEqual([]);
    expect(planNotifications(empty({ budgets: [food(1_200_000)] }), prefs({ budgets: false }), now)).toEqual([]);
  });
});

describe('prefs + helpers', () => {
  it('parses stored prefs defensively', () => {
    expect(parsePrefs(undefined)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('not json')).toEqual(DEFAULT_PREFS);
    const p = parsePrefs(JSON.stringify({ weekly: { enabled: true }, nudge: { enabled: true, weekday: 9, thresholdMinor: -5 }, quiet: { start: '25:00' } }));
    expect(p.weekly.enabled).toBe(true);
    expect(p.nudge).toEqual({ enabled: true, weekday: DEFAULT_PREFS.nudge.weekday, thresholdMinor: DEFAULT_PREFS.nudge.thresholdMinor });
    expect(p.quiet.start).toBe('22:00');
    expect(DEFAULT_PREFS.nudge.enabled || DEFAULT_PREFS.weekly.enabled).toBe(false); // opt-in kinds
  });
  it('computes weeks and weekdays', () => {
    expect(weekStartOf('2026-12-17')).toBe('2026-12-14'); // Thu → Mon
    expect(weekStartOf('2026-12-20')).toBe('2026-12-14'); // Sun → Mon
    expect(nextWeekday('2026-12-17', 6)).toBe('2026-12-19');
    expect(nextWeekday('2026-12-17', 4)).toBe('2026-12-17');
  });
  it('caps and orders the plan', () => {
    const rules = Array.from({ length: 80 }, (_, i) => rentRule({ ruleId: `r${String(i).padStart(2, '0')}`, mode: 'remind' }));
    const plan = planNotifications(empty({ recurring: rules }), prefs(), at(2026, 12, 17, 12));
    expect(plan.length).toBe(48);
    expect(plan.every((n, i) => i === 0 || plan[i - 1].triggerAt <= n.triggerAt)).toBe(true);
  });
});

describe('state from the database', () => {
  const dinner = (groupId: string, payer: string, sharers: string[], amountMinor: number, spentOn: string) => ({
    groupId, description: 'Dinner', categoryId: 'cat_food', currency: 'INR', amountMinor, spentOn,
    payers: [{ personId: payer, amountMinor }], splitType: 'equal' as const, splitInputs: sharers.map((personId) => ({ personId })),
  });

  it('tracks since when each friend has owed you and forgets them once settled', () => {
    const { db, me } = makeDb();
    const g = createGroup(db, { name: 'Flat', type: 'home', newMembers: [{ displayName: 'Asha' }] });
    const asha = listGroupMembers(db, g).find((p) => p.displayName === 'Asha')!.id;
    saveExpense(db, dinner(g, me, [me, asha], 100_000, '2026-12-01'));
    expect(trackOwedSince(db, me, '2026-12-10', 'INR')).toEqual([{ personId: asha, name: 'Asha', amountMinor: 50_000, since: '2026-12-10' }]);
    expect(trackOwedSince(db, me, '2026-12-17', 'INR')[0].since).toBe('2026-12-10'); // first-seen date is kept
    recordSettlement(db, { groupId: g, fromPersonId: asha, toPersonId: me, amountMinor: 50_000, currency: 'INR', method: 'cash' });
    expect(trackOwedSince(db, me, '2026-12-18', 'INR')).toEqual([]);
    saveExpense(db, dinner(g, me, [me, asha], 100_000, '2026-12-19'));
    expect(trackOwedSince(db, me, '2026-12-19', 'INR')[0].since).toBe('2026-12-19'); // a new debt starts a new clock
  });

  it('preview mode does not touch the tracker', () => {
    const { db, me } = makeDb();
    const g = createGroup(db, { name: 'Flat', type: 'home', newMembers: [{ displayName: 'Asha' }] });
    const asha = listGroupMembers(db, g).find((p) => p.displayName === 'Asha')!.id;
    saveExpense(db, dinner(g, me, [me, asha], 100_000, '2026-12-01'));
    collectPlanState(db, me, at(2026, 12, 10), { persist: false });
    expect(trackOwedSince(db, me, '2026-12-17', 'INR')[0].since).toBe('2026-12-17');
  });

  it('computes this week vs the average of previous active weeks', () => {
    const { db, me } = makeDb();
    const g = createGroup(db, { name: 'Flat', type: 'home', newMembers: [] });
    saveExpense(db, dinner(g, me, [me], 300_000, '2026-11-30')); // week of 30 Nov
    saveExpense(db, dinner(g, me, [me], 500_000, '2026-12-08')); // week of 7 Dec
    saveExpense(db, dinner(g, me, [me], 200_000, '2026-12-15')); // this week
    const w = weekSpend(db, me, at(2026, 12, 17, 12));
    expect(w).toEqual({ weekStart: '2026-12-14', spentMinor: 200_000, avgWeekMinor: 400_000 });
    // Sunday after 7 pm: the next summary is about next week.
    expect(weekSpend(db, me, at(2026, 12, 20, 20)).weekStart).toBe('2026-12-21');
  });

  it('collects recurring rules, pending reminders and prunes old budget alert ids', () => {
    const { db, me } = makeDb();
    const template = {
      kind: 'expense' as const,
      draft: { groupId: null, description: 'Rent', categoryId: 'cat_rent', currency: 'INR', amountMinor: 1_500_000, payers: [{ personId: me, amountMinor: 1_500_000 }], splitType: 'equal' as const, splitInputs: [{ personId: me }] },
    };
    const remind = createRecurring(db, { template, mode: 'remind', freq: 'monthly', startsOn: '2026-12-17' });
    const paused = createRecurring(db, { template, mode: 'auto', freq: 'monthly', startsOn: '2026-12-20' });
    pauseRecurring(db, paused);
    materializeDue(db, '2026-12-17');
    const s = collectPlanState(db, me, at(2026, 12, 17, 7));
    expect(s.recurring.map((r) => [r.ruleId === remind, r.paused, r.nextRunOn]).sort()).toEqual([[false, true, '2026-12-20'], [true, false, '2027-01-17']].sort());
    expect(s.pendingReminders).toEqual([{ ruleId: remind, date: '2026-12-17', description: 'Rent', amountMinor: 1_500_000, currency: 'INR', kind: 'expense' }]);
    const plan = planNotifications(s, prefs(), at(2026, 12, 17, 7));
    expect(plan.map((n) => n.id)).toEqual([recurringIds(remind, '2026-12-17').day]);

    markBudgetAlertsFired(db, ['h:budget:b1:2026-11:80'], '2026-11');
    markBudgetAlertsFired(db, ['h:budget:b1:2026-12:80'], '2026-12');
    expect(readFiredBudgetAlerts(db, '2026-12')).toEqual(['h:budget:b1:2026-12:80']);
  });

  it('plans a budget alert from real budget progress, once', () => {
    const { db, me } = makeDb();
    const g = createGroup(db, { name: 'Flat', type: 'home', newMembers: [] });
    const res = saveBudget(db, { categoryId: 'cat_food', amountMinor: 1_000_000, startsOn: '2026-12-01' });
    expect(res.ok).toBe(true);
    saveExpense(db, dinner(g, me, [me], 900_000, '2026-12-10'));
    const now = at(2026, 12, 17, 12);
    const s1 = collectPlanState(db, me, now);
    expect(s1.budgets).toEqual([expect.objectContaining({ name: 'Food & Dining', spentMinor: 900_000, limitMinor: 1_000_000, month: '2026-12' })]);
    const plan = planNotifications(s1, prefs(), now);
    expect(plan.map((n) => n.title)).toEqual(['Food & Dining budget at 90%']);
    markBudgetAlertsFired(db, plan.map((n) => n.id), '2026-12');
    expect(planNotifications(collectPlanState(db, me, now), prefs(), now)).toEqual([]);
  });
});
