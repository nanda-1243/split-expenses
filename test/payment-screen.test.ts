/** A recorded payment: how it reads in the group's list, and the screen a tap on it opens. */
import { act, createElement, Fragment, type ReactNode } from 'react';
// @ts-expect-error react-dom is here for react-native-web; its types aren't installed
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markExpenseAsDeposit } from '../src/db/repo/deposits';
import { getExpense, listExpenses, saveExpense } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers , getGroup } from '../src/db/repo/groups';
import { deleteSettlement, getSettlement, listSettlements, recordSettlement, updateSettlement } from '../src/db/repo/settlements';
import { activityLog } from '../src/db/schema';
import type { AppDB } from '../src/db/types';
import { groupEntries } from '../src/features/group/entries';
import { netBalances } from '../src/domain/balances';
import { groupBalanceView, loadLedger } from '../src/db/repo/ledger';
import { makeDb } from './helpers';
import { installMiniDom } from './support/miniDom';

type Props = Record<string, any>;
const at = { db: null as unknown as AppDB, me: '', id: '', look: 'station', by: new Map<string, Props>(), text: [] as string[], title: '', left: 0, asked: [] as string[], answer: true };
const words = (c: ReactNode): string => (Array.isArray(c) ? c.map(words).join('') : typeof c === 'string' || typeof c === 'number' ? String(c) : '');
const box = (p: Props) => createElement(Fragment, null, p.children as ReactNode);

vi.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: at.id }),
  Stack: { Screen: (p: Props) => ((at.title = p.options.title), null) },
}));
vi.mock('react-native', () => ({
  View: box,
  Pressable: (p: Props) => (at.by.set(p.accessibilityLabel, p), box(p)),
  TextInput: (p: Props) => (at.by.set(p.accessibilityLabel, p), null),
}));
vi.mock('../src/db/client', () => ({ getDb: () => ({ db: at.db, me: at.me }) }));
vi.mock('../src/lib/nav', () => ({ goBack: () => at.left++ }));
vi.mock('../src/lib/haptics', () => ({ hapticSuccess: () => {} }));
vi.mock('../src/ui/peopleColors', () => ({ usePeopleColors: () => () => '#000000' }));
vi.mock('../src/ui/theme', () => ({ space: {}, font: {}, useTheme: () => ({ look: at.look, radius: {} }) }));
vi.mock('../src/ui/Icon', () => ({ Icon: () => null }));
vi.mock('../src/ui/Rules', () => ({ Leader: () => null }));
vi.mock('../src/features/expense/WhenPicker', () => ({ WhenPicker: (p: Props) => (at.by.set('date', p), null) }));
vi.mock('../src/ui/confirm', () => ({
  confirmAction: (title: string, message: string, _l: string, yes: () => void) => {
    at.asked.push(`${title} ${message}`);
    if (at.answer) yes();
  },
}));
vi.mock('../src/ui/components', () => ({
  Screen: box,
  Card: box,
  Avatar: () => null,
  Labelled: () => null,
  SectionHeader: () => null,
  Button: (p: Props) => (at.by.set(p.title, p), null),
  Empty: (p: Props) => (at.text.push(p.title), null),
  T: (p: Props) => (at.text.push(words(p.children)), null),
}));

const { default: Payment } = await import('../src/app/payment');
const { Timeline } = await import('../src/features/group/Timeline');

let root: { render(e: unknown): void; unmount(): void } | null = null;
const show = (el: unknown) => {
  act(() => root?.unmount());
  Object.assign(at, { by: new Map(), text: [] });
  root = createRoot(installMiniDom());
  act(() => root!.render(el));
};
const open = (id: string) => {
  at.id = id;
  show(createElement(Payment));
};
const press = (label: string) => act(() => at.by.get(label)!.onPress());

let g: string;
let asha: string;
let ravi: string;
const pay = (o: Partial<Parameters<typeof recordSettlement>[1]> = {}) =>
  recordSettlement(at.db, { groupId: g, fromPersonId: asha, toPersonId: ravi, amountMinor: 31790, currency: 'INR', method: 'cash', settledOn: '2026-12-31', ...o });
const bill = (payer: string, who: string[], amountMinor: number, description = 'Dinner') => {
  const r = saveExpense(at.db, { groupId: g, description, categoryId: 'cat_food', currency: 'INR', amountMinor, spentOn: '2026-12-30', payers: [{ personId: payer, amountMinor }], splitType: 'equal', splitInputs: who.map((personId) => ({ personId })) });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value.id;
};
beforeEach(() => {
  const { db, me } = makeDb();
  g = createGroup(db, { name: 'Trek', type: 'trip', newMembers: [{ displayName: 'Asha' }, { displayName: 'Ravi' }] });
  const id = (n: string) => listGroupMembers(db, g).find((m) => m.displayName === n)!.id;
  Object.assign(at, { db, me, look: 'station', left: 0, asked: [], answer: true });
  asha = id('Asha');
  ravi = id('Ravi');
});
afterEach(() => act(() => root?.unmount()));

describe('updateSettlement', () => {
  it('changes the amount and the day; balances follow, and the rest of the payment stays', () => {
    const id = pay({ method: 'upi', externalRef: 'ref1' });
    const before = getSettlement(at.db, id)!;
    updateSettlement(at.db, id, { amountMinor: 30000, settledOn: '2026-12-29' });
    expect(getSettlement(at.db, id)).toEqual({ ...before, amountMinor: 30000, settledOn: '2026-12-29', rev: before.rev + 1, updatedAt: expect.any(String), dirty: 1 });
    const { expenses, settlements } = loadLedger(at.db, g);
    expect([...netBalances(expenses, settlements).get('INR')!].filter(([, v]) => v).sort()).toEqual([[asha, 30000], [ravi, -30000]].sort());
    // The running totals the screens read agree with the ledger.
    expect([...groupBalanceView(at.db, getGroup(at.db, g)!).net.get('INR')!].filter(([, v]) => v).sort()).toEqual([[asha, 30000], [ravi, -30000]].sort());
  });

  it('says in the activity log what changed, and nothing when nothing did', () => {
    const id = pay();
    const log = () => at.db.select().from(activityLog).all().filter((a) => a.entityId === id && a.action === 'update').map((a) => a.summary);
    updateSettlement(at.db, id, { amountMinor: 31790, settledOn: '2026-12-31' });
    expect(log()).toEqual([]);
    updateSettlement(at.db, id, { amountMinor: 30000, settledOn: '2026-12-31' });
    updateSettlement(at.db, id, { amountMinor: 30000, settledOn: '2026-12-29' });
    updateSettlement(at.db, id, { amountMinor: 100, settledOn: '2027-01-02' });
    expect(log().sort()).toEqual(['Changed “Asha paid Ravi” from ₹300.00 to ₹1.00, on 2 Jan 2027', 'Changed “Asha paid Ravi” from ₹317.90 to ₹300.00', 'Moved “Asha paid Ravi” · ₹300.00 to 29 Dec 2026']);
  });

  it('refuses what isn’t a payment', () => {
    const id = pay();
    for (const amountMinor of [0, -5, 1.5, NaN]) expect(() => updateSettlement(at.db, id, { amountMinor, settledOn: '2026-12-31' })).toThrow('Invalid amount');
    expect(() => updateSettlement(at.db, id, { amountMinor: 1, settledOn: '2026-02-30' })).toThrow('Invalid date');
    deleteSettlement(at.db, id);
    expect(() => updateSettlement(at.db, id, { amountMinor: 1, settledOn: '2026-12-31' })).toThrow('not found');
  });
});

describe('in the list', () => {
  const rows = (look: string) => {
    at.look = look;
    const name = (p: string) => (p === at.me ? 'You' : listGroupMembers(at.db, g).find((m) => m.id === p)!.displayName);
    show(createElement(Timeline, { entries: groupEntries(listExpenses(at.db, at.me, { groupId: g, limit: 50 }), listSettlements(at.db, g), name).map((e) => ({ ...e, onPress: () => {} })) }));
    return at.text;
  };

  it.each(['station', 'faces', 'silent', 'minimal', 'classic'])('%s: a payment has its amount on the right, once, like an expense', (look) => {
    bill(at.me, [at.me, asha], 200000);
    pay();
    const text = rows(look);
    expect(text).toEqual(expect.arrayContaining(['Dinner', 'You paid ₹2,000', '+₹1,000', 'Asha paid Ravi', 'Cash payment', '₹317.90']));
    expect(text.join('|')).not.toMatch(/delete/);
    expect([...at.by.keys()]).toEqual(['Dinner, 30 December, You paid ₹2,000.00, you lent ₹1,000.00', 'Asha paid Ravi, 31 December, Cash payment ₹317.90']);
  });

  it.each(['bahi', 'office'])('%s: the Bill column has it, and it isn’t repeated under You', (look) => {
    pay();
    expect(rows(look).filter((x) => x === '₹317.90')).toHaveLength(1);
  });
});

describe('the payment screen', () => {
  it('opens on what was recorded; Save stores the new amount and day', () => {
    const id = pay();
    open(id);
    expect(at.title).toBe('Payment');
    expect(at.text).toEqual(expect.arrayContaining(['Asha paid Ravi', 'Cash payment']));
    expect([at.by.get('Amount')!.value, at.by.get('date')!.date]).toEqual(['317.90', '2026-12-31']);
    act(() => at.by.get('Amount')!.onChangeText('300'));
    act(() => at.by.get('date')!.onDate('2026-12-29'));
    expect(getSettlement(at.db, id)!.amountMinor).toBe(31790); // only Save writes
    press('Save');
    expect(getSettlement(at.db, id)).toMatchObject({ amountMinor: 30000, settledOn: '2026-12-29' });
    expect([at.left, at.asked]).toEqual([1, []]);
  });

  it('gives it a time, changes it and takes it away again', () => {
    const id = pay();
    const summaries = () => at.db.select().from(activityLog).all().filter((a) => a.entityId === id && a.action === 'update').map((a) => a.summary).sort();
    for (const [time, stored] of [['21:30', '21:30'], ['08:05', '08:05'], [null, '']] as const) {
      open(id);
      act(() => at.by.get('date')!.onTime(time));
      press('Save');
      expect(getSettlement(at.db, id)).toMatchObject({ settledTime: stored, settledOn: '2026-12-31', amountMinor: 31790 });
    }
    expect(summaries()).toEqual(['', ', 8:05 am', ', 9:30 pm'].map((x) => `Moved “Asha paid Ravi” · ₹317.90 to 31 Dec 2026${x}`));
    open(id);
    expect(at.by.get('date')!.time).toBeNull();
    press('Save'); // nothing changed: nothing to tell
    expect(summaries()).toHaveLength(3);
    expect(() => updateSettlement(at.db, id, { amountMinor: 1, settledOn: '2026-12-31', settledTime: '25:00' })).toThrow('Invalid time');
  });

  it('a payment recorded now has the time it is; one for a given day has none unless it is given', () => {
    expect(getSettlement(at.db, pay({ settledOn: undefined }))!.settledTime).toMatch(/^\d\d:\d\d$/);
    expect(getSettlement(at.db, pay())!.settledTime).toBeNull();
    expect(getSettlement(at.db, pay({ settledTime: '07:45' }))!.settledTime).toBe('07:45');
  });

  it('can’t save an empty or zero amount', () => {
    open(pay());
    for (const v of ['', '0', 'abc', '1.234']) {
      act(() => at.by.get('Amount')!.onChangeText(v));
      expect(at.by.get('Save')!.disabled, v).toBe(true);
    }
  });

  it('Delete asks first, and only a yes deletes', () => {
    const id = pay({ toPersonId: at.me });
    open(id);
    expect(at.text).toContain('Asha paid you');
    at.answer = false;
    press('Delete payment');
    expect([getSettlement(at.db, id)!.deletedAt, at.left]).toEqual([null, 0]);
    at.answer = true;
    press('Delete payment');
    expect(at.asked).toEqual(Array(2).fill('Delete this payment? Balances will be recalculated.'));
    expect(getSettlement(at.db, id)!.deletedAt).not.toBeNull();
    expect(at.left).toBe(1);
  });

  it('a deposit that was an expense can go back to being one', () => {
    const e = bill(asha, [ravi], 500000, 'Asha travel money');
    const [id] = markExpenseAsDeposit(at.db, e);
    open(id);
    expect(at.title).toBe('Deposit');
    expect(at.text).toEqual(expect.arrayContaining(['Asha gave Ravi a deposit', 'Deposit · Asha travel money']));
    expect(at.by.has('Delete deposit')).toBe(false);
    press('Change back to an expense');
    expect(at.asked[0]).toMatch(/with the ₹5,000\.00 it was entered with/);
    expect(getExpense(at.db, e)!.deletedAt).toBeNull();
    expect(listSettlements(at.db, g)).toEqual([]);
  });

  it('a deposit recorded as one can be deleted; a payment deleted meanwhile says so', () => {
    const id = pay({ kind: 'deposit', method: 'other' });
    open(id);
    expect(at.by.has('Change back to an expense')).toBe(false);
    expect(at.by.has('Delete deposit')).toBe(true);
    act(() => deleteSettlement(at.db, id));
    expect(at.text).toContain('This payment is gone');
  });
});
