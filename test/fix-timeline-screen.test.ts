/** The "Fix timeline" screen over a real database: what it lists, what Fix saves, when it asks before leaving. */
import { act, createElement, type ReactNode } from 'react';
// @ts-expect-error react-dom is here for react-native-web; its types aren't installed
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteExpense, getExpense, listExpenses, saveExpense } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers } from '../src/db/repo/groups';
import { getSettlement, recordSettlement } from '../src/db/repo/settlements';
import { getSortChoice, setSortChoice } from '../src/db/repo/sortChoice';
import { groups } from '../src/db/schema';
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
const { THEME } = vi.hoisted(() => ({ THEME: { rule: 1 } }));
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
vi.mock('../src/ui/theme', () => ({ space: { sm: 8, lg: 16 }, font: {}, useTheme: () => THEME }));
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

const { default: FixTimeline } = await import('../src/app/group/fix-timeline');

let groupId: string;
function bill(description: string, spentOn: string, spentTime: string | null = null, amountMinor = 10_000) {
  const members = listGroupMembers(at.db, groupId).map((m) => ({ personId: m.id }));
  const r = saveExpense(at.db, { groupId, description, categoryId: 'cat_food', currency: 'INR', amountMinor, spentOn, spentTime, payers: [{ personId: at.me, amountMinor }], splitType: 'equal', splitInputs: members });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value.id;
}
let root: { render(e: unknown): void; unmount(): void } | null = null;
const close = () => act(() => root?.unmount());
const open = () => {
  close();
  root = createRoot(installMiniDom());
  act(() => root!.render(createElement(FixTimeline)));
};
/** What the list says: "# Sat 26 Dec" for a day, "Dinner" for an entry. */
const titles = () => at.list!.items.map((x: Props) => (x.fixed ? `# ${x.title}` : x.title));
const line = (title: string) => at.list!.items.find((x: Props) => x.title === title) as Props;
/** Drag the entry `title` right below the row `below` ("# …" for a day). */
const drag = (title: string, below: string) =>
  act(() => {
    const ids = at.list!.items.map((x: Props) => x.id) as string[];
    const { id } = line(title);
    const target = at.list!.items[titles().indexOf(below)].id as string;
    const next = ids.filter((x) => x !== id);
    next.splice(next.indexOf(target) + 1, 0, id);
    at.list!.onReorder(next, id);
  });
const press = (title: string) => act(() => at.buttons.get(title)!.onPress());
const said = () => at.text[at.text.length - 1];

afterEach(() => {
  close();
  vi.useRealTimers();
});
beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-30T18:00:00'), toFake: ['Date'] });
  const { db, me } = makeDb();
  groupId = createGroup(db, { name: 'Goa', type: 'trip', newMembers: [{ displayName: 'Asha' }] });
  Object.assign(at, { db, me, params: { id: groupId }, list: null, buttons: new Map(), text: [], empty: null, prevent: false, left: 0, asked: [], answer: true });
});

describe('fix timeline', () => {
  it('lists the days with what happened on them, newest first or as the list is sorted', () => {
    bill('Cab', '2025-12-20', '09:05', 150_050);
    bill('Dinner', '2026-01-02');
    recordSettlement(at.db, { groupId, fromPersonId: listGroupMembers(at.db, groupId).find((m) => m.id !== at.me)!.id, toPersonId: at.me, amountMinor: 5000, currency: 'INR', method: 'upi', settledOn: '2025-12-21' });
    open();
    expect(titles()).toEqual(['# Fri 2 Jan', 'Dinner', '# Sun 21 Dec 2025', 'Asha paid You', '# Sat 20 Dec 2025', 'Cab']);
    expect(line('Cab')).toMatchObject({ time: '9:05 am', below: 'You paid ₹1,500.50', change: undefined, label: 'Cab, 9:05 am, You paid ₹1,500.50' });
    expect(line('Sat 20 Dec 2025').label).toBe('Saturday 20 December 2025');
    expect(at.text.join()).toMatch(/Everyone in the group sees/);
    expect([said(), at.buttons.get('Fix')!.disabled]).toEqual(['Nothing to fix yet', true]);
    setSortChoice(at.db, groupId, 'amount');
    open();
    expect(titles()[1]).toBe('Dinner'); // by amount there is no timeline to fix
    setSortChoice(at.db, groupId, 'oldest');
    open();
    expect(titles()[1]).toBe('Cab');
  });

  it('shows what will change before anything is saved, Fix saves exactly that, and leaves without a question', () => {
    const cab = bill('Cab', '2026-12-26', '09:00');
    const lunch = bill('Lunch', '2026-12-26', '13:00');
    const dinner = bill('Dinner', '2026-12-27', '21:30');
    const paid = recordSettlement(at.db, { groupId, fromPersonId: listGroupMembers(at.db, groupId).find((m) => m.id !== at.me)!.id, toPersonId: at.me, amountMinor: 5000, currency: 'INR', method: 'cash', settledOn: '2026-12-27' });
    open();
    drag('Dinner', '# Sat 26 Dec');
    expect(line('Dinner')).toMatchObject({ time: '9:30 pm', change: 'New date, was 27 Dec, 9:30 pm' });
    drag('Asha paid You', 'Lunch');
    expect(line('Asha paid You')).toMatchObject({ time: '11:00 am', change: 'New date and time, was 27 Dec', label: 'Asha paid You, 11:00 am, Cash payment ₹50, New date and time, was 27 Dec' });
    expect(line('Sun 27 Dec').below).toBe('Nothing on this day');
    drag('Dinner', 'Lunch');
    expect(line('Dinner')).toMatchObject({ time: '11:40 am', change: 'New date and time, was 27 Dec, 9:30 pm' });
    expect(line('Lunch').change).toBeUndefined();
    expect(said()).toBe('2 entries get a new date or time');
    expect(getExpense(at.db, dinner)!.spentOn).toBe('2026-12-27'); // only Fix writes
    press('Fix');
    expect(getExpense(at.db, dinner)).toMatchObject({ spentOn: '2026-12-26', spentTime: '11:40' });
    expect(getSettlement(at.db, paid)).toMatchObject({ settledOn: '2026-12-26', settledTime: '10:20' });
    expect([cab, lunch].map((id) => getExpense(at.db, id)!.rev)).toEqual([1, 1]);
    expect(listExpenses(at.db, at.me, { groupId }).map((e) => e.description)).toEqual(['Lunch', 'Dinner', 'Cab']);
    expect([at.left, at.asked]).toEqual([1, []]);
  });

  it('a list sorted by amount goes to newest first after a fix, so that it shows', () => {
    bill('Cab', '2026-12-26');
    bill('Dinner', '2026-12-26');
    for (const [by, after] of [['amount', 'newest'], ['oldest', 'oldest']] as const) {
      setSortChoice(at.db, groupId, by);
      open();
      const [, first, second] = titles();
      drag(first, second);
      press('Fix');
      expect(getSortChoice(at.db, groupId)).toBe(after);
    }
  });

  it('asks before leaving with something moved, but not when nothing would change', () => {
    const cab = bill('Cab', '2026-12-26');
    bill('Dinner', '2026-12-27');
    open();
    press('Cancel');
    expect([at.left, at.asked.length]).toEqual([1, 0]);
    drag('Dinner', '# Sat 26 Dec');
    at.answer = false;
    press('Cancel');
    expect([at.left, at.asked]).toEqual([1, ['Leave without fixing?']]);
    expect(titles()).toEqual(['# Sun 27 Dec', '# Sat 26 Dec', 'Dinner', 'Cab']); // still there
    drag('Dinner', '# Sun 27 Dec');
    expect(said()).toBe('Nothing to fix yet');
    press('Cancel');
    expect([at.left, at.asked.length]).toEqual([2, 1]);
    drag('Dinner', '# Sat 26 Dec');
    at.answer = true;
    press('Cancel');
    expect([at.left, at.asked.length]).toEqual([3, 2]);
    expect(getExpense(at.db, cab)!.rev).toBe(1);
  });

  it('what friends do meanwhile is there at its own time, and never undone by Fix', () => {
    bill('Cab', '2026-12-26', '09:00');
    bill('Lunch', '2026-12-26', '13:00');
    const dinner = bill('Dinner', '2026-12-27', '21:30');
    open();
    drag('Cab', '# Sun 27 Dec');
    act(() => void bill('Tea', '2026-12-26', '16:00'));
    expect(titles()).toEqual(['# Sun 27 Dec', 'Cab', 'Dinner', '# Sat 26 Dec', 'Tea', 'Lunch']);
    act(() => deleteExpense(at.db, dinner));
    expect(titles()).toEqual(['# Sun 27 Dec', 'Cab', '# Sat 26 Dec', 'Tea', 'Lunch']);
    press('Fix');
    expect(listExpenses(at.db, at.me, { groupId }).map((e) => `${e.description} ${e.spentOn.slice(8)} ${e.spentTime}`)).toEqual(['Cab 27 09:00', 'Tea 26 16:00', 'Lunch 26 13:00']);
  });

  it('a trip’s empty days are there to drag to', () => {
    at.db.update(groups).set({ startOn: '2026-12-25', endOn: '2026-12-27' }).run();
    bill('Cab', '2026-12-26');
    const dinner = bill('Dinner', '2026-12-26');
    open();
    expect(titles()).toEqual(['# Sun 27 Dec', '# Sat 26 Dec', 'Dinner', 'Cab', '# Fri 25 Dec']);
    drag('Dinner', '# Fri 25 Dec');
    press('Fix');
    expect(getExpense(at.db, dinner)).toMatchObject({ spentOn: '2026-12-25', spentTime: null });
    at.db.update(groups).set({ startOn: '2026-01-01' }).run();
    open();
    expect(titles()).toEqual(['# Sat 26 Dec', 'Cab', '# Fri 25 Dec', 'Dinner']); // a year of empty days helps nobody
  });

  it('a very long group: 500 lines to drag, the rest stay as they are', () => {
    const all = Array.from({ length: 503 }, (_, i) => bill(`B${i}`, `2026-0${1 + Math.floor(i / 100)}-${String(10 + Math.floor((i % 100) / 10)).padStart(2, '0')}`));
    open();
    expect(at.list!.items).toHaveLength(500);
    const shown = titles().filter((x: string) => !x.startsWith('#')).length;
    expect(at.text.join()).toContain(`The other ${503 - shown} entries stay below`);
    const last = titles().filter((x: string) => !x.startsWith('#')).pop()!;
    drag(last, titles()[0]);
    expect(said()).toMatch(/^\d+ entr/);
    press('Fix');
    const list = listExpenses(at.db, at.me, { groupId, limit: 5000 });
    expect(list[0].description).toBe(last);
    expect(list.map((e) => e.id).sort()).toEqual([...all].sort());
    expect(list.filter((e) => e.spentOn < '2026-02-01').every((e) => e.spentTime === null)).toBe(true);
  });

  it('nothing to order: one bill, or no such group', () => {
    bill('Cab', '2026-12-20');
    open();
    expect(at.empty!.title).toBe('Nothing to put in order yet');
    at.params = { id: 'gone' };
    open();
    expect(at.empty!.title).toBe('Group not found');
  });
});
