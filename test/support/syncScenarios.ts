/**
 * Sync scenarios shared by the FakeTransport suite (test/sync-engine.test.ts) and the real-Postgres
 * suite (test/sync-pg.test.ts): the same expectations must hold against both servers.
 */
import { and, eq, isNull, sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { listCategories, createCategory } from '../../src/db/repo/categories';
import { getSelfPersonId } from '../../src/db/repo/common';
import { changeDepositBackToExpense, markExpenseAsDeposit } from '../../src/db/repo/deposits';
import { deleteSettlement, listSettlements, recordSettlement, updateSettlement } from '../../src/db/repo/settlements';
import { groupSummary } from '../../src/db/queries/groupReports';
import { deleteExpense, getExpense, restoreExpense, saveExpense, type ExpenseDraft } from '../../src/db/repo/expenses';
import { createGroup, getGroup, listGroupMembers, listGroups } from '../../src/db/repo/groups';
import { groupBalanceView } from '../../src/db/repo/ledger';
import { updatePerson } from '../../src/db/repo/people';
import { migrations } from '../../src/db/migrations';
import { expenses, groups, people } from '../../src/db/schema';
import type { AppDB } from '../../src/db/types';
import { createSyncEngine, pendingCount, type SyncEngineOptions } from '../../src/sync/engine';
import { deleteBudget, listBudgets, saveBudget } from '../../src/db/repo/budgets';
import { deleteMessage, editMessage, listExpenseComments, listGroupMessages, markRead, sendMessage, unreadCount } from '../../src/db/repo/messages';
import { messages } from '../../src/db/schema';
import type { SyncTransport } from '../../src/sync/protocol';
import { makeDb } from '../helpers';

export interface Backend {
  newUser(): Promise<string>;
  transport(uid: string): SyncTransport;
}

export interface Device {
  db: AppDB;
  uid: string;
  transport: SyncTransport;
  me(): string;
  sync(): ReturnType<ReturnType<typeof createSyncEngine>['syncOnce']>;
}

export function device(backend: Backend, uid: string, opts: Partial<SyncEngineOptions> = {}): Device {
  const { db } = makeDb();
  const transport = opts.transport ?? backend.transport(uid);
  const engine = createSyncEngine({ db, transport, userId: uid, emit: () => undefined, ...opts });
  return { db, uid, transport, me: () => getSelfPersonId(db), sync: () => engine.syncOnce() };
}

/** Net balances as plain sorted data, for cross-device equality. */
export function balances(d: Device, groupId: string) {
  const g = getGroup(d.db, groupId);
  if (!g) return null;
  const v = groupBalanceView(d.db, g);
  return [...v.net.entries()].map(([cur, m]) => [cur, [...m.entries()].filter(([, n]) => n !== 0).sort()]).sort();
}

export function liveExpenseIds(d: Device, groupId: string) {
  return d.db
    .select({ id: expenses.id })
    .from(expenses)
    .where(and(eq(expenses.groupId, groupId), isNull(expenses.deletedAt)))
    .all()
    .map((r) => r.id)
    .sort();
}

/** Everything that matters about an expense, for equality across devices. */
export function expenseShape(d: Device, id: string) {
  const e = getExpense(d.db, id);
  if (!e) return null;
  return {
    description: e.description,
    amountMinor: e.amountMinor,
    rev: e.rev,
    deleted: !!e.deletedAt,
    categoryId: e.categoryId,
    payers: [...e.payers].sort((a, b) => a.personId.localeCompare(b.personId)),
    splits: [...e.splits].map((s) => ({ personId: s.personId, amountMinor: s.amountMinor })).sort((a, b) => a.personId.localeCompare(b.personId)),
  };
}

/** A shared trip: Nanda (device A) creates it with placeholder Bob; Bob claims on device B. */
export async function sharedTrip(backend: Backend) {
  const a = device(backend, await backend.newUser());
  const b = device(backend, await backend.newUser());
  const groupId = createGroup(a.db, { name: 'Goa', type: 'trip', newMembers: [{ displayName: 'Bob' }, { displayName: 'Ravi' }] });
  const members = listGroupMembers(a.db, groupId);
  const bob = members.find((m) => m.displayName === 'Bob')!.id;
  const ravi = members.find((m) => m.displayName === 'Ravi')!.id;
  await a.sync();
  await b.sync(); // registers B's own person first: the claim below must merge it
  const { token } = await a.transport.createInvite(groupId, bob);
  const claim = await b.transport.claimInvite(token);
  await b.sync();
  return { a, b, groupId, bob, ravi, claim };
}

export function equalExpense(d: Device, groupId: string, payer: string, people3: string[], amount: number, description: string) {
  const r = saveExpense(d.db, {
    groupId,
    description,
    categoryId: 'cat_food',
    currency: 'INR',
    amountMinor: amount,
    spentOn: '2026-12-10',
    payers: [{ personId: payer, amountMinor: amount }],
    splitType: 'equal',
    splitInputs: people3.map((personId) => ({ personId })),
  });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value.id;
}

/** Build 30 and older: never sends an expense's time, and drops the one it receives. */
export function oldBuild(t: SyncTransport): SyncTransport {
  const strip = <X extends { expense: object }>(doc: X): X => {
    const { spent_time: _t, ...expense } = doc.expense as Record<string, unknown>;
    return { ...doc, expense };
  };
  return {
    ...t,
    push: (c) => t.push({ ...c, expenses: c.expenses.map(strip) }),
    pull: async (cursor, max) => {
      const page = await t.pull(cursor, max);
      return { ...page, changes: page.changes.map((c) => (c.table === 'expenses' ? { ...c, doc: strip(c.doc) } : c)) };
    },
  };
}

/** Save an expense again as the editor does, changing only `patch`. */
export function editExpense(d: Device, id: string, patch: Partial<ExpenseDraft>) {
  const e = getExpense(d.db, id)!;
  const r = saveExpense(d.db, {
    id, groupId: e.groupId, description: e.description, categoryId: e.categoryId, currency: e.currency, amountMinor: e.amountMinor, spentOn: e.spentOn,
    payers: e.payers, splitType: 'exact', splitInputs: e.splits.map((s) => ({ personId: s.personId, value: s.amountMinor })), ...patch,
  });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
}

export function defineSyncScenarios(getBackend: () => Backend) {
  const when = (d: Device, id: string) => {
    const e = getExpense(d.db, id)!;
    return `${e.spentOn} ${e.spentTime ?? '-'}`;
  };

  it('date and time: set, moved to another day, and removed, on either phone', async () => {
    const { a, b, groupId, bob } = await sharedTrip(getBackend());
    const id = equalExpense(a, groupId, a.me(), [a.me(), bob], 90000, 'Dinner');
    await a.sync();
    await b.sync();
    expect(when(b, id)).toBe('2026-12-10 -'); // saved without a time: nothing invented
    editExpense(b, id, { spentOn: '2026-11-28', spentTime: '21:30' });
    await b.sync();
    await a.sync();
    expect(when(a, id)).toBe('2026-11-28 21:30');
    editExpense(a, id, { spentTime: null });
    expect(when(a, id)).toBe('2026-11-28 -');
    await a.sync();
    await b.sync();
    for (const d of [a, b]) {
      expect(when(d, id)).toBe('2026-11-28 -');
      expect(d.db.select().from(expenses).where(eq(expenses.id, id)).get()).toMatchObject({ spentTime: null, dirty: 0 });
    }
    expect(balances(b, groupId)).toEqual(balances(a, groupId));
  });

  it('a phone on build 30 edits, moves, deletes and restores an expense that has a time: the time stays', async () => {
    const backend = getBackend();
    const { a, b: joined, groupId, bob } = await sharedTrip(backend);
    const old = device(backend, joined.uid, { transport: oldBuild(backend.transport(joined.uid)) });
    const id = equalExpense(a, groupId, a.me(), [a.me(), bob], 90000, 'Dinner');
    editExpense(a, id, { spentTime: '21:30' });
    await a.sync();
    await old.sync();
    expect(when(old, id)).toBe('2026-12-10 -');
    const change = async (f: () => void, expected: object) => {
      f();
      const r = await old.sync();
      expect(r.rejected + r.stale).toBe(0);
      await a.sync();
      expect(getExpense(a.db, id)).toMatchObject({ spentTime: '21:30', ...expected });
    };
    await change(() => editExpense(old, id, { description: 'Dinner at the shack' }), { description: 'Dinner at the shack', spentOn: '2026-12-10' });
    await change(() => editExpense(old, id, { spentOn: '2026-12-09' }), { spentOn: '2026-12-09' });
    await change(() => deleteExpense(old.db, id), {});
    expect(getExpense(a.db, id)!.deletedAt).not.toBeNull();
    await change(() => restoreExpense(old.db, id), { deletedAt: null });
    // An expense added on the old phone simply has none.
    const lunch = equalExpense(old, groupId, bob, [a.me(), bob], 20000, 'Lunch');
    await old.sync();
    await a.sync();
    expect(when(a, lunch)).toBe('2026-12-10 -');
  });

  it('after the update a phone learns the times it had ignored, and can’t erase one before it has', async () => {
    const backend = getBackend();
    const { a, b: joined, groupId, bob } = await sharedTrip(backend);
    const real = backend.transport(joined.uid);
    let build: SyncTransport = oldBuild(real);
    const b = device(backend, joined.uid, { transport: { ...real, push: (c) => build.push(c), pull: (c, n) => build.pull(c, n) } });
    const dinner = equalExpense(a, groupId, a.me(), [a.me(), bob], 90000, 'Dinner');
    const taxi = equalExpense(a, groupId, a.me(), [a.me(), bob], 30000, 'Taxi');
    editExpense(a, dinner, { spentTime: '21:30' });
    editExpense(a, taxi, { spentTime: '08:05' });
    await a.sync();
    await b.sync();
    expect([when(b, dinner), when(b, taxi)]).toEqual(['2026-12-10 -', '2026-12-10 -']);
    // The app updates: its migration runs, and Bob edits before the first sync.
    build = real;
    b.db.run(sql.raw(migrations.find((m) => m.name.includes('expense_time'))!.statements[1]));
    editExpense(b, taxi, { description: 'Taxi to the airport' });
    await b.sync();
    await a.sync();
    for (const d of [a, b]) {
      expect([when(d, dinner), when(d, taxi)]).toEqual(['2026-12-10 21:30', '2026-12-10 08:05']);
      expect(getExpense(d.db, taxi)!.description).toBe('Taxi to the airport');
    }
  });

  it('invite + claim: the placeholder becomes B, both phones see one Bob and identical balances', async () => {
    const { a, b, groupId, bob, claim } = await sharedTrip(getBackend());
    expect(claim.person_id).toBe(bob);
    expect(claim.merged_from).not.toBeNull();
    expect(b.me()).toBe(bob); // B's self was remapped onto the placeholder
    expect(listGroups(b.db).map((g) => g.id)).toContain(groupId);
    const names = (d: Device) => listGroupMembers(d.db, groupId).map((m) => m.displayName).sort();
    expect(names(b)).toEqual(names(a));
    expect(names(b).filter((n) => n === 'Bob')).toHaveLength(1);
    // B's own old person is gone (soft-deleted) and nothing references it.
    const old = b.db.select().from(people).where(eq(people.id, claim.merged_from!)).get();
    expect(old?.deletedAt ?? 'missing').not.toBeNull();
  });

  it('payment: a corrected amount and day reach everyone, older builds too; two corrections at once leave one', async () => {
    const backend = getBackend();
    const { a, b, groupId, bob } = await sharedTrip(backend);
    const old = device(backend, b.uid, { transport: oldBuild(backend.transport(b.uid)) });
    const id = recordSettlement(a.db, { groupId, fromPersonId: bob, toPersonId: a.me(), amountMinor: 31790, currency: 'INR', method: 'cash', settledOn: '2026-12-31' });
    const all = async () => {
      for (const d of [a, b, a, b, old]) expect((await d.sync()).rejected).toBe(0);
      const seen = [a, b, old].map((d) => listSettlements(d.db, groupId).map((s) => [s.id, s.amountMinor, s.settledOn, s.method, s.fromPersonId]));
      expect(seen[1]).toEqual(seen[0]);
      expect(seen[2]).toEqual(seen[0]);
      expect(balances(b, groupId)).toEqual(balances(a, groupId));
      expect(balances(old, groupId)).toEqual(balances(a, groupId));
      return seen[0];
    };
    expect(await all()).toEqual([[id, 31790, '2026-12-31', 'cash', bob]]);
    // Whoever didn't record it can correct it as well.
    updateSettlement(b.db, id, { amountMinor: 30000, settledOn: '2026-12-29' });
    expect(await all()).toEqual([[id, 30000, '2026-12-29', 'cash', bob]]);
    updateSettlement(a.db, id, { amountMinor: 10000, settledOn: '2026-12-29' });
    updateSettlement(b.db, id, { amountMinor: 20000, settledOn: '2026-12-28' });
    const [row] = await all();
    expect([[10000, '2026-12-29'], [20000, '2026-12-28']]).toContainEqual([row[1], row[2]]);
    deleteSettlement(b.db, id);
    expect(await all()).toEqual([]);
  });

  it('deposit: both phones mark the same expense offline and end up with one deposit; undo syncs too', async () => {
    const { a, b, groupId, bob } = await sharedTrip(getBackend());
    const e = equalExpense(a, groupId, bob, [a.me()], 500000, 'Bob travel money');
    await a.sync();
    await b.sync();
    const before = balances(a, groupId);
    markExpenseAsDeposit(a.db, e);
    markExpenseAsDeposit(b.db, e);
    const settle = async () => {
      for (const d of [a, b, a, b]) await d.sync();
    };
    await settle();
    for (const d of [a, b]) {
      expect(listSettlements(d.db, groupId)).toMatchObject([{ kind: 'deposit', sourceExpenseId: e, amountMinor: 500000, fromPersonId: bob }]);
      expect(liveExpenseIds(d, groupId)).toEqual([]);
      expect(balances(d, groupId)).toEqual(before);
      expect(groupSummary(d.db, groupId)!.totalSpendMinor).toBe(0);
      expect(pendingCount(d.db)).toBe(0);
    }
    changeDepositBackToExpense(b.db, e);
    await settle();
    for (const d of [a, b]) {
      expect(listSettlements(d.db, groupId)).toEqual([]);
      expect(liveExpenseIds(d, groupId)).toEqual([e]);
      expect(balances(d, groupId)).toEqual(before);
    }
  });

  it('discount: a negative expense syncs, edits and balances the same on both phones', async () => {
    const { a, b, groupId, bob } = await sharedTrip(getBackend());
    equalExpense(a, groupId, a.me(), [a.me(), bob], 380000, 'Rentals');
    const save = (d: Device, amount: number, id?: string) => {
      const r = saveExpense(d.db, {
        id, groupId, description: 'Rental discount', categoryId: 'cat_shopping', currency: 'INR', amountMinor: amount, discount: true, spentOn: '2026-12-25',
        payers: [{ personId: a.me(), amountMinor: amount }], splitType: 'equal', splitInputs: [{ personId: a.me() }, { personId: bob }],
      });
      if (!r.ok) throw new Error(JSON.stringify(r.error));
      return r.value.id;
    };
    const e = save(a, 60000);
    await a.sync();
    await b.sync();
    expect(expenseShape(b, e)).toEqual(expenseShape(a, e));
    save(b, 70000, e);
    await b.sync();
    await a.sync();
    expect(pendingCount(b.db)).toBe(0);
    for (const d of [a, b]) {
      expect(getExpense(d.db, e)).toMatchObject({ amountMinor: -70000 });
      expect(groupSummary(d.db, groupId)!.totalSpendMinor).toBe(310000);
      expect(balances(d, groupId)).toEqual([['INR', [[a.me(), 155000], [bob, -155000]].sort()]]);
    }
  });

  it('offline creates on both phones converge, with identical balances', async () => {
    const { a, b, groupId, bob, ravi } = await sharedTrip(getBackend());
    const e1 = equalExpense(a, groupId, a.me(), [a.me(), bob, ravi], 90000, 'Villa');
    const e2 = equalExpense(b, groupId, bob, [a.me(), bob], 30000, 'Scooter');
    await a.sync();
    await b.sync();
    await a.sync();
    expect(liveExpenseIds(a, groupId)).toEqual([e1, e2].sort());
    expect(liveExpenseIds(b, groupId)).toEqual(liveExpenseIds(a, groupId));
    expect(balances(b, groupId)).toEqual(balances(a, groupId));
    expect(expenseShape(b, e1)).toEqual(expenseShape(a, e1));
    // idempotent: another round moves nothing
    const again = await a.sync();
    expect(again.pushed).toBe(0);
    expect(again.pulled).toBe(0);
    expect(pendingCount(a.db)).toBe(0);
  });

  it('concurrent edits of one expense end identical on both phones (LWW)', async () => {
    const { a, b, groupId, bob, ravi } = await sharedTrip(getBackend());
    const e1 = equalExpense(a, groupId, a.me(), [a.me(), bob, ravi], 90000, 'Villa');
    await a.sync();
    await b.sync();
    const base = getExpense(a.db, e1)!;
    const edit = (d: Device, patch: { amountMinor?: number; description?: string }) => {
      const cur = getExpense(d.db, e1)!;
      const amount = patch.amountMinor ?? cur.amountMinor;
      const r = saveExpense(d.db, {
        id: e1,
        groupId,
        description: patch.description ?? cur.description,
        categoryId: cur.categoryId,
        currency: 'INR',
        amountMinor: amount,
        spentOn: cur.spentOn,
        payers: [{ personId: cur.payers[0].personId, amountMinor: amount }],
        splitType: 'equal',
        splitInputs: cur.splits.map((s) => ({ personId: s.personId })),
      });
      expect(r.ok).toBe(true);
    };
    edit(a, { amountMinor: 93000 });
    edit(b, { description: 'Villa (2 nights)' });
    await a.sync();
    const rb = await b.sync();
    await a.sync();
    expect(expenseShape(b, e1)).toEqual(expenseShape(a, e1));
    expect(expenseShape(a, e1)!.rev).toBe(base.rev + 1);
    // Exactly one of the two edits survived, whole (no field-level mixing).
    const s = expenseShape(a, e1)!;
    expect([s.amountMinor === 93000 && s.description === 'Villa', s.amountMinor === 90000 && s.description === 'Villa (2 nights)']).toContain(true);
    expect(rb.pushed + rb.stale).toBeGreaterThan(0);
    expect(balances(b, groupId)).toEqual(balances(a, groupId));
  });

  it('a delete propagates and balances follow', async () => {
    const { a, b, groupId, bob, ravi } = await sharedTrip(getBackend());
    const e1 = equalExpense(a, groupId, a.me(), [a.me(), bob, ravi], 90000, 'Villa');
    const e2 = equalExpense(a, groupId, bob, [a.me(), bob], 20000, 'Fuel');
    await a.sync();
    await b.sync();
    deleteExpense(b.db, e2);
    await b.sync();
    await a.sync();
    expect(getExpense(a.db, e2)!.deletedAt).not.toBeNull();
    expect(liveExpenseIds(a, groupId)).toEqual([e1]);
    expect(balances(a, groupId)).toEqual(balances(b, groupId));
  });

  it('a third user sees nothing of the group', async () => {
    const backend = getBackend();
    const { a, groupId, bob, ravi } = await sharedTrip(backend);
    equalExpense(a, groupId, a.me(), [a.me(), bob, ravi], 90000, 'Villa');
    await a.sync();
    const c = device(backend, await backend.newUser());
    await c.sync();
    expect(getGroup(c.db, groupId)).toBeUndefined();
    expect(c.db.select().from(expenses).all()).toHaveLength(0);
    expect(c.db.select().from(groups).all()).toHaveLength(0);
    const names = c.db.select().from(people).all().map((p) => p.displayName);
    expect(names).not.toContain('Bob');
    expect(names).not.toContain('Ravi');
  });

  it('second device of the same account adopts the canonical person and the same ledger', async () => {
    const backend = getBackend();
    const { a, groupId, bob, ravi } = await sharedTrip(backend);
    equalExpense(a, groupId, a.me(), [a.me(), bob, ravi], 60000, 'Dinner');
    await a.sync();
    const a2 = device(backend, a.uid);
    const firstSelf = a2.me();
    const r = await a2.sync();
    expect(r.remappedSelf).toBe(true);
    expect(a2.me()).toBe(a.me());
    expect(a2.db.select().from(people).where(eq(people.id, firstSelf)).get()?.deletedAt).not.toBeNull();
    expect(balances(a2, groupId)).toEqual(balances(a, groupId));
    expect(listGroupMembers(a2.db, groupId).map((m) => m.displayName).sort()).toEqual(listGroupMembers(a.db, groupId).map((m) => m.displayName).sort());
  });

  it("another user's custom category arrives as external: shown on the expense, not offered in pickers", async () => {
    const { a, b, groupId, bob } = await sharedTrip(getBackend());
    const cat = createCategory(a.db, { name: 'Beach shacks', icon: '🏖️', color: '#0EA5E9' });
    const r = saveExpense(a.db, {
      groupId,
      description: 'Shack lunch',
      categoryId: cat,
      currency: 'INR',
      amountMinor: 1000,
      spentOn: '2026-12-11',
      payers: [{ personId: a.me(), amountMinor: 1000 }],
      splitType: 'equal',
      splitInputs: [{ personId: a.me() }, { personId: bob }],
    });
    expect(r.ok).toBe(true);
    await a.sync();
    await b.sync();
    expect(getExpense(b.db, r.ok ? r.value.id : '')!.categoryId).toBe(cat);
    expect(listCategories(b.db).map((c) => c.id)).not.toContain(cat);
    expect(listCategories(a.db).map((c) => c.id)).toContain(cat);
    expect(pendingCount(b.db)).toBe(0);
  });

  it('a refused edit (renaming a co-member who has an account) reverts to the server copy and stops retrying', async () => {
    const { a, b, groupId, bob } = await sharedTrip(getBackend());
    await a.sync(); // A learns that Bob is now B's claimed account
    updatePerson(a.db, bob, { displayName: 'Bobby' });
    const r1 = await a.sync();
    expect(r1.rejected).toBe(1);
    const row = a.db.select().from(people).where(eq(people.id, bob)).get()!;
    expect(row.displayName).toBe('Bob');
    expect(row.dirty).toBe(0);
    const r2 = await a.sync();
    expect(r2.rejected).toBe(0);
    expect(pendingCount(a.db)).toBe(0);
    // B can rename themself; A gets it.
    updatePerson(b.db, bob, { displayName: 'Bob B' });
    await b.sync();
    await a.sync();
    expect(listGroupMembers(a.db, groupId).map((m) => m.displayName)).toContain('Bob B');
  });

  it('small pages deliver the same state as one big page', async () => {
    const backend = getBackend();
    const { a, groupId, bob, ravi } = await sharedTrip(backend);
    for (let i = 0; i < 12; i++) equalExpense(a, groupId, i % 2 ? bob : a.me(), [a.me(), bob, ravi], 3000 + i * 100, `Item ${i}`);
    await a.sync();
    const a2 = device(backend, a.uid, { pageSize: 3 });
    await a2.sync();
    expect(liveExpenseIds(a2, groupId)).toEqual(liveExpenseIds(a, groupId));
    expect(balances(a2, groupId)).toEqual(balances(a, groupId));
  });

  it('budgets follow the account to a second phone (never to co-members); fx snapshots travel with expenses', async () => {
    const backend = getBackend();
    const { a, b, groupId, bob } = await sharedTrip(backend);
    const saved = saveBudget(a.db, { categoryId: 'cat_food', amountMinor: 500000 });
    expect(saved.ok).toBe(true);
    const budgetId = saved.ok ? saved.value.id : '';
    const usd = saveExpense(a.db, {
      groupId,
      description: 'Airport taxi',
      categoryId: 'cat_transport',
      currency: 'USD',
      amountMinor: 4000,
      spentOn: '2026-12-12',
      payers: [{ personId: a.me(), amountMinor: 4000 }],
      splitType: 'equal',
      splitInputs: [{ personId: a.me() }, { personId: bob }],
      fxRateToBase: 83.21, // 1 USD = ₹83.21 (both exponent 2)
    });
    expect(usd.ok).toBe(true);
    await a.sync();
    const a2 = device(backend, a.uid);
    await a2.sync();
    await b.sync();
    expect(listBudgets(a2.db).map((x) => [x.id, x.categoryId, x.amountMinor])).toEqual([[budgetId, 'cat_food', 500000]]);
    expect(listBudgets(b.db)).toEqual([]);
    const id = usd.ok ? usd.value.id : '';
    expect(getExpense(b.db, id)!.fxRateToBase).toBeCloseTo(83.21, 8);
    expect(getExpense(a2.db, id)!.currency).toBe('USD');

    // edits and deletes propagate between the owner's phones
    expect(saveBudget(a2.db, { id: budgetId, categoryId: 'cat_food', amountMinor: 600000 }).ok).toBe(true);
    await a2.sync();
    await a.sync();
    expect(listBudgets(a.db)[0].amountMinor).toBe(600000);
    deleteBudget(a.db, budgetId);
    await a.sync();
    await a2.sync();
    expect(listBudgets(a2.db)).toEqual([]);
    expect(pendingCount(a2.db)).toBe(0);
  });

  it('chat: messages and expense comments reach every member, only the author edits, outsiders see nothing', async () => {
    const backend = getBackend();
    const { a, b, groupId, bob, ravi } = await sharedTrip(backend);
    const villa = equalExpense(a, groupId, a.me(), [a.me(), bob, ravi], 90000, 'Villa');
    // both phones write offline first
    const m1 = sendMessage(a.db, { groupId, body: 'Landed in Goa' });
    const c1 = sendMessage(a.db, { groupId, expenseId: villa, body: 'Includes the deposit' });
    await a.sync();
    await b.sync();
    expect(unreadCount(b.db, groupId)).toBe(2);
    const m2 = sendMessage(b.db, { groupId, body: 'On my way' });
    expect(unreadCount(b.db, groupId)).toBe(0); // posting marks the chat read
    await b.sync();
    await a.sync();
    const timeline = (d: Device) => listGroupMessages(d.db, groupId).map((m) => [m.id, m.authorPersonId, m.body, m.expenseId]);
    expect(timeline(a).map((t) => t[0])).toEqual([m1, c1, m2]);
    expect(timeline(b)).toEqual(timeline(a));
    expect(listExpenseComments(b.db, villa).map((m) => [m.body, m.expenseDescription, m.mine])).toEqual([['Includes the deposit', 'Villa', false]]);
    expect(unreadCount(a.db, groupId)).toBe(1);
    markRead(a.db, groupId);
    expect(unreadCount(a.db, groupId)).toBe(0);

    // a tampered client edits someone else's message: the server refuses and the phone reverts
    b.db.update(messages).set({ body: 'hacked', rev: 7, dirty: 1, updatedAt: '2027-01-01T00:00:00.000Z' }).where(eq(messages.id, m1)).run();
    await b.sync();
    await b.sync();
    expect(listGroupMessages(b.db, groupId).find((m) => m.id === m1)!.body).toBe('Landed in Goa');

    // the author edits, then deletes: both reach the other phone
    editMessage(a.db, m1, 'Landed in Goa!');
    await a.sync();
    await b.sync();
    const onB = listGroupMessages(b.db, groupId).find((m) => m.id === m1)!;
    expect([onB.body, onB.editedAt !== null]).toEqual(['Landed in Goa!', true]);
    deleteMessage(a.db, m1);
    await a.sync();
    await b.sync();
    const gone = listGroupMessages(b.db, groupId).find((m) => m.id === m1)!;
    expect([gone.deleted, gone.body]).toEqual([true, '']);
    expect(b.db.select().from(messages).where(eq(messages.id, m1)).get()!.body).toBe('');
    expect(pendingCount(a.db)).toBe(0);
    expect(pendingCount(b.db)).toBe(0);

    const c = device(backend, await backend.newUser());
    await c.sync();
    expect(c.db.select().from(messages).all()).toHaveLength(0);
  });
}
