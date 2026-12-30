/** "Fix timeline": which dates and times a dragged order gives (pure), and what saving them writes. */
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { markExpenseAsDeposit } from '../src/db/repo/deposits';
import { deleteExpense, getExpense, listExpenses, saveExpense } from '../src/db/repo/expenses';
import { createGroup, getGroup, listGroupMembers } from '../src/db/repo/groups';
import { groupBalanceView } from '../src/db/repo/ledger';
import { getSettlement, listSettlements, recordSettlement } from '../src/db/repo/settlements';
import { saveTimeline } from '../src/db/repo/timeline';
import { activityLog, expensePayers, expenses, expenseSplits, settlements } from '../src/db/schema';
import type { AppDB } from '../src/db/types';
import { isClock } from '../src/domain/clock';
import { moveItem } from '../src/domain/dragList';
import { byTime, type Moment } from '../src/domain/expenseOrder';
import { fixTimeline, placeMoved, rowDay, timelineRows } from '../src/domain/fixTimeline';
import { CHANGES_MARK_KEY, collectChangeNotices } from '../src/features/notifications/changes';
import { DEFAULT_PREFS } from '../src/features/notifications/planner';
import { setSetting } from '../src/db/repo/common';
import { makeDb, mulberry32 } from './helpers';

/** "a 9:00" on December 26; entries were made in the order they are written, unless `made` says when. */
const D = '2026-12-26';
let made = 0;
const entry = (id: string, time: string | null = null, date = D, at = made++): Moment => ({ id, date, time, createdAt: `2026-12-27T10:${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}.000Z` });
beforeEach(() => {
  made = 0;
});

/** The list as it is dragged on screen: `moves` are [entry, the row it is dropped below]. */
function drag(list: Moment[], moves: [string, string][], { oldestFirst = true, now }: { oldestFirst?: boolean; now?: { date: string; time: string } } = {}) {
  let rows = timelineRows(list, oldestFirst);
  for (const [id, below] of moves) {
    rows = rows.filter((r) => r !== id);
    rows.splice(rows.indexOf(below) + 1, 0, id);
  }
  return outcome(list, rows, new Set(moves.map(([id]) => id)), oldestFirst, now);
}
function outcome(list: Moment[], rows: string[], moved: Set<string>, oldestFirst: boolean, now?: { date: string; time: string }) {
  const fixes = fixTimeline(rows, new Map(list.map((e) => [e.id, e])), moved, oldestFirst, now);
  const to = new Map(fixes.map((f) => [f.id, f]));
  const after = list.map((e) => ({ ...e, ...to.get(e.id) }));
  // Whatever was dragged where: the list sorted by time is the list on screen.
  const want = rows.filter((r) => !rowDay(r));
  const got = [...after].sort(byTime).map((e) => e.id);
  expect(oldestFirst ? got : got.reverse()).toEqual(want);
  return Object.fromEntries(fixes.map((f) => [f.id, `${f.date === D ? '' : `${f.date.slice(8)} `}${f.time ?? '-'}`]));
}

describe('the times a dragged order gives', () => {
  it('between two times: the middle; the others stay', () => {
    const list = [entry('a', '09:00'), entry('b', '11:00'), entry('c', '20:00'), entry('d')];
    expect(drag(list, [['d', 'a']])).toEqual({ d: '10:00' });
    expect(drag(list, [['c', 'a']])).toEqual({ c: '10:00' }); // it had a time, but it was the one that moved
    expect(drag(list, [['d', 'a'], ['c', 'd']])).toEqual({ d: '09:40', c: '10:20' });
  });

  it('at the top and at the bottom of a day: an hour away, and never past midnight', () => {
    const list = [entry('a', '09:00'), entry('b', '21:30'), entry('c', '12:00')];
    expect(drag(list, [['c', `day:${D}`]])).toEqual({ c: '08:00' });
    expect(drag(list, [['c', 'b']])).toEqual({ c: '22:30' });
    expect(drag([entry('a', '23:50'), entry('c', '12:00')], [['c', 'a']])).toEqual({ c: '23:55' });
    expect(drag([entry('a', '00:10'), entry('c', '12:00')], [['c', `day:${D}`]])).toEqual({ c: '00:04' });
  });

  it('nothing moved, or moved and put back, changes nothing', () => {
    const list = [entry('a'), entry('b'), entry('c', '09:00'), entry('d', '09:00')];
    expect(drag(list, [])).toEqual({});
    expect(drag(list, [['b', 'a'], ['c', 'b'], ['d', 'c']])).toEqual({});
  });

  it('under another day it takes that date, and keeps its time where that fits', () => {
    const next = '2026-12-27';
    const list = [entry('a', '09:00'), entry('b', '21:00'), entry('c', '08:00', next), entry('d', '10:00', next), entry('e', null, next)];
    expect(drag(list, [['b', 'd']])).toEqual({ b: '27 21:00' });
    expect(drag(list, [['b', 'c']])).toEqual({ b: '27 09:00' });
    expect(drag(list, [['e', `day:${D}`]])).toEqual({ e: '-' }); // no time is needed at the start of a day
    expect(drag(list, [['e', 'a']])).toEqual({ e: '15:00' });
  });

  it('a day without times: only what has to come after a time gets one', () => {
    const list = [entry('a'), entry('b'), entry('c'), entry('d')];
    // d goes up to second place. Without times the order they were added in counts, so b and c need one now.
    expect(drag(list, [['d', 'a']])).toEqual({ d: '12:00', b: '15:00', c: '18:00' });
    expect(drag(list, [['a', 'd']])).toEqual({ a: '15:00' });
    expect(drag(list, [['b', 'c']])).toEqual({ b: '13:00', d: '17:00' });
  });

  it('an entry without a time above a timed one stays as it is', () => {
    const list = [entry('a'), entry('b'), entry('c', '10:00'), entry('d', '12:00')];
    expect(drag(list, [['d', 'a']])).toEqual({ d: '08:00', b: '09:00' });
    expect(drag(list, [['d', 'b']])).toEqual({ d: '09:00' });
  });

  it('two entries one minute apart: the third shares a minute if it can, and moves a neighbour only if it must', () => {
    expect(drag([entry('a', '09:00'), entry('b', '09:01'), entry('c')], [['c', 'a']])).toEqual({ c: '09:00' });
    expect(drag([entry('c'), entry('a', '09:00'), entry('b', '09:01')], [['c', 'a']])).toEqual({ c: '09:01' });
    // Entered after b and before a: no minute is left for it, so one of them goes a minute further.
    expect(drag([entry('b', '09:01'), entry('c'), entry('a', '09:00')], [['c', 'a']])).toEqual({ a: '08:59', c: '09:00' });
    expect(drag([entry('b', '00:01'), entry('c'), entry('a', '00:00')], [['c', 'a']])).toEqual({ c: '00:01', b: '00:02' });
    expect(drag([entry('b', '23:59'), entry('c'), entry('a', '23:58')], [['c', 'a']])).toEqual({ a: '23:57', c: '23:58' });
  });

  it('nothing of today gets a time that is still to come', () => {
    const now = { date: D, time: '14:00' };
    expect(drag([entry('a', '13:00'), entry('b', '08:00')], [['b', 'a']], { now })).toEqual({ b: '13:30' });
    expect(drag([entry('a'), entry('b')], [['a', 'b']], { now })).toEqual({ a: '11:30' });
    expect(drag([entry('a', '13:00'), entry('b', '08:00')], [['b', 'a']], { now: { ...now, date: '2026-12-27' } })).toEqual({ b: '14:00' });
    expect(drag([entry('a', '13:59'), entry('b', '08:00')], [['b', 'a']], { now })).toEqual({ b: '15:00' }); // no room before now
    expect(drag([entry('a'), entry('b')], [['a', 'b']], { now: { ...now, time: '00:05' } })).toEqual({ a: '00:02' });
  });

  it('newest first is the same list upside down', () => {
    const list = [entry('a', '09:00'), entry('b', '11:00'), entry('c', '20:00')];
    expect(drag(list, [['c', 'b']], { oldestFirst: false })).toEqual({ c: '10:00' });
    expect(drag(list, [['a', `day:${D}`]], { oldestFirst: false })).toEqual({ a: '21:00' });
  });

  it('thousands of random drags: always the order on screen, times in the day, and as few changes as possible', () => {
    const rnd = mulberry32(31);
    const some = (n: number) => Math.floor(rnd() * n);
    for (let run = 0; run < 3000; run++) {
      made = 0;
      const tight = run % 3 === 0; // times so close that they collide
      const list = Array.from({ length: 2 + some(6) }, (_, i) => {
        const minute = tight ? 1435 + some(5) : some(1440);
        return entry(`e${i}`, rnd() < 0.4 ? null : `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`, `2026-12-2${some(2)}`, some(8));
      });
      const oldestFirst = rnd() < 0.5;
      let rows = timelineRows(list, oldestFirst);
      const moved = new Set<string>();
      for (let m = 1 + some(3); m > 0; m--) {
        const from = 1 + some(rows.length - 1);
        if (rowDay(rows[from])) continue;
        moved.add(rows[from]);
        rows = moveItem(rows, from, 1 + some(rows.length - 1));
      }
      outcome(list, rows, moved, oldestFirst);
      const byId = new Map(list.map((e) => [e.id, e]));
      const fixes = fixTimeline(rows, byId, moved, oldestFirst);
      for (const f of fixes) {
        expect(f.time === null || isClock(f.time)).toBe(true);
        expect(!!byId.get(f.id)!.time && !f.time).toBe(false); // a time never goes away
        if (!moved.has(f.id)) expect(f.date).toBe(byId.get(f.id)!.date);
      }
      const stayed = fixes.filter((f) => !moved.has(f.id));
      const timed = stayed.filter((f) => byId.get(f.id)!.time).length;
      expect([timed, stayed.length - timed], JSON.stringify({ list, rows, moved: [...moved], oldestFirst })).toEqual(fewest(rows, byId, moved, oldestFirst));
    }
  });
});

/** The fewest entries that weren't moved but need another time, tried out: [with a time, without one]. */
function fewest(rows: string[], byId: Map<string, Moment>, moved: Set<string>, oldestFirst: boolean): [number, number] {
  const days: Moment[][] = [];
  for (const r of rows) {
    if (rowDay(r)) days.push([]);
    else days[days.length - 1].push(byId.get(r)!);
  }
  const total: [number, number] = [0, 0];
  for (const day of days) {
    const list = oldestFirst ? day : [...day].reverse();
    const own = list.map((e) => (e.time ? Number(e.time.slice(0, 2)) * 60 + Number(e.time.slice(3)) : -1));
    let best: [number, number] = [99, 99];
    for (let keep = 0; keep < 1 << list.length; keep++) {
      const cost: [number, number] = [0, 0];
      let at = -2; // the earliest minute this entry can have, taking the others that keep theirs as they are
      const ok = list.every((e, i) => {
        const kept = !!(keep & (1 << i));
        if (!kept && !moved.has(e.id)) cost[own[i] < 0 ? 1 : 0]++;
        const p = list[i - 1];
        const share = !!p && (p.createdAt < e.createdAt || (p.createdAt === e.createdAt && p.id < e.id));
        const least = share ? at : at + 1;
        if (kept && own[i] < least) return false;
        at = kept ? own[i] : Math.max(0, least);
        return at < 1440;
      });
      if (ok && (cost[0] < best[0] || (cost[0] === best[0] && cost[1] < best[1]))) best = cost;
    }
    total[0] += best[0];
    total[1] += best[1];
  }
  return total;
}

describe('the rows on screen', () => {
  const list = () => [entry('a', '09:00'), entry('b', '10:00'), entry('c', null, '2026-12-24')];

  it('entries under their days, newest or oldest first; the days asked for are there even when empty', () => {
    expect(timelineRows(list(), false)).toEqual(['day:2026-12-26', 'b', 'a', 'day:2026-12-24', 'c']);
    expect(timelineRows(list(), true)).toEqual(['day:2026-12-24', 'c', 'day:2026-12-26', 'a', 'b']);
    expect(timelineRows(list(), true, ['2026-12-25', '2026-12-26', '2026-12-27'])).toEqual(['day:2026-12-24', 'c', 'day:2026-12-25', 'day:2026-12-26', 'a', 'b', 'day:2026-12-27']);
  });

  it('what a friend adds, moves or deletes meanwhile stands at its own time; what I moved stays where I put it', () => {
    const before = list();
    const dragged = ['day:2026-12-26', 'b', 'c', 'a', 'day:2026-12-24'];
    const moved = new Set(['c']);
    expect(placeMoved(timelineRows(before, false), dragged, moved)).toEqual(dragged);
    const tea = entry('tea', '09:30');
    expect(placeMoved(timelineRows([...before, tea], false), dragged, moved)).toEqual(['day:2026-12-26', 'b', 'c', 'tea', 'a', 'day:2026-12-24']);
    expect(placeMoved(timelineRows(before.filter((e) => e.id !== 'b'), false), dragged, moved)).toEqual(['day:2026-12-26', 'c', 'a', 'day:2026-12-24']);
    expect(placeMoved(timelineRows(before.filter((e) => e.id !== 'c'), false), dragged, moved)).toEqual(['day:2026-12-26', 'b', 'a']);
  });
});

describe('saving it', () => {
  let db: AppDB;
  let me: string;
  let asha: string;
  let g: string;
  beforeEach(() => {
    ({ db, me } = makeDb());
    g = createGroup(db, { name: 'Trek', type: 'trip', newMembers: [{ displayName: 'Asha' }] });
    asha = listGroupMembers(db, g).find((m) => m.id !== me)!.id;
  });
  const bill = (description: string, more: object = {}) => {
    const r = saveExpense(db, { groupId: g, description, categoryId: 'cat_food', currency: 'INR', amountMinor: 1000, spentOn: D, payers: [{ personId: me, amountMinor: 1000 }], splitType: 'equal', splitInputs: [{ personId: me }, { personId: asha }], ...more });
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    return r.value.id;
  };
  const pay = (more: object = {}) => recordSettlement(db, { groupId: g, fromPersonId: asha, toPersonId: me, amountMinor: 300, currency: 'INR', method: 'cash', settledOn: D, ...more });
  const log = () => db.select().from(activityLog).all().filter((a) => a.entityId === `${g}:timeline`);

  it('writes the date and time and nothing else: rate, amounts, shares and balances stay', () => {
    const dollars = bill('Permit', { currency: 'USD', fxRateToBase: 83.25, spentTime: '09:00' });
    const paid = pay({ currency: 'USD', fxRateToBase: 84.5, note: 'half' });
    const other = bill('Tea');
    const rows = () => ({ e: db.select().from(expenses).where(eq(expenses.id, dollars)).get()!, s: getSettlement(db, paid)!, o: db.select().from(expenses).where(eq(expenses.id, other)).get()! });
    const parts = () => [db.select().from(expensePayers).all(), db.select().from(expenseSplits).all(), groupBalanceView(db, getGroup(db, g)!)];
    db.update(expenses).set({ dirty: 0 }).run();
    db.update(settlements).set({ dirty: 0 }).run();
    const [before, partsBefore] = [rows(), parts()];
    expect(saveTimeline(db, g, [{ id: dollars, date: '2026-12-24', time: '21:30' }, { id: paid, date: '2026-12-25', time: '10:00' }])).toBe(2);
    const changed = { updatedAt: expect.any(String), dirty: 1, rev: 2 };
    expect(rows()).toEqual({ e: { ...before.e, ...changed, spentOn: '2026-12-24', spentTime: '21:30' }, s: { ...before.s, ...changed, settledOn: '2026-12-25', settledTime: '10:00' }, o: before.o });
    expect(parts()).toEqual(partsBefore);
    // Opening and saving the expense later keeps the rate it was entered with.
    bill('Permit, 2 people', { id: dollars, currency: 'USD', spentOn: '2026-12-24' });
    expect(getExpense(db, dollars)).toMatchObject({ fxRateToBase: 83.25, spentTime: '21:30' });
  });

  it('is one entry in the activity log and one line for the friends, however many entries it changes', () => {
    const ids = Array.from({ length: 12 }, (_, i) => bill(`B${i}`));
    saveTimeline(db, g, ids.map((id, i) => ({ id, date: D, time: `${String(20 - i).padStart(2, '0')}:00` })));
    expect(log().map((a) => a.summary)).toEqual(['Fixed the timeline: 12 entries have a new date or time']);
    expect(JSON.parse(log()[0].beforeJson!)[3]).toEqual({ id: ids[3], date: D, time: null });
    expect(JSON.parse(log()[0].afterJson!)[3]).toEqual({ id: ids[3], date: D, time: '17:00' });

    // The same rows as they arrive on Asha's phone.
    db.update(activityLog).set({ actorPersonId: asha, serverSeq: 5 }).where(eq(activityLog.entityId, `${g}:timeline`)).run();
    setSetting(db, CHANGES_MARK_KEY, JSON.stringify({ me, seq: 1 }));
    const notices = collectChangeNotices(db, { ...DEFAULT_PREFS, changes: true, quiet: { ...DEFAULT_PREFS.quiet, enabled: false } }, new Date(), null);
    expect(notices.map((n) => [n.title, n.body])).toEqual([['Trek', 'Asha fixed the timeline: 12 entries have a new date or time']]);
  });

  it('skips what was deleted meanwhile or belongs to another group, and is silent when nothing is left', () => {
    const tea = bill('Tea');
    deleteExpense(db, tea);
    const elsewhere = createGroup(db, { name: 'Home', type: 'other', newMembers: [] });
    expect(saveTimeline(db, g, [{ id: tea, date: '2026-12-01', time: '09:00' }, { id: 'gone', date: D, time: null }])).toBe(0);
    expect(saveTimeline(db, elsewhere, [{ id: pay(), date: '2026-12-01', time: '09:00' }])).toBe(0);
    expect(log()).toEqual([]);
    expect(getExpense(db, tea)!.spentOn).toBe(D);
  });

  it('lists read it: expenses and payments by the new times, and no time stays no time', () => {
    const [a, b] = [bill('A'), bill('B')];
    const [x, y] = [pay(), pay()];
    saveTimeline(db, g, [{ id: a, date: D, time: '12:00' }, { id: x, date: D, time: '11:00' }]);
    expect(listExpenses(db, me, { groupId: g }).map((e) => e.id)).toEqual([a, b]);
    expect(listSettlements(db, g).map((s) => s.id)).toEqual([x, y]);
    saveTimeline(db, g, [{ id: b, date: '2026-12-25', time: null }]);
    expect(db.select().from(expenses).where(eq(expenses.id, b)).get()).toMatchObject({ spentOn: '2026-12-25', spentTime: null });
  });

  it('an expense marked as a deposit takes its time along', () => {
    const id = bill('Advance', { spentTime: '18:00', splitInputs: [{ personId: asha }] });
    const [deposit] = markExpenseAsDeposit(db, id);
    expect(getSettlement(db, deposit)).toMatchObject({ settledOn: D, settledTime: '18:00' });
  });
});
