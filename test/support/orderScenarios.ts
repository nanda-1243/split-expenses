/**
 * The dragged order of a group's expenses, shared through sync. Runs against the FakeTransport server and
 * real Postgres, like syncScenarios.ts. What must hold: everyone ends with one whole order, saving an order
 * never costs anyone another change (or the other way round), and phones on builds up to 30, which know
 * nothing of orders, keep syncing without breaking or wiping one.
 */
import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { getSetting, setSetting } from '../../src/db/repo/common';
import { getExpenseOrder, removeExpenseOrder, saveExpenseOrder } from '../../src/db/repo/expenseOrder';
import { deleteExpense, getExpense, saveExpense } from '../../src/db/repo/expenses';
import { getGroup, updateGroup } from '../../src/db/repo/groups';
import { recordSettlement } from '../../src/db/repo/settlements';
import { expenseOrders, expensePayers, expenses, expenseSplits, settlements } from '../../src/db/schema';
import { pendingCount } from '../../src/sync/engine';
import { SYNC_KEYS, type PullChange, type SyncTransport } from '../../src/sync/protocol';
import { balances, device, equalExpense, sharedTrip, type Backend, type Device } from './syncScenarios';

export interface OrderBackend extends Backend {
  /** The same server, pulled the way builds up to 30 do. */
  oldTransport(uid: string): SyncTransport;
}

/** A shared trip with three bills and a payment, on both phones. */
async function billedTrip(backend: OrderBackend) {
  const trip = await sharedTrip(backend);
  const { a, b, groupId, bob, ravi } = trip;
  const everyone = [a.me(), bob, ravi];
  const bills = [equalExpense(a, groupId, a.me(), everyone, 90000, 'Villa'), equalExpense(a, groupId, bob, everyone, 30000, 'Fuel'), equalExpense(b, groupId, bob, everyone, 12000, 'Lunch')];
  const paid = recordSettlement(a.db, { groupId, fromPersonId: bob, toPersonId: a.me(), amountMinor: 5000, currency: 'INR', settledOn: '2026-12-11', method: 'cash' });
  await syncAll(a, b);
  return { ...trip, ids: [...bills, paid] };
}

async function syncAll(...devices: Device[]) {
  for (const d of [...devices, ...devices]) await d.sync();
}
const order = (d: Device, groupId: string) => getExpenseOrder(d.db, groupId);
/** Every row an order must not touch, revisions and timestamps included. */
const ledger = (d: Device) =>
  [expenses, expensePayers, expenseSplits, settlements].map((t) => d.db.select().from(t).all().sort((x, y) => (x.id < y.id ? -1 : 1)));

export function defineOrderScenarios(getBackend: () => OrderBackend) {
  it('a saved order reaches the friend; a new one replaces it, removing it goes back for both, and it can be saved again', async () => {
    const { a, b, groupId, ids } = await billedTrip(getBackend());
    const [villa, fuel, lunch, paid] = ids;
    const steps: [Device, string[] | null][] = [
      [a, [lunch, paid, villa, fuel]],
      [b, [fuel, villa, paid, lunch]],
      [a, null],
      [b, [villa, fuel, lunch, paid]],
    ];
    const before = [a, b].map((d) => ({ ledger: ledger(d), balances: balances(d, groupId) }));
    for (const [d, next] of steps) {
      if (next) saveExpenseOrder(d.db, groupId, next);
      else removeExpenseOrder(d.db, groupId);
      expect(pendingCount(d.db)).toBeGreaterThan(0);
      await syncAll(a, b);
      for (const x of [a, b]) {
        expect(order(x, groupId)).toEqual(next);
        expect(pendingCount(x.db)).toBe(0);
      }
    }
    // Amounts, shares, dates, revisions and balances are what they were, to the last field.
    expect([a, b].map((d) => ({ ledger: ledger(d), balances: balances(d, groupId) }))).toEqual(before);
  });

  it('two orders saved offline at the same time: both phones end with the later one, whole, whoever syncs first', async () => {
    const backend = getBackend();
    for (const laterSyncsFirst of [true, false]) {
      const { a, b, groupId, ids } = await billedTrip(backend);
      const mine = [...ids].reverse();
      const theirs = [ids[1], ids[0], ids[3], ids[2]];
      saveExpenseOrder(a.db, groupId, mine);
      saveExpenseOrder(b.db, groupId, theirs);
      a.db.update(expenseOrders).set({ updatedAt: '2026-12-30T10:00:00.000Z' }).run();
      b.db.update(expenseOrders).set({ updatedAt: '2026-12-30T10:00:05.000Z' }).run();
      await syncAll(...(laterSyncsFirst ? [b, a] : [a, b]));
      expect(order(a, groupId)).toEqual(theirs);
      expect(order(b, groupId)).toEqual(theirs);
      expect([pendingCount(a.db), pendingCount(b.db)]).toEqual([0, 0]);
    }
  });

  it('a rename, an edited bill and a deleted bill at the same moment as an order: nothing is lost', async () => {
    const { a, b, groupId, bob, ids } = await billedTrip(getBackend());
    const [villa, fuel, lunch, paid] = ids;
    saveExpenseOrder(a.db, groupId, [lunch, fuel, villa, paid]);
    updateGroup(b.db, groupId, { name: 'Goa 2026' });
    const r = saveExpense(b.db, {
      id: villa, groupId, description: 'Villa, 3 nights', categoryId: 'cat_food', currency: 'INR', amountMinor: 99000, spentOn: '2026-12-10',
      payers: [{ personId: a.me(), amountMinor: 99000 }], splitType: 'equal', splitInputs: [{ personId: a.me() }, { personId: bob }],
    });
    expect(r.ok).toBe(true);
    deleteExpense(b.db, lunch);
    await syncAll(a, b);
    for (const d of [a, b]) {
      expect(getGroup(d.db, groupId)!.name).toBe('Goa 2026');
      expect(getExpense(d.db, villa)).toMatchObject({ description: 'Villa, 3 nights', amountMinor: 99000 });
      expect(getExpense(d.db, lunch)!.deletedAt).not.toBeNull();
      expect(order(d, groupId)).toEqual([lunch, fuel, villa, paid]); // the list skips the deleted bill when it is drawn
    }
    expect(balances(b, groupId)).toEqual(balances(a, groupId));
  });

  it('a phone on build 30 or older never meets an order, can’t wipe one, and has it once it is updated', async () => {
    const backend = getBackend();
    const { a, b, groupId, ids } = await billedTrip(backend);
    const seen: PullChange[] = [];
    const wire = backend.oldTransport(b.uid);
    const old = device(backend, b.uid, {
      transport: { ...wire, pull: async (c, n) => {
        const page = await wire.pull(c, n);
        seen.push(...page.changes);
        return page;
      } },
    });
    await old.sync();
    const next = [ids[2], ids[0], ids[3], ids[1]];
    saveExpenseOrder(a.db, groupId, next);
    await syncAll(a, old);

    // It edits the group and a bill, and adds one, in its own way.
    updateGroup(old.db, groupId, { name: 'Goa again' });
    const cur = getExpense(old.db, ids[1])!;
    saveExpense(old.db, {
      id: cur.id, groupId, description: 'Fuel and toll', categoryId: cur.categoryId, currency: 'INR', amountMinor: 30000, spentOn: cur.spentOn,
      payers: [{ personId: cur.payers[0].personId, amountMinor: 30000 }], splitType: 'equal', splitInputs: cur.splits.map((s) => ({ personId: s.personId })),
    });
    const added = equalExpense(old, groupId, old.me(), [old.me()], 700, 'Tea');
    expect(await old.sync()).toMatchObject({ rejected: 0, stale: 0 });
    await syncAll(a, b, old);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.map((c) => c.table)).not.toContain('expense_orders');
    expect(old.db.select().from(expenseOrders).all()).toEqual([]);
    for (const d of [a, b]) {
      expect(order(d, groupId)).toEqual(next);
      expect(getGroup(d.db, groupId)!.name).toBe('Goa again');
      expect([getExpense(d.db, ids[1])!.description, getExpense(d.db, added)!.amountMinor]).toEqual(['Fuel and toll', 700]);
    }

    // The update keeps the phone's data; the local migration sets its cursor back, because the order lies behind it.
    const updated = device(backend, b.uid);
    await updated.sync();
    updated.db.delete(expenseOrders).run();
    setSetting(updated.db, SYNC_KEYS.cursor, getSetting(old.db, SYNC_KEYS.cursor)!);
    await updated.sync();
    expect(order(updated, groupId)).toBeNull();
    setSetting(updated.db, SYNC_KEYS.cursor, '0');
    await updated.sync();
    expect(order(updated, groupId)).toEqual(next);
  });

  it('a friend who joins later gets the order; someone outside the group can neither see nor change it', async () => {
    const backend = getBackend();
    const { a, b, groupId, ravi, ids } = await billedTrip(backend);
    saveExpenseOrder(a.db, groupId, [...ids].reverse());
    await syncAll(a, b);
    const late = device(backend, await backend.newUser());
    await late.sync();
    expect(late.db.select().from(expenseOrders).all()).toEqual([]);

    // A tampered phone pushes an order for a group it isn't in.
    late.db.insert(expenseOrders).values({ id: groupId, entryIds: '[]', rev: 99, updatedAt: '2027-01-01T00:00:00.000Z' }).run();
    const r = await late.sync();
    expect(r.rejected).toBe(1);
    expect(r.rejectedErrors[0]).toMatch(/^expense_orders:.*42501/);
    late.db.delete(expenseOrders).run();
    await syncAll(a, b);
    for (const d of [a, b]) expect(order(d, groupId)).toEqual([...ids].reverse());

    await late.transport.claimInvite((await a.transport.createInvite(groupId, ravi)).token);
    await late.sync();
    expect(late.me()).toBe(ravi);
    expect(order(late, groupId)).toEqual([...ids].reverse());
    saveExpenseOrder(late.db, groupId, ids);
    await syncAll(late, a, b);
    for (const d of [a, b, late]) expect(d.db.select().from(expenseOrders).where(eq(expenseOrders.id, groupId)).get()).toMatchObject({ dirty: 0, rev: 2, entryIds: JSON.stringify(ids) });
  });
}
