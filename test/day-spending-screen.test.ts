/** Day-wise spending on the Summary tab: a tap on a day shows the expenses its total adds up. */
import { act, createElement, Fragment, type ReactNode } from 'react';
// @ts-expect-error react-dom is here for react-native-web; its types aren't installed
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteExpense, saveExpense } from '../src/db/repo/expenses';
import { createGroup, getGroup, listGroupMembers } from '../src/db/repo/groups';
import { recordSettlement } from '../src/db/repo/settlements';
import type { AppDB } from '../src/db/types';
import { makeDb } from './helpers';
import { installMiniDom } from './support/miniDom';

type Props = Record<string, any>;
const at = {
  db: null as unknown as AppDB, me: '', went: [] as unknown[],
  /** What is on screen now: it goes when its component does. */
  buttons: new Set<Props>(), said: new Set<{ text: string }>(),
  chips: new Map<string, Props>(), range: {} as Props,
};
const words = (c: ReactNode): string => (Array.isArray(c) ? c.map(words).join('') : typeof c === 'string' || typeof c === 'number' ? String(c) : '');
const box = (p: Props) => createElement(Fragment, null, p.children as ReactNode);

vi.mock('expo-router', () => ({ router: { push: (x: unknown) => at.went.push(x) } }));
vi.mock('react-native', async () => {
  const { useEffect } = await import('react');
  return {
    Alert: {},
    Platform: { OS: 'android' },
    Text: box,
    View: box,
    Pressable: (p: Props) => {
      useEffect(() => {
        at.buttons.add(p);
        return () => void at.buttons.delete(p);
      });
      return box(p);
    },
  };
});
vi.mock('../src/db/client', () => ({ getDb: () => ({ db: at.db, me: at.me }) }));
vi.mock('../src/lib/haptics', () => ({ hapticSelection: () => {} }));
vi.mock('../src/ui/Icon', () => ({ Icon: () => null }));
vi.mock('../src/ui/peopleColors', () => ({ usePeopleColors: () => () => '#000000' }));
vi.mock('../src/ui/theme', () => ({ space: {}, font: {}, useTheme: () => ({ radius: {}, rule: 1, face: {}, form: {} }) }));
vi.mock('../src/ui/Segmented', () => ({ Segmented: (p: Props) => ((at.range = p), null) }));
vi.mock('../src/features/group/MonthSpending', () => ({ MonthSpending: () => null }));
vi.mock('../src/ui/components', async () => {
  const { useEffect } = await import('react');
  return {
    Card: box,
    Chip: (p: Props) => (at.chips.set(p.label, p), null),
    Field: () => null,
    Labelled: () => null,
    Money: () => null,
    SectionHeader: () => null,
    T: (p: Props) => {
      useEffect(() => {
        const line = { text: words(p.children) };
        at.said.add(line);
        return () => void at.said.delete(line);
      });
      return null;
    },
  };
});

const { SummaryTab } = await import('../src/features/group/SummaryTab');

let root: { render(e: unknown): void; unmount(): void } | null = null;
let g: string;
let asha: string;
let ravi: string;
const show = () => {
  const people = new Map(listGroupMembers(at.db, g).map((p) => [p.id, p]));
  const ctx = { group: getGroup(at.db, g)!, me: at.me, members: [...people.values()], people, name: (id: string) => (id === at.me ? 'You' : people.get(id)!.displayName) };
  root = createRoot(installMiniDom());
  act(() => root!.render(createElement(SummaryTab, { ctx })));
};
/** The days that open, with ▾ for the open ones, and every expense under them. */
const days = () => [...at.buttons].filter((b) => b.accessibilityState?.expanded !== undefined && /^Day \d/.test(b.accessibilityLabel)).map((b) => `${b.accessibilityState.expanded ? '▾' : '▸'} ${b.accessibilityLabel}`).sort((a, b) => (a.slice(2) < b.slice(2) ? -1 : 1));
const bills = () => [...at.buttons].map((b) => String(b.accessibilityLabel)).filter((l) => / (paid|got back) /.test(l));
const tap = (label: string) => act(() => [...at.buttons].find((b) => b.accessibilityLabel === label)!.onPress());
const add = (description: string, amountMinor: number, more: Partial<Parameters<typeof saveExpense>[1]> = {}) => {
  const r = saveExpense(at.db, {
    groupId: g, description, categoryId: 'cat_food', currency: 'INR', amountMinor, spentOn: '2026-12-21',
    payers: [{ personId: ravi, amountMinor }], splitType: 'equal', splitInputs: [at.me, asha, ravi].map((personId) => ({ personId })), ...more,
  });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value.id;
};

beforeEach(() => {
  const { db, me } = makeDb();
  Object.assign(at, { db, me, went: [], buttons: new Set(), said: new Set(), chips: new Map(), range: {} });
  g = createGroup(db, { name: 'Coorg', type: 'trip', startOn: '2026-12-20', endOn: '2026-12-22', newMembers: [{ displayName: 'Asha' }, { displayName: 'Ravi' }] });
  const id = (n: string) => listGroupMembers(db, g).find((m) => m.displayName === n)!.id;
  asha = id('Asha');
  ravi = id('Ravi');
  add('Homestay', 800000, { spentOn: '2026-12-20', payers: [{ personId: me, amountMinor: 500000 }, { personId: asha, amountMinor: 300000 }] });
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

const SUN = 'Day 1 · Sun, 20 Dec, ₹8,000.00';
const MON = 'Day 2 · Mon, 21 Dec, ₹1,900.00';

describe('a day under Day-wise spending', () => {
  it('opens to the expenses behind its total, earliest first, and closes again', () => {
    add('Dinner', 150000, { spentTime: '21:30' });
    add('Dinner coupon', 20000, { spentTime: '21:45', discount: true });
    add('Breakfast', 60000, { spentTime: '08:15', payers: [{ personId: at.me, amountMinor: 60000 }] });
    deleteExpense(at.db, add('Deleted cab', 99900));
    recordSettlement(at.db, { groupId: g, fromPersonId: asha, toPersonId: ravi, amountMinor: 50000, currency: 'INR', method: 'cash', settledOn: '2026-12-21' });
    show();
    expect(days()).toEqual([`▸ ${SUN}`, `▸ ${MON}`]);
    expect(bills()).toEqual([]);

    tap(MON);
    expect(days()).toEqual([`▸ ${SUN}`, `▾ ${MON}`]);
    expect(bills()).toEqual(['Breakfast, You paid ₹600.00, 8:15 am', 'Dinner, Ravi paid ₹1,500.00, 9:30 pm', 'Dinner coupon, Ravi got back ₹200.00, 9:45 pm']);
    // On screen a discount carries its minus, so the column adds up as it stands.
    expect([...at.said].map((s) => s.text)).toEqual(expect.arrayContaining(['₹600.00', '₹1,500.00', '−₹200.00']));

    tap(MON);
    expect(days()).toEqual([`▸ ${SUN}`, `▸ ${MON}`]);
    expect(bills()).toEqual([]);
  });

  it('stays open while another one opens, and a tap on an expense goes to it', () => {
    const cab = add('Cab', 190000);
    show();
    tap(SUN);
    tap(MON);
    expect(days()).toEqual([`▾ ${SUN}`, `▾ ${MON}`]);
    expect(bills().sort()).toEqual(['Cab, Ravi paid ₹1,900.00', 'Homestay, 2 people paid ₹8,000.00']);
    tap('Cab, Ravi paid ₹1,900.00');
    expect(at.went).toEqual([{ pathname: '/expense/new', params: { id: cab } }]);
  });

  it('has nothing to open without expenses, but does when they come to zero', () => {
    add('Museum', 30000, { spentTime: '11:00' });
    add('Museum refund', 30000, { spentTime: '16:00', discount: true });
    show();
    expect([...at.said].map((s) => s.text)).toContain('Day 3 · Tue, 22 Dec');
    expect(days()).toEqual([`▸ ${SUN}`, '▸ Day 2 · Mon, 21 Dec, ₹0.00']);
    tap('Day 2 · Mon, 21 Dec, ₹0.00');
    expect(bills()).toEqual(['Museum, Ravi paid ₹300.00, 11:00 am', 'Museum refund, Ravi got back ₹300.00, 4:00 pm']);
  });

  it('follows the currency picked on top', () => {
    add('Boat ride', 4000, { spentOn: '2026-12-20', currency: 'USD', fxRateToBase: 83 });
    add('Cab', 190000);
    show();
    tap(SUN);
    tap(MON);
    act(() => at.chips.get('USD')!.onPress());
    expect(days()).toEqual(['▾ Day 1 · Sun, 20 Dec, $40.00']);
    expect(bills()).toEqual(['Boat ride, Ravi paid $40.00']);
  });

  it('keeps up with changes while it’s open', () => {
    const cab = add('Cab', 100000);
    const tea = add('Tea', 90000);
    show();
    tap(MON);
    act(() => deleteExpense(at.db, tea));
    expect(days()).toEqual([`▸ ${SUN}`, '▾ Day 2 · Mon, 21 Dec, ₹1,000.00']);
    expect(bills()).toEqual(['Cab, Ravi paid ₹1,000.00']);
    act(() => deleteExpense(at.db, cab));
    expect(days()).toEqual([`▸ ${SUN}`]);
    expect(bills()).toEqual([]);
  });

  it('has the same minus on a refund, on a day that got more back than it cost, and on all days together', () => {
    add('Homestay refund', 900000, { discount: true });
    show();
    const refunded = 'Day 2 · Mon, 21 Dec, −₹9,000.00';
    expect(days()).toEqual([`▸ ${SUN}`, `▸ ${refunded}`]);
    tap(refunded);
    expect([...at.said].filter((s) => s.text === '−₹9,000.00')).toHaveLength(2);
    expect([...at.said].map((s) => s.text)).toContain('−₹1,000.00 over 3 days');
  });

  it('opens under All time too, also a day that comes to zero', () => {
    add('Museum', 30000, { spentTime: '11:00' });
    add('Museum refund', 30000, { spentTime: '16:00', discount: true });
    show();
    act(() => at.range.onChange('all'));
    tap('Sun, 20 Dec, ₹8,000.00');
    expect(bills()).toEqual(['Homestay, 2 people paid ₹8,000.00']);
    tap('Sun, 20 Dec, ₹8,000.00');
    tap('Mon, 21 Dec, ₹0.00');
    expect(bills()).toEqual(['Museum, Ravi paid ₹300.00, 11:00 am', 'Museum refund, Ravi got back ₹300.00, 4:00 pm']);
  });
});
