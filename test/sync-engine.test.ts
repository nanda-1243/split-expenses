import Database from 'better-sqlite3';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';
import { getExpense, saveExpense } from '../src/db/repo/expenses';
import { createGroup, getGroup, listGroupMembers } from '../src/db/repo/groups';
import { getSetting, setSetting } from '../src/db/repo/common';
import { savedOrder, saveOrder } from './support/savedOrder';
import { runMigrations } from '../src/db/migrate';
import { migrations } from '../src/db/migrations';
import * as schema from '../src/db/schema';
import type { AppDB } from '../src/db/types';
import { DEFAULT_CATEGORIES, DEFAULT_INCOME_CATEGORIES, seed } from '../src/db/seed';
import { expensePayers, expenses, groups, settlements, groupMembers, people } from '../src/db/schema';
import { AccountMismatchError, pendingCount } from '../src/sync/engine';
import { FakeServer } from '../src/sync/fakeTransport';
import { SYNC_KEYS, type SyncTransport } from '../src/sync/protocol';
import { remapPerson } from '../src/sync/remap';
import { recordSettlement } from '../src/db/repo/settlements';
import { defineInviteScenarios } from './support/inviteScenarios';
import { defineOrderScenarios, type OrderBackend } from './support/orderScenarios';
import { defineTimelineScenarios } from './support/timelineScenarios';
import { defineSyncScenarios, device, equalExpense, sharedTrip } from './support/syncScenarios';
import { makeDb } from './helpers';

const SYSTEM = [...DEFAULT_CATEGORIES, ...DEFAULT_INCOME_CATEGORIES].map((c) => c.id);

function fakeBackend(): OrderBackend & { server: FakeServer } {
  const server = new FakeServer(SYSTEM);
  let n = 0;
  return {
    server,
    newUser: async () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    transport: (uid) => server.transport(uid),
    oldTransport: (uid) => server.transport(uid, true),
  };
}

describe('sync engine × FakeTransport: shared scenarios', () => {
  defineSyncScenarios(fakeBackend);
});

describe('invites × FakeTransport: shared scenarios', () => {
  defineInviteScenarios(fakeBackend);
});

describe('saved order × FakeTransport: shared scenarios', () => {
  defineOrderScenarios(fakeBackend);
});

describe('fix timeline × FakeTransport: shared scenarios', () => {
  defineTimelineScenarios(fakeBackend);
});

it('updating the app: the order table arrives, the data stays, and the next sync downloads everything once', () => {
  const at = migrations.findIndex((m) => m.name.includes('expense_orders'));
  const db = drizzle(new Database(':memory:'), { schema }) as unknown as AppDB;
  for (const m of migrations.slice(0, at)) for (const s of m.statements) db.run(sql.raw(s));
  db.run(sql.raw(`PRAGMA user_version = ${migrations[at].version - 1}`));
  seed(db, { selfName: 'Me' });
  const g = createGroup(db, { name: 'Old trip', type: 'trip', newMembers: [] });
  setSetting(db, SYNC_KEYS.cursor, '4711');
  setSetting(db, SYNC_KEYS.userId, 'u1');
  runMigrations(db);
  expect([getSetting(db, SYNC_KEYS.cursor), getSetting(db, SYNC_KEYS.userId)]).toEqual([undefined, 'u1']);
  expect(getGroup(db, g)!.name).toBe('Old trip');
  expect(savedOrder(db, g)).toBeNull();
  saveOrder(db, g, ['x']);
  expect(savedOrder(db, g)).toEqual(['x']);
});

describe('sync engine: edge cases', () => {
  it('an edit made while a push is in flight stays dirty and is pushed next time', async () => {
    const backend = fakeBackend();
    const uid = await backend.newUser();
    const real = backend.transport(uid);
    let editDuringPush: (() => void) | null = null;
    const racing: SyncTransport = {
      ...real,
      push: async (c) => {
        const res = await real.push(c);
        editDuringPush?.();
        editDuringPush = null;
        return res;
      },
    };
    const a = device(backend, uid, { transport: racing });
    const e1 = equalExpense(a, null as unknown as string, a.me(), [a.me()], 5000, 'Coffee'); // personal
    editDuringPush = () => {
      const cur = getExpense(a.db, e1)!;
      const r = saveExpense(a.db, {
        id: e1, groupId: null, description: 'Coffee + cake', categoryId: cur.categoryId, currency: 'INR', amountMinor: 8000, spentOn: cur.spentOn,
        payers: [{ personId: a.me(), amountMinor: 8000 }], splitType: 'equal', splitInputs: [{ personId: a.me() }],
      });
      expect(r.ok).toBe(true);
    };
    await a.sync();
    const row = a.db.select().from(expenses).where(eq(expenses.id, e1)).get()!;
    expect(row.dirty).toBe(1);
    expect(row.rev).toBe(2);
    await a.sync();
    expect(a.db.select().from(expenses).where(eq(expenses.id, e1)).get()!.dirty).toBe(0);
    expect(backend.server.expenses.get(e1)!.expense.amount_minor).toBe(8000);
  });

  it('a rejected row stays dirty, is counted, and is retried until it goes through', async () => {
    const backend = fakeBackend();
    const a = device(backend, await backend.newUser());
    const groupId = createGroup(a.db, { name: 'Flat', type: 'home', newMembers: [{ displayName: 'Zoe' }] });
    // Pretend the group was never pushable (dirty = 0): the expense in it must be refused.
    a.db.update(groups).set({ dirty: 0 }).where(eq(groups.id, groupId)).run();
    a.db.update(groupMembers).set({ dirty: 0 }).where(eq(groupMembers.groupId, groupId)).run();
    const zoe = listGroupMembers(a.db, groupId).find((m) => m.displayName === 'Zoe')!.id;
    const e = equalExpense(a, groupId, a.me(), [a.me(), zoe], 4000, 'Wifi');
    const r1 = await a.sync();
    expect(r1.rejected).toBeGreaterThan(0);
    expect(r1.rejectedErrors.join(' ')).toMatch(/23503|42501/);
    expect(a.db.select().from(expenses).where(eq(expenses.id, e)).get()!.dirty).toBe(1);
    const r2 = await a.sync();
    expect(r2.rejected).toBeGreaterThan(0); // retried
    a.db.update(groups).set({ dirty: 1 }).where(eq(groups.id, groupId)).run();
    a.db.update(groupMembers).set({ dirty: 1 }).where(eq(groupMembers.groupId, groupId)).run();
    const r3 = await a.sync();
    expect(r3.rejected).toBe(0);
    expect(pendingCount(a.db)).toBe(0);
    expect(backend.server.expenses.has(e)).toBe(true);
  });

  it('refuses to sync a device bound to another account', async () => {
    const backend = fakeBackend();
    const a = device(backend, await backend.newUser());
    setSetting(a.db, SYNC_KEYS.userId, 'someone-else');
    await expect(a.sync()).rejects.toBeInstanceOf(AccountMismatchError);
  });

  it('a stale push re-pulls the server copy even if the cursor had moved past it', async () => {
    const { a, b, groupId, bob, ravi } = await sharedTrip(fakeBackend());
    const e1 = equalExpense(a, groupId, a.me(), [a.me(), bob, ravi], 9000, 'Taxi');
    await a.sync();
    await b.sync();
    // B edits, but A's newer edit (higher rev) reaches the server first.
    const edit = (d: typeof a, amount: number, times: number) => {
      for (let i = 0; i < times; i++) {
        const cur = getExpense(d.db, e1)!;
        saveExpense(d.db, {
          id: e1, groupId, description: cur.description, categoryId: cur.categoryId, currency: 'INR', amountMinor: amount, spentOn: cur.spentOn,
          payers: [{ personId: cur.payers[0].personId, amountMinor: amount }], splitType: 'equal', splitInputs: cur.splits.map((s) => ({ personId: s.personId })),
        });
      }
    };
    edit(a, 12000, 2); // rev 3
    edit(b, 6000, 1); // rev 2
    await a.sync();
    const r = await b.sync();
    expect(r.stale).toBe(1);
    expect(getExpense(b.db, e1)!.amountMinor).toBe(12000);
    expect(getExpense(b.db, e1)!.dirty).toBe(0);
  });

  it('pulled rows never overwrite newer unpushed local edits', async () => {
    const { a, b, groupId, bob, ravi } = await sharedTrip(fakeBackend());
    const e1 = equalExpense(a, groupId, a.me(), [a.me(), bob, ravi], 9000, 'Taxi');
    await a.sync();
    await b.sync();
    // B makes two local edits (rev 3) and pulls an older server version (rev 1, already seen) again.
    for (const amt of [9300, 9600]) {
      const cur = getExpense(b.db, e1)!;
      saveExpense(b.db, {
        id: e1, groupId, description: cur.description, categoryId: cur.categoryId, currency: 'INR', amountMinor: amt, spentOn: cur.spentOn,
        payers: [{ personId: cur.payers[0].personId, amountMinor: amt }], splitType: 'equal', splitInputs: cur.splits.map((s) => ({ personId: s.personId })),
      });
    }
    setSetting(b.db, SYNC_KEYS.cursor, '0'); // force a full re-pull
    const push = b.transport.push;
    b.transport.push = async () => ({ results: [] }); // simulate a push that acknowledged nothing
    await b.sync();
    b.transport.push = push;
    expect(getExpense(b.db, e1)!.amountMinor).toBe(9600);
    expect(getExpense(b.db, e1)!.dirty).toBe(1);
  });

  it('recurring occurrences materialized on two phones of one account merge into one expense', async () => {
    const backend = fakeBackend();
    const uid = await backend.newUser();
    const a1 = device(backend, uid);
    await a1.sync();
    const { createRecurring, materializeDue } = await import('../src/db/repo/recurring');
    createRecurring(a1.db, {
      template: { kind: 'expense', draft: { groupId: null, description: 'Netflix', categoryId: 'cat_subscriptions', currency: 'INR', amountMinor: 64900, payers: [{ personId: a1.me(), amountMinor: 64900 }], splitType: 'equal', splitInputs: [{ personId: a1.me() }] } },
      mode: 'auto',
      freq: 'monthly',
      startsOn: '2026-11-05',
    });
    await a1.sync();
    const a2 = device(backend, uid);
    await a2.sync();
    materializeDue(a1.db, '2026-12-10');
    materializeDue(a2.db, '2026-12-10'); // both phones, before either syncs
    await a1.sync();
    await a2.sync();
    await a1.sync();
    const live = (d: typeof a1) => d.db.select().from(expenses).all().filter((e) => e.description === 'Netflix' && !e.deletedAt).map((e) => e.spentOn).sort();
    expect(live(a1)).toEqual(['2026-11-05', '2026-12-05']);
    expect(live(a2)).toEqual(live(a1));
  });
});

describe('remapPerson', () => {
  it('moves every reference, merges collisions, and is idempotent', () => {
    const { db, me } = makeDb();
    const g = createGroup(db, { name: 'Trip', type: 'trip', newMembers: [{ displayName: 'Asha' }, { displayName: 'Asha (dup)' }] });
    const ms = listGroupMembers(db, g);
    const asha = ms.find((m) => m.displayName === 'Asha')!.id;
    const dup = ms.find((m) => m.displayName === 'Asha (dup)')!.id;
    const r = saveExpense(db, {
      groupId: g, description: 'Dinner', categoryId: 'cat_food', currency: 'INR', amountMinor: 900,
      spentOn: '2026-12-01', payers: [{ personId: asha, amountMinor: 400 }, { personId: dup, amountMinor: 500 }],
      splitType: 'equal', splitInputs: [{ personId: me }, { personId: asha }, { personId: dup }],
    });
    if (!r.ok) throw new Error('save failed');
    recordSettlement(db, { groupId: g, fromPersonId: dup, toPersonId: asha, amountMinor: 100, currency: 'INR', settledOn: '2026-12-02', method: 'cash' });
    remapPerson(db, dup, asha);
    remapPerson(db, dup, asha);
    const e = getExpense(db, r.value.id)!;
    expect(e.payers).toEqual([{ personId: asha, amountMinor: 900 }]);
    expect(e.splits.map((s) => [s.personId, s.amountMinor]).sort()).toEqual([[asha, 600], [me, 300]].sort());
    expect(db.select().from(expensePayers).all().some((p) => p.personId === dup)).toBe(false);
    expect(db.select().from(settlements).all().every((s) => s.deletedAt !== null)).toBe(true);
    expect(listGroupMembers(db, g).map((m) => m.id).sort()).toEqual([me, asha].sort());
    expect(db.select().from(people).where(eq(people.id, dup)).get()!.deletedAt).not.toBeNull();
  });
});
