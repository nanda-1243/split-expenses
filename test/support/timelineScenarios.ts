/**
 * "Fix timeline" across phones: dates and times of expenses and payments, on builds that know a payment's
 * time and on those that don't (up to 31). Runs against the FakeTransport server and real Postgres, like
 * syncScenarios.ts. What must hold: everyone ends with the same dates, times and balances, and an older
 * phone never takes a time away.
 */
import { eq, sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { listExpenses } from '../../src/db/repo/expenses';
import { deleteSettlement, getSettlement, listSettlements, recordSettlement, updateSettlement } from '../../src/db/repo/settlements';
import { getSortChoice } from '../../src/db/repo/sortChoice';
import { saveTimeline } from '../../src/db/repo/timeline';
import { migrations } from '../../src/db/migrations';
import { activityLog, expenses, settlements } from '../../src/db/schema';
import { sortEntries } from '../../src/domain/expenseOrder';
import { groupEntries } from '../../src/features/group/entries';
import { pendingCount } from '../../src/sync/engine';
import type { Row, SyncTransport } from '../../src/sync/protocol';
import { saveOrder } from './savedOrder';
import { balances, device, editExpense, equalExpense, oldBuild, sharedTrip, type Backend, type Device } from './syncScenarios';

/** Build 31: knows an expense's time, but never sends a payment's, and drops the one it receives. */
function build31(t: SyncTransport): SyncTransport {
  const strip = (r: Row): Row => {
    const { settled_time: _t, ...rest } = r as Row & { settled_time?: unknown };
    return rest as Row;
  };
  return {
    ...t,
    push: (c) => t.push({ ...c, rows: { ...c.rows, ...(c.rows.settlements ? { settlements: c.rows.settlements.map(strip) } : {}) } }),
    pull: async (cursor, max) => {
      const page = await t.pull(cursor, max);
      return { ...page, changes: page.changes.map((c) => (c.table === 'settlements' ? { ...c, row: strip(c.row) } : c)) };
    },
  };
}

const syncAll = async (...devices: Device[]) => {
  for (const d of [...devices, ...devices]) await d.sync();
};
/** The group's list, oldest first: "10 08:00 Villa". */
const list = (d: Device, groupId: string) =>
  sortEntries(groupEntries(listExpenses(d.db, d.me(), { groupId }), listSettlements(d.db, groupId), () => 'x'), 'oldest').map((e) => `${e.date.slice(8)} ${e.time ?? '-'} ${e.kind === 'expense' ? e.title : 'payment'}`);

async function billedTrip(backend: Backend) {
  const trip = await sharedTrip(backend);
  const { a, b, groupId, bob } = trip;
  const all = [a.me(), bob];
  const [villa, fuel, lunch] = ['Villa', 'Fuel', 'Lunch'].map((x, i) => equalExpense(a, groupId, all[i % 2], all, 10000 * (i + 1), x));
  const paid = recordSettlement(a.db, { groupId, fromPersonId: bob, toPersonId: a.me(), amountMinor: 5000, currency: 'INR', settledOn: '2026-12-11', method: 'cash' });
  await syncAll(a, b);
  expect(list(b, groupId)).toEqual(['10 - Villa', '10 - Fuel', '10 - Lunch', '11 - payment']);
  return { ...trip, villa, fuel, lunch, paid };
}

export function defineTimelineScenarios(getBackend: () => Backend) {
  it('a fixed timeline reaches the friend: expenses and payments, and no balance moves', async () => {
    const { a, b, groupId, villa, fuel, lunch, paid } = await billedTrip(getBackend());
    const before = balances(a, groupId);
    expect(saveTimeline(a.db, groupId, [{ id: paid, date: '2026-12-10', time: '09:00' }, { id: villa, date: '2026-12-10', time: '15:00' }, { id: lunch, date: '2026-12-09', time: null }])).toBe(3);
    await syncAll(a, b);
    for (const d of [a, b]) {
      expect(list(d, groupId)).toEqual(['09 - Lunch', '10 - Fuel', '10 09:00 payment', '10 15:00 Villa']);
      expect(balances(d, groupId)).toEqual(before);
      expect(pendingCount(d.db)).toBe(0);
    }
    const news = b.db.select().from(activityLog).all().filter((x) => x.entityId === `${groupId}:timeline`);
    expect(news.map((x) => [x.entityType, x.summary])).toEqual([['group', 'Fixed the timeline: 3 entries have a new date or time']]);

    // The friend fixes it again, and takes the payment's time away in its editor.
    saveTimeline(b.db, groupId, [{ id: fuel, date: '2026-12-10', time: '20:00' }]);
    updateSettlement(b.db, paid, { amountMinor: 5000, settledOn: '2026-12-10', settledTime: null });
    await syncAll(b, a);
    for (const d of [a, b]) {
      expect(list(d, groupId)).toEqual(['09 - Lunch', '10 - payment', '10 15:00 Villa', '10 20:00 Fuel']);
      expect(d.db.select().from(settlements).where(eq(settlements.id, paid)).get()).toMatchObject({ settledTime: null, dirty: 0 });
    }
  });

  it('a fix and a friend’s edits at the same moment: what only one of them touched is never lost', async () => {
    const backend = getBackend();
    for (const friendFirst of [true, false]) {
      const { a, b, groupId, bob, villa, fuel, paid } = await billedTrip(backend);
      saveTimeline(a.db, groupId, [{ id: villa, date: '2026-12-10', time: '15:00' }, { id: paid, date: '2026-12-12', time: '09:00' }]);
      editExpense(b, fuel, { amountMinor: 21000, payers: [{ personId: bob, amountMinor: 21000 }], splitInputs: [{ personId: a.me(), value: 21000 }] });
      editExpense(b, villa, { description: 'Villa, 3 nights' });
      await syncAll(...(friendFirst ? [b, a] : [a, b]));
      expect(list(b, groupId)).toEqual(list(a, groupId));
      expect(list(a, groupId).join()).toMatch(/Fuel.*12 09:00 payment$/);
      expect(balances(b, groupId)).toEqual(balances(a, groupId));
      expect(balances(a, groupId)).toEqual([['INR', [[a.me(), -6000], [bob, 6000]].sort()]]);
      // The one both changed is one of the two versions on both phones, like after any two edits at once.
      expect(list(a, groupId).filter((x) => x.includes('Villa'))).toEqual([expect.stringMatching(/^10 (15:00 Villa(, 3 nights)?|- Villa, 3 nights)$/)]);
    }
  });

  it('a phone on build 31: gets the dates, saves a custom order nobody sees, and can’t take a payment’s time', async () => {
    const backend = getBackend();
    const { a, b: joined, groupId, villa, fuel, lunch, paid } = await billedTrip(backend);
    const old = device(backend, joined.uid, { transport: build31(backend.transport(joined.uid)) });
    saveTimeline(a.db, groupId, [{ id: paid, date: '2026-12-10', time: '09:00' }, { id: villa, date: '2026-12-10', time: '15:00' }]);
    await syncAll(a, old);
    expect(list(old, groupId)).toEqual(['10 - Fuel', '10 - Lunch', '10 - payment', '10 15:00 Villa']);

    saveOrder(old.db, groupId, [villa, paid, lunch, fuel]);
    updateSettlement(old.db, paid, { amountMinor: 6000, settledOn: '2026-12-10' });
    const r = await old.sync();
    expect(r.rejected + r.stale).toBe(0);
    await a.sync();
    expect(getSettlement(a.db, paid)).toMatchObject({ amountMinor: 6000, settledTime: '09:00' });
    expect(getSortChoice(a.db, groupId)).toBe('newest');
    expect(list(a, groupId)).toEqual(['10 - Fuel', '10 - Lunch', '10 09:00 payment', '10 15:00 Villa']);
    expect(balances(old, groupId)).toEqual(balances(a, groupId));
    deleteSettlement(old.db, paid);
    await syncAll(old, a);
    expect(getSettlement(a.db, paid)).toMatchObject({ settledTime: '09:00', deletedAt: expect.any(String) });
  });

  it('a phone on build 30 gets the dates, and keeps every time it doesn’t know', async () => {
    const backend = getBackend();
    const { a, b: joined, groupId, villa, paid } = await billedTrip(backend);
    const old = device(backend, joined.uid, { transport: oldBuild(build31(backend.transport(joined.uid))) });
    saveTimeline(a.db, groupId, [{ id: paid, date: '2026-12-09', time: '09:00' }, { id: villa, date: '2026-12-08', time: '15:00' }]);
    await syncAll(a, old);
    expect(list(old, groupId)).toEqual(['08 - Villa', '09 - payment', '10 - Fuel', '10 - Lunch']);
    editExpense(old, villa, { description: 'Villa, 3 nights' });
    await syncAll(old, a);
    expect(list(a, groupId).slice(0, 2)).toEqual(['08 15:00 Villa, 3 nights', '09 09:00 payment']);
  });

  it('after the update a phone learns the payment times it had ignored, and can’t erase one before it has', async () => {
    const backend = getBackend();
    const { a, b: joined, groupId, paid } = await billedTrip(backend);
    const real = backend.transport(joined.uid);
    let build = build31(real);
    const b = device(backend, joined.uid, { transport: { ...real, push: (c) => build.push(c), pull: (c, n) => build.pull(c, n) } });
    saveTimeline(a.db, groupId, [{ id: paid, date: '2026-12-10', time: '09:00' }]);
    await syncAll(a, b);
    expect(getSettlement(b.db, paid)!.settledTime).toBeNull();
    // The app updates: its migration runs, and Bob corrects the payment before the first sync.
    build = real;
    b.db.run(sql.raw(migrations.find((m) => m.name.includes('settlement_time'))!.statements[1]));
    updateSettlement(b.db, paid, { amountMinor: 7000, settledOn: '2026-12-10', settledTime: null });
    await syncAll(b, a);
    for (const d of [a, b]) expect(getSettlement(d.db, paid)).toMatchObject({ amountMinor: 7000, settledTime: '09:00', dirty: 0 });
    expect(b.db.select().from(expenses).all()).toHaveLength(3);
  });
}
