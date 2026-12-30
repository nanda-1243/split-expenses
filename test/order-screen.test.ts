/** The "Drag into order" screen over a real database: what it lists, what Save stores, when it asks before leaving. */
import { act, createElement, type ReactNode } from 'react';
// @ts-expect-error react-dom is here for react-native-web; its types aren't installed
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getExpenseOrder, getSortChoice, removeExpenseOrder, saveExpenseOrder } from '../src/db/repo/expenseOrder';
import { deleteExpense, saveExpense } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers } from '../src/db/repo/groups';
import { recordSettlement } from '../src/db/repo/settlements';
import type { AppDB } from '../src/db/types';
import { makeDb } from './helpers';
import { installMiniDom } from './support/miniDom';

type Props = Record<string, any>;
const at = {
  db: null as unknown as AppDB,
  me: '',
  params: {} as Record<string, string>,
  list: null as Props | null,
  buttons: new Map<string, Props>(),
  text: [] as string[],
  empty: null as Props | null,
  prevent: false,
  onBlocked: null as ((o: { repeat: () => void }) => void) | null,
  left: 0,
  asked: [] as string[],
  answer: true,
};
/** Leaving, the way the navigator does it: a screen that prevents it is asked first. */
const leave = () => (at.prevent ? at.onBlocked!({ repeat: () => at.left++ }) : at.left++);

vi.mock('expo-router', () => ({
  useLocalSearchParams: () => at.params,
  usePreventRemove: (on: boolean, cb: typeof at.onBlocked) => {
    at.prevent = on;
    at.onBlocked = cb;
    return () => {
      at.prevent = false;
    };
  },
}));
vi.mock('react-native', () => ({ View: (p: Props) => createElement('div', null, p.children as ReactNode) }));
vi.mock('../src/db/client', () => ({ getDb: () => ({ db: at.db, me: at.me }) }));
vi.mock('../src/lib/nav', () => ({ goBack: () => leave() }));
vi.mock('../src/lib/haptics', () => ({ hapticSuccess: () => {} }));
vi.mock('../src/ui/theme', () => ({ space: { sm: 8, lg: 16 }, font: {} }));
vi.mock('../src/ui/confirm', () => ({
  confirmAction: (title: string, _m: string, _l: string, yes: () => void) => {
    at.asked.push(title);
    if (at.answer) yes();
  },
}));
vi.mock('../src/ui/components', () => ({
  Screen: (p: Props) => createElement('div', null, p.children as ReactNode, p.footer as ReactNode),
  Button: (p: Props) => {
    at.buttons.set(p.title, p);
    return null;
  },
  T: (p: Props) => {
    at.text.push([p.children].flat().join(''));
    return null;
  },
  Empty: (p: Props) => {
    at.empty = p;
    return null;
  },
}));
vi.mock('../src/ui/DragList', () => ({
  DragList: (p: Props) => {
    at.list = p;
    return createElement('div', null, p.header as ReactNode, p.footer as ReactNode);
  },
}));

const { default: OrderExpenses } = await import('../src/app/group/order');

let groupId: string;
function bill(description: string, spentOn: string, amountMinor = 10_000) {
  const members = listGroupMembers(at.db, groupId).map((m) => ({ personId: m.id }));
  const r = saveExpense(at.db, { groupId, description, categoryId: 'cat_food', currency: 'INR', amountMinor, spentOn, payers: [{ personId: at.me, amountMinor }], splitType: 'equal', splitInputs: members });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value.id;
}
let root: { render(e: unknown): void; unmount(): void } | null = null;
const close = () => act(() => root?.unmount());
const open = () => {
  close();
  root = createRoot(installMiniDom());
  act(() => root!.render(createElement(OrderExpenses)));
};
const titles = () => at.list!.items.map((x: Props) => x.title);
const ids = () => at.list!.items.map((x: Props) => x.id) as string[];
const reverse = () => act(() => at.list!.onReorder(ids().reverse()));
const press = (title: string) => act(() => at.buttons.get(title)!.onPress());

afterEach(close);
beforeEach(() => {
  const { db, me } = makeDb();
  groupId = createGroup(db, { name: 'Goa', type: 'trip', newMembers: [{ displayName: 'Asha' }] });
  Object.assign(at, { db, me, params: { id: groupId }, list: null, buttons: new Map(), text: [], empty: null, prevent: false, left: 0, asked: [], answer: true });
});

describe('drag into order', () => {
  it('starts from the sort that was on screen, and says date, payer and amount on every line', () => {
    bill('Cab', '2025-12-20', 150_050);
    bill('Dinner', `${new Date().getFullYear()}-01-02`);
    recordSettlement(at.db, { groupId, fromPersonId: listGroupMembers(at.db, groupId).find((m) => m.id !== at.me)!.id, toPersonId: at.me, amountMinor: 5000, currency: 'INR', method: 'upi', settledOn: '2025-12-21' });
    open();
    expect(titles()).toEqual(['Dinner', 'Asha paid You', 'Cab']);
    expect(at.list!.items.map((x: Props) => x.below)).toEqual(['2 Jan · You paid ₹100', '21 Dec 2025 · UPI payment ₹50', '20 Dec 2025 · You paid ₹1,500.50']);
    expect(at.list!.items[2].label).toBe('Cab, 20 December 2025, You paid ₹1,500.50');
    expect(at.text.join()).toMatch(/Everyone in the group sees/);
    at.params = { id: groupId, sort: 'amount' };
    open();
    expect(titles()).toEqual(['Cab', 'Dinner', 'Asha paid You']);
    at.params = { id: groupId, sort: 'nonsense' };
    open();
    expect(titles()).toEqual(['Dinner', 'Asha paid You', 'Cab']);
  });

  it('Save stores exactly what is shown, shows it on this phone, and leaves without a question', () => {
    bill('Cab', '2026-12-20');
    bill('Dinner', '2026-12-21');
    open();
    reverse();
    expect(titles()).toEqual(['Cab', 'Dinner']);
    expect(getExpenseOrder(at.db, groupId)).toBeNull(); // only Save writes
    const want = ids();
    press('Save');
    expect(getExpenseOrder(at.db, groupId)).toEqual(want);
    expect(getSortChoice(at.db, groupId)).toBe('custom');
    expect([at.left, at.asked]).toEqual([1, []]);
  });

  it('asks before throwing a new order away, but not when nothing changed', () => {
    bill('Cab', '2026-12-20');
    bill('Dinner', '2026-12-21');
    open();
    press('Cancel');
    expect([at.left, at.asked.length]).toEqual([1, 0]);
    reverse();
    at.answer = false;
    press('Cancel');
    expect([at.left, at.asked]).toEqual([1, ['Discard the new order?']]);
    expect(titles()).toEqual(['Cab', 'Dinner']); // still there
    reverse(); // dragged back to how it was
    press('Cancel');
    expect([at.left, at.asked.length]).toEqual([2, 1]);
    reverse();
    at.answer = true;
    press('Cancel');
    expect([at.left, at.asked.length]).toEqual([3, 2]);
    expect(getExpenseOrder(at.db, groupId)).toBeNull();
  });

  it('bills that come or go meanwhile: the new one takes its place by date, the deleted one is gone', () => {
    bill('Cab', '2026-12-20');
    bill('Lunch', '2026-12-21');
    const dinner = bill('Dinner', '2026-12-23');
    open();
    act(() => at.list!.onReorder([ids()[1], ids()[0], ids()[2]]));
    act(() => void bill('Tea', '2026-12-24'));
    expect(titles()).toEqual(['Tea', 'Lunch', 'Dinner', 'Cab']);
    act(() => deleteExpense(at.db, dinner));
    expect(titles()).toEqual(['Tea', 'Lunch', 'Cab']);
    press('Save');
    expect(getExpenseOrder(at.db, groupId)).toHaveLength(3);
  });

  it('a very long group: 500 rows to drag, the rest keep their order below them', () => {
    const all = Array.from({ length: 503 }, (_, i) => bill(`B${i}`, `2026-0${1 + Math.floor(i / 100)}-${String(10 + Math.floor((i % 100) / 10)).padStart(2, '0')}`));
    open();
    expect(ids()).toHaveLength(500);
    expect(at.text.join()).toMatch(/The other 3 stay below/);
    act(() => at.list!.onReorder([ids()[499], ...ids().slice(0, 499)]));
    press('Save');
    const saved = getExpenseOrder(at.db, groupId)!;
    expect([...saved].sort()).toEqual([...all].sort());
    expect(saved.slice(500)).toEqual([all[2], all[1], all[0]]);
  });

  it('nothing to order: one bill, or no such group', () => {
    bill('Cab', '2026-12-20');
    open();
    expect(at.empty!.title).toBe('Nothing to put in order yet');
    at.params = { id: 'gone' };
    open();
    expect(at.empty!.title).toBe('Group not found');
  });

  it('opens on the saved order, and on newest first once that was removed', () => {
    const a = bill('Cab', '2026-12-20');
    const b = bill('Dinner', '2026-12-21');
    saveExpenseOrder(at.db, groupId, [a, b]);
    open();
    expect(ids()).toEqual([a, b]);
    act(() => removeExpenseOrder(at.db, groupId));
    expect(ids()).toEqual([b, a]);
  });
});
