/** Month totals of a group: what is counted, which month opens, and what the card on the Summary tab says. */
import { act, createElement, type ReactNode } from 'react';
// @ts-expect-error react-dom is here for react-native-web; its types aren't installed
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { groupMonths, groupSummary, type GroupMonth } from '../src/db/queries/groupReports';
import { deleteExpense, saveExpense } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers } from '../src/db/repo/groups';
import { recordSettlement } from '../src/db/repo/settlements';
import type { AppDB } from '../src/db/types';
import { monthBars, monthBounds, shareOfTotal, shownMonth } from '../src/features/group/months';
import { makeDbWithUsdRate, mulberry32 } from './helpers';
import { installMiniDom } from './support/miniDom';

type Props = Record<string, any>;
const at = { db: null as unknown as AppDB, me: '', pressables: new Map<string, Props>(), text: [] as string[] };
const flat = (c: ReactNode): string => (Array.isArray(c) ? c.map(flat).join('') : typeof c === 'string' || typeof c === 'number' ? String(c) : '');

vi.mock('react-native', () => ({
  View: (p: Props) => createElement('div', null, p.children as ReactNode),
  Pressable: (p: Props) => {
    at.pressables.set(p.accessibilityLabel, p);
    return createElement('div', null, p.children as ReactNode);
  },
  StyleSheet: { hairlineWidth: 1 },
}));
vi.mock('../src/db/client', () => ({ getDb: () => ({ db: at.db, me: at.me }) }));
vi.mock('../src/ui/theme', () => ({ space: {}, font: {}, useTheme: () => ({ chart: ['#000000'], radius: {} }) }));
vi.mock('../src/ui/components', () => ({
  Card: (p: Props) => createElement('div', null, p.children as ReactNode),
  T: (p: Props) => {
    at.text.push(flat(p.children));
    return null;
  },
}));
vi.mock('../src/ui/Segmented', () => ({
  Segmented: (p: Props) => {
    for (const o of p.options) at.pressables.set(o.label, { onPress: () => p.onChange(o.key), selected: o.key === p.value });
    return null;
  },
}));
vi.mock('../src/features/reports/PeriodPicker', () => ({
  StepButton: (p: Props) => {
    at.pressables.set(p.a11y, p);
    return null;
  },
}));

const { MonthSpending } = await import('../src/features/group/MonthSpending');

let groupId: string;
let asha: string;
let ravi: string;
beforeEach(() => {
  const { db, me } = makeDbWithUsdRate();
  groupId = createGroup(db, { name: 'Flat 302', type: 'home', newMembers: [{ displayName: 'Asha' }, { displayName: 'Ravi' }] });
  const id = (n: string) => listGroupMembers(db, groupId).find((p) => p.displayName === n)!.id;
  Object.assign(at, { db, me });
  asha = id('Asha');
  ravi = id('Ravi');
});

/** A bill shared equally by `who` (default: all three). */
function bill(spentOn: string, amountMinor: number, o: { who?: string[]; payer?: string; currency?: string; discount?: boolean } = {}) {
  const r = saveExpense(at.db, {
    groupId, description: 'Bill', categoryId: 'cat_food', currency: o.currency ?? 'INR', amountMinor, spentOn, discount: o.discount,
    payers: [{ personId: o.payer ?? at.me, amountMinor }],
    splitType: 'equal', splitInputs: (o.who ?? [at.me, asha, ravi]).map((personId) => ({ personId })),
  });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value.id;
}
const months = (currency = 'INR') => groupMonths(at.db, groupId, currency, at.me);

describe('groupMonths', () => {
  it('adds up each month, with my share whoever paid', () => {
    bill('2026-10-01', 90000);
    bill('2026-10-31', 30000, { payer: asha, who: [asha, ravi] });
    bill('2026-12-01', 60000, { payer: asha });
    expect(months()).toEqual([
      { ym: '2026-10', totalMinor: 120000, shareMinor: 30000, expenseCount: 2 },
      { ym: '2026-12', totalMinor: 60000, shareMinor: 20000, expenseCount: 1 },
    ]);
  });

  it('leaves out settle-ups, deposits and deleted bills, takes discounts off, keeps currencies apart', () => {
    bill('2026-12-02', 90000);
    bill('2026-12-05', 30000, { discount: true });
    deleteExpense(at.db, bill('2026-12-06', 50000));
    bill('2026-12-07', 3000, { currency: 'USD' });
    recordSettlement(at.db, { groupId, fromPersonId: asha, toPersonId: at.me, amountMinor: 20000, currency: 'INR', method: 'cash', settledOn: '2026-11-08' });
    recordSettlement(at.db, { groupId, fromPersonId: ravi, toPersonId: at.me, amountMinor: 70000, currency: 'INR', method: 'cash', settledOn: '2026-12-08', kind: 'deposit' });
    expect(months()).toEqual([{ ym: '2026-12', totalMinor: 60000, shareMinor: 20000, expenseCount: 2 }]);
    expect(months('USD')).toEqual([{ ym: '2026-12', totalMinor: 3000, shareMinor: 1000, expenseCount: 1 }]);
    expect(months('EUR')).toEqual([]);
  });

  it('property: the months add up to the group total and to everyone’s cost', () => {
    const rnd = mulberry32(20261231);
    const everyone = [at.me, asha, ravi];
    for (let k = 0; k < 120; k++) {
      const who = everyone.filter(() => rnd() < 0.7);
      bill(`202${5 + Math.floor(rnd() * 2)}-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-15`, 1 + Math.floor(rnd() * 99999), {
        who: who.length ? who : [at.me], payer: everyone[Math.floor(rnd() * 3)], discount: rnd() < 0.15, currency: rnd() < 0.9 ? 'INR' : 'USD',
      });
    }
    for (const c of ['INR', 'USD']) {
      const s = groupSummary(at.db, groupId, c)!;
      for (const m of s.members) {
        const rows = groupMonths(at.db, groupId, c, m.personId);
        expect(rows.reduce((a, r) => a + r.shareMinor, 0)).toBe(m.shareMinor);
        expect(rows.reduce((a, r) => a + r.totalMinor, 0)).toBe(s.totalSpendMinor);
        expect(rows.reduce((a, r) => a + r.expenseCount, 0)).toBe(s.expenseCount);
        expect(rows.map((r) => r.ym)).toEqual([...new Set(rows.map((r) => r.ym))].sort());
      }
    }
  });
});

describe('which month', () => {
  const row = (ym: string): GroupMonth => ({ ym, totalMinor: 100, shareMinor: 50, expenseCount: 1 });

  it('opens on this month, or on the latest one with bills when this month has none yet', () => {
    expect(shownMonth([row('2026-11'), row('2026-12')], '2026-12', null)).toBe('2026-12');
    expect(shownMonth([row('2026-11'), row('2026-12')], '2027-01', null)).toBe('2026-12');
    expect(shownMonth([row('2026-12'), row('2027-03')], '2027-01', null)).toBe('2026-12'); // a bill dated ahead
    expect(shownMonth([row('2027-03')], '2027-01', null)).toBe('2027-03');
    expect(shownMonth([], '2027-01', null)).toBe('2027-01');
  });

  it('goes from the first bill to this month, or to a later bill', () => {
    expect(monthBounds([row('2025-11'), row('2026-02')], '2026-12')).toEqual({ first: '2025-11', last: '2026-12' });
    expect(monthBounds([row('2027-03')], '2027-01')).toEqual({ first: '2027-01', last: '2027-03' });
    expect(shownMonth([row('2026-11')], '2026-12', '2026-05')).toBe('2026-11'); // the other currency started later
    expect(shownMonth([row('2026-11')], '2026-12', '2027-05')).toBe('2026-12');
  });

  it('bars end at that month, across a new year, with quiet months as zero', () => {
    expect(monthBars([row('2025-11'), row('2026-01')], '2026-01').map((b) => [b.ym, b.totalMinor])).toEqual([['2025-11', 100], ['2025-12', 0], ['2026-01', 100]]);
  });

  it('says my part of the total only when that means something', () => {
    expect(shareOfTotal(390024, 1787100)).toBe('22% of total group spending');
    expect(shareOfTotal(0, 100)).toBe('0% of total group spending');
    expect(shareOfTotal(100, 100)).toBe('100% of total group spending');
    expect(shareOfTotal(1, 1000)).toBe('Under 1% of total group spending');
    expect(shareOfTotal(999, 1000)).toBe('Over 99% of total group spending');
    for (const [s, t] of [[0, 0], [-5, 100], [5, -100], [150, 100]]) expect(shareOfTotal(s, t)).toBeNull();
  });
});

describe('the card on the Summary tab', () => {
  let root: { render(e: unknown): void; unmount(): void } | null = null;
  let view: 'all' | 'month' = 'month';
  const draw = () => {
    at.text = [];
    at.pressables = new Map();
    act(() => root!.render(createElement(MonthSpending, { groupId, me: at.me, currency: 'INR', view, onView: (v) => (view = v) })));
  };
  const open = (v: typeof view) => {
    view = v;
    root = createRoot(installMiniDom());
    draw();
  };
  const press = (label: string) => {
    at.text = [];
    const p = at.pressables.get(label)!;
    at.pressables = new Map();
    act(() => p.onPress());
  };
  const bars = () => [...at.pressables.keys()].filter((k) => k.includes('total spent'));
  beforeEach(() => void vi.useFakeTimers({ now: new Date(2026, 11, 31, 1, 30), toFake: ['Date'] }));
  afterEach(() => {
    act(() => root?.unmount());
    vi.useRealTimers();
  });

  it('a month: three bars, the total, my share and its part, and arrows that stop at the ends', () => {
    bill('2026-10-10', 90000);
    bill('2026-12-10', 60000);
    open('month');
    expect(at.text).toEqual(expect.arrayContaining(['December 2026', '₹600.00', '₹200.00', '33% of total group spending']));
    expect(bars()).toEqual([
      'October 2026, total spent ₹900.00, your share ₹300.00',
      'November 2026, total spent ₹0.00, your share ₹0.00',
      'December 2026, total spent ₹600.00, your share ₹200.00',
    ]);
    expect(at.pressables.get('Next month')!.disabled).toBe(true);
    press('Previous month');
    expect(at.text).toContain('November 2026');
    expect(at.text.join('|')).toMatch(/0 expenses ·/);
    expect(at.text.join('|')).not.toMatch(/% of total/);
    // A bar opens its month; before the first bill there is nothing to open.
    press('October 2026, total spent ₹900.00, your share ₹300.00');
    expect(at.text).toEqual(expect.arrayContaining(['October 2026', '₹300.00']));
    expect(at.pressables.get('Previous month')!.disabled).toBe(true);
    expect(at.pressables.get('September 2026, total spent ₹0.00, your share ₹0.00')!.disabled).toBe(true);
  });

  it('all time: everything together, no bars, and back to the months', () => {
    bill('2026-10-10', 90000);
    bill('2026-12-10', 60000);
    open('all');
    expect(at.text).toEqual(expect.arrayContaining(['₹1,500.00', '₹500.00', '33% of total group spending']));
    expect(bars()).toEqual([]);
    press('By month');
    expect(view).toBe('month');
  });

  it('a month where refunds outweigh the bills shows what it is, without a percentage', () => {
    bill('2026-11-10', 90000);
    bill('2026-12-10', 30000, { discount: true });
    open('month');
    expect(at.text).toEqual(expect.arrayContaining(['-₹300.00', '-₹100.00']));
    expect(at.text.join('|')).not.toMatch(/% of total/);
  });

  it('a new group has nothing to switch between', () => {
    open('month');
    expect([...at.pressables.keys()]).toEqual([]);
    expect(at.text).toContain('₹0.00');
  });
});
