/**
 * The shared sync scenarios against REAL Postgres: the actual Supabase migrations, RLS policies,
 * integrity triggers and RPCs, with each device impersonating its user like PostgREST does.
 * Needs a database prepared by scripts/pg-sync-db.sh:  npm run test:sync
 * Skipped (so `npm test` stays hermetic) when HISAAB_PG_URL is not set.
 */
import { randomUUID } from 'node:crypto';
import { userInfo } from 'node:os';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCategory } from '../src/db/repo/categories';
import { getExpense, saveExpense } from '../src/db/repo/expenses';
import { savedOrder, saveOrder } from './support/savedOrder';
import { createGroup, listGroupMembers } from '../src/db/repo/groups';
import { saveIncome } from '../src/db/repo/incomes';
import { listGroupMessages, sendMessage } from '../src/db/repo/messages';
import { updatePerson } from '../src/db/repo/people';
import { saveRule } from '../src/db/repo/rules';
import { collectChangeNotices } from '../src/features/notifications/changes';
import { DEFAULT_PREFS } from '../src/features/notifications/planner';
import { detachAccount } from '../src/sync/account';
import { createSyncEngine } from '../src/sync/engine';
import { createPgTransport } from './support/pgTransport';
import { defineInviteScenarios, friend, tripOf } from './support/inviteScenarios';
import { defineOrderScenarios, type OrderBackend } from './support/orderScenarios';
import { balances, defineSyncScenarios, device, equalExpense, sharedTrip } from './support/syncScenarios';
import { defineTimelineScenarios } from './support/timelineScenarios';

const URL = process.env.HISAAB_PG_URL;

describe.skipIf(!URL)('sync engine × real Postgres (RLS + RPCs)', () => {
  let pool: Pool;
  const backend: OrderBackend = {
    newUser: async () => {
      const id = randomUUID();
      await pool.query('insert into auth.users (id) values ($1)', [id]);
      return id;
    },
    transport: (uid) => createPgTransport(pool, uid),
    oldTransport: (uid) => createPgTransport(pool, uid, true),
  };

  beforeAll(() => {
    // `postgresql:///db?host=/socket/dir` has no user and pg's URL parser would override one given
    // alongside it, so build the config from parts and fall back to the OS user, like psql does.
    const u = new globalThis.URL(URL!.replace(/^postgres(ql)?:\/\/\//, 'postgresql://localhost/'));
    pool = new Pool({
      host: u.searchParams.get('host') ?? u.hostname,
      port: u.port ? Number(u.port) : undefined,
      database: decodeURIComponent(u.pathname.slice(1)),
      user: decodeURIComponent(u.username) || process.env.PGUSER || userInfo().username,
      password: u.password ? decodeURIComponent(u.password) : undefined,
      max: 4,
    });
  });
  afterAll(async () => {
    await pool?.end();
  });

  defineSyncScenarios(() => backend);
  defineInviteScenarios(() => backend);
  defineOrderScenarios(() => backend);
  defineTimelineScenarios(() => backend);

  it('invites and group links expire; a group link lasts 7 days, one person’s invite 14', async () => {
    const { a, groupId, id } = await tripOf(backend, ['Kabir', 'Ishaan']);
    const days = (iso: string) => Math.round((Date.parse(iso) - Date.now()) / 86_400_000);
    const link = await a.transport.createGroupInvite(groupId);
    const invite = await a.transport.createInvite(groupId, id('Kabir'));
    expect([days(link.expires_at), days(invite.expires_at)]).toEqual([7, 14]);
    await pool.query("update public.invites set expires_at = now() - interval '1 minute' where group_id = $1", [groupId]);
    const late = await friend(backend);
    for (const token of [link.token, invite.token]) await expect(late.transport.previewInvite(token)).rejects.toThrow(/invite_expired/);
    await expect(late.transport.claimGroupInvite(link.token, id('Kabir'))).rejects.toThrow(/invite_expired/);
    await expect(late.transport.claimInvite(invite.token)).rejects.toThrow(/invite_expired/);
    expect(await a.transport.groupInviteStatus(groupId)).toEqual({ expires_at: null });
  });

  it('one account joining as two names at the same moment gets exactly one of them', async () => {
    const { a, groupId, id } = await tripOf(backend, ['Kabir', 'Ishaan']);
    const { token } = await a.transport.createGroupInvite(groupId);
    for (const d of [await friend(backend), device(backend, await backend.newUser())]) {
      const tries = await Promise.allSettled(['Kabir', 'Ishaan'].map((n) => d.transport.claimGroupInvite(token, id(n))));
      expect(tries.filter((t) => t.status === 'fulfilled').length).toBeLessThanOrEqual(1);
      const { rows } = await pool.query('select id from public.people where user_id = $1 and deleted_at is null', [d.uid]);
      expect(rows.length).toBeLessThanOrEqual(1);
    }
    await a.sync();
    expect(listGroupMembers(a.db, groupId).map((m) => m.displayName).sort()).toEqual(expect.arrayContaining(['Kabir', 'Ishaan']));
  });

  it('the state left on the server on Dec 30: the invite reads as used by someone who is not that person any more', async () => {
    const { a, groupId, id } = await tripOf(backend, ['Kabir', 'Ishaan']);
    const ishaan = await friend(backend);
    await ishaan.transport.claimInvite((await a.transport.createInvite(groupId, id('Ishaan'))).token);
    const { token } = await a.transport.createInvite(groupId, id('Kabir'));
    await pool.query('update public.invites set used_at = now(), used_by = $1 where person_id = $2', [ishaan.uid, id('Kabir')]);
    await expect(ishaan.transport.claimInvite(token)).rejects.toThrow(/invite_used/);
    expect((await ishaan.transport.previewInvite(token)).you!.name).toBe('Ishaan');
    await expect((await friend(backend)).transport.previewInvite(token)).rejects.toThrow(/invite_used/);
    // A new invite, or the group link, still lets Kabir in.
    expect((await (await friend(backend)).transport.claimInvite((await a.transport.createInvite(groupId, id('Kabir'))).token)).person_id).toBe(id('Kabir'));
  });

  it('clients can’t call the internals behind invites, or read tokens', async () => {
    const { a, groupId, id } = await tripOf(backend, ['Kabir']);
    for (const q of [
      `select public.link_person('${a.uid}', '${groupId}', '${id('Kabir')}')`,
      `select public.account_in_group('${a.uid}', '${groupId}')`,
      `select public.are_two_people('${a.me()}', '${id('Kabir')}')`,
      'select public.group_link_problem(null)',
      'select * from public.invites',
    ])
      await expect(asUser(a.uid, q, [])).rejects.toThrow(/permission denied/);
  });

  it('RLS refuses a push into a group the user does not belong to', async () => {
    const a = device(backend, await backend.newUser());
    const g = createGroup(a.db, { name: 'Private', type: 'home', newMembers: [{ displayName: 'Zed' }] });
    await a.sync();
    // Mallory forges a local copy of A's group and pushes an expense into it.
    const m = device(backend, await backend.newUser());
    await m.sync();
    const zed = listGroupMembers(a.db, g).find((p) => p.displayName === 'Zed')!.id;
    m.db.run((await import('drizzle-orm')).sql`INSERT INTO groups (id, name, type, dirty) VALUES (${g}, 'Private', 'home', 0)`);
    m.db.run((await import('drizzle-orm')).sql`INSERT INTO people (id, display_name, dirty) VALUES (${zed}, 'Zed', 0)`);
    m.db.run((await import('drizzle-orm')).sql`INSERT INTO group_members (id, group_id, person_id, dirty) VALUES (${randomUUID()}, ${g}, ${m.me()}, 0)`);
    equalExpense(m, g, m.me(), [m.me(), zed], 1000, 'Forged');
    const r = await m.sync();
    expect(r.rejected).toBeGreaterThan(0);
    const { rows } = await pool.query("select count(*)::int as n from public.expenses where description = 'Forged'");
    expect(rows[0].n).toBe(0);
  });

  it('invites are single-use', async () => {
    const a = device(backend, await backend.newUser());
    const g = createGroup(a.db, { name: 'Flat', type: 'home', newMembers: [{ displayName: 'Bee' }] });
    await a.sync();
    const bee = listGroupMembers(a.db, g).find((p) => p.displayName === 'Bee')!.id;
    const { token } = await a.transport.createInvite(g, bee);
    const b = device(backend, await backend.newUser());
    await b.sync();
    await b.transport.claimInvite(token);
    const c = device(backend, await backend.newUser());
    await c.sync();
    await expect(c.transport.claimInvite(token)).rejects.toThrow();
  });

  // ------------------------------------------------------------------ account deletion
  /** Run SQL as `uid`, like PostgREST does. */
  async function asUser(uid: string, sqlText: string, args: unknown[]) {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL ROLE authenticated');
      await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]);
      const res = await c.query(sqlText, args);
      await c.query('COMMIT');
      return res;
    } catch (e) {
      await c.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }
  const rpc = async <T>(uid: string, fn: string) => (await asUser(uid, `select public.${fn}() as r`, [])).rows[0].r as T;
  /** Rows anywhere in the public schema that still mention `value` (a user id, a phone number…). */
  async function mentions(value: string): Promise<string[]> {
    const { rows } = await pool.query("select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'");
    const hits: string[] = [];
    for (const { table_name } of rows) {
      const r = await pool.query(`select count(*)::int as n from public.${table_name} t where to_jsonb(t)::text like $1`, [`%${value}%`]);
      if (r.rows[0].n) hits.push(table_name);
    }
    return hits;
  }

  it('delete account (group creator): friends keep the bills and balances, everything personal is gone', async () => {
    const { a, b, groupId, bob, ravi } = await sharedTrip(backend);
    updatePerson(a.db, a.me(), { displayName: 'Asha', phone: '9000000001', upiVpa: 'asha@okbank' });
    const custom = createCategory(a.db, { name: 'Trek gear', icon: '🥾', color: '#123456' });
    const shared = saveExpense(a.db, {
      groupId, description: 'Boots', categoryId: custom, currency: 'INR', amountMinor: 90000, spentOn: '2026-12-10',
      payers: [{ personId: a.me(), amountMinor: 90000 }], splitType: 'equal', splitInputs: [a.me(), bob, ravi].map((personId) => ({ personId })),
    });
    if (!shared.ok) throw new Error('save failed');
    equalExpense(b, groupId, bob, [a.me(), bob], 30000, 'Scooter');
    const solo = createGroup(a.db, { name: 'Only mine', type: 'home', newMembers: [{ displayName: 'Zubin' }] });
    const zed = listGroupMembers(a.db, solo).find((m) => m.displayName === 'Zubin')!.id;
    equalExpense(a, solo, a.me(), [a.me(), zed], 5000, 'Rent');
    saveIncome(a.db, { description: 'Payday bonus', categoryId: 'inc_salary', amountMinor: 100, currency: 'INR', receivedOn: '2026-12-01' });
    saveRule(a.db, { pattern: 'swiggy', categoryId: 'cat_food' });
    sendMessage(a.db, { groupId, body: 'Secret from Asha' });
    sendMessage(b.db, { groupId, body: 'Hi from Bob' });
    for (const d of [a, b, a, b]) await d.sync();
    await a.transport.createInvite(groupId, ravi);
    const before = balances(b, groupId);
    const aPerson = a.me();

    expect(await rpc(a.uid, 'delete_account')).toEqual({ deleted: true, groups_deleted: 1, groups_handed_over: 1 });

    // Nothing on the server points at the account, its contact details or its private data.
    expect(await mentions(a.uid)).toEqual([]);
    for (const secret of ['9000000001', 'asha@okbank', 'Secret from Asha', 'Only mine', 'Zubin', 'Payday bonus', 'swiggy']) expect(await mentions(secret), secret).toEqual([]);
    expect((await pool.query('select 1 from auth.users where id = $1', [a.uid])).rowCount).toBe(0);

    // Bob's phone: same people, same balances, his own message, and he now runs the group.
    await b.sync();
    expect(balances(b, groupId)).toEqual(before);
    const asha = listGroupMembers(b.db, groupId).find((m) => m.id === aPerson)!;
    expect(asha).toMatchObject({ displayName: 'Asha', userId: null, phone: null, upiVpa: null });
    expect(listGroupMessages(b.db, groupId).filter((m) => !m.deleted).map((m) => m.body)).toEqual(['Hi from Bob']);
    equalExpense(b, groupId, bob, [bob, ravi], 1000, 'After');
    expect((await b.sync()).rejected).toBe(0);
    const c = device(backend, await backend.newUser());
    await c.sync();
    const { token } = await b.transport.createInvite(groupId, aPerson); // Asha can come back with a new account
    await c.transport.claimInvite(token);
    await c.sync();
    expect(c.me()).toBe(aPerson);
    expect(balances(c, groupId)).toEqual(balances(b, groupId));
  });

  it('delete account (invited member): the creator keeps the group; a second deletion clears the server', async () => {
    const { a, b, groupId, bob, ravi, claim } = await sharedTrip(backend);
    equalExpense(b, groupId, bob, [a.me(), bob, ravi], 30000, 'Scooter');
    for (const d of [b, a]) await d.sync();
    const before = balances(a, groupId);
    expect(claim.merged_from).not.toBeNull();
    expect(await rpc(b.uid, 'delete_account')).toMatchObject({ groups_deleted: 0, groups_handed_over: 0 });
    expect(await mentions(b.uid)).toEqual([]);
    await a.sync();
    expect(balances(a, groupId)).toEqual(before);
    expect((await a.sync()).rejected).toBe(0);
    expect(await rpc(a.uid, 'delete_account')).toMatchObject({ groups_deleted: 1 });
    expect(await mentions(a.uid)).toEqual([]);
    expect(await mentions(groupId)).toEqual([]);
  });

  it('delete account: lists only the receipt files that go with it, and needs a sign-in', async () => {
    const { a, b, groupId, bob } = await sharedTrip(backend);
    const shared = equalExpense(a, groupId, a.me(), [a.me(), bob], 1000, 'Shared');
    const own = createGroup(a.db, { name: 'Own', type: 'home', newMembers: [{ displayName: 'Yan' }] });
    const mine = equalExpense(a, own, a.me(), [a.me()], 1000, 'Mine');
    await a.sync();
    await pool.query('update public.expenses set receipt_path = group_id || \'/\' || id || \'.jpg\' where id = any($1)', [[shared, mine]]);
    expect(await rpc(a.uid, 'account_receipt_paths')).toEqual([`${own}/${mine}.jpg`]);
    expect(await rpc(b.uid, 'account_receipt_paths')).toEqual([]);
    await expect(rpc('', 'delete_account')).rejects.toThrow(/not authenticated/);
  });

  it('after deletion, the phone keeps its own copy and can start again with a new account', async () => {
    const { a, b, groupId, bob } = await sharedTrip(backend);
    const e = equalExpense(a, groupId, a.me(), [a.me(), bob], 1000, 'Dinner');
    const own = createGroup(a.db, { name: 'Own', type: 'home', newMembers: [{ displayName: 'Yan' }] });
    for (const d of [a, b]) await d.sync();
    const ownBalances = balances(a, own);
    const oldMe = a.me();
    await rpc(a.uid, 'delete_account');
    detachAccount(a.db);
    expect(a.me()).not.toBe(oldMe);
    expect(getExpense(a.db, e)).toBeTruthy();
    expect(balances(a, own)).toEqual(ownBalances);

    // A new account on the same phone uploads what is only on this phone; the group that now
    // belongs to the friends is refused until they invite again, and nothing is lost locally.
    const uid2 = await backend.newUser();
    const a2 = createSyncEngine({ db: a.db, transport: backend.transport(uid2), userId: uid2, emit: () => undefined });
    await a2.syncOnce();
    expect(await mentions(own)).not.toEqual([]);
    expect(getExpense(a.db, e)).toBeTruthy();
    const { token } = await b.transport.createInvite(groupId, oldMe);
    await backend.transport(uid2).claimInvite(token);
    await a2.syncOnce();
    expect(a.me()).toBe(oldMe);
    expect((await a2.syncOnce()).rejected).toBe(0);
    await b.sync();
    expect(balances(a, groupId)).toEqual(balances(b, groupId));
  });

  it('a saved order: goes with a deleted account’s own group, stays in a shared one, and is closed to outsiders', async () => {
    const { a, b, groupId, bob } = await sharedTrip(backend);
    const e = equalExpense(a, groupId, a.me(), [a.me(), bob], 1000, 'Dinner');
    const own = createGroup(a.db, { name: 'Own', type: 'home', newMembers: [] });
    saveOrder(a.db, own, [equalExpense(a, own, a.me(), [a.me()], 500, 'Milk')]);
    saveOrder(a.db, groupId, [e]);
    for (const d of [a, b]) await d.sync();
    const outsider = await backend.newUser();
    const read = async (uid: string) => (await asUser(uid, 'select id from public.expense_orders where id = any($1)', [[own, groupId]])).rows.map((r) => r.id);
    expect((await read(a.uid)).sort()).toEqual([own, groupId].sort());
    expect(await read(b.uid)).toEqual([groupId]);
    expect(await read(outsider)).toEqual([]);
    expect((await asUser(outsider, "update public.expense_orders set entry_ids = '{}' where id = $1", [groupId])).rowCount).toBe(0);
    await expect(asUser(a.uid, 'delete from public.expense_orders where id = $1', [groupId])).rejects.toThrow(/permission denied/);
    expect(await rpc(a.uid, 'delete_account')).toMatchObject({ groups_deleted: 1 });
    expect(await mentions(own)).toEqual([]);
    await b.sync();
    expect(savedOrder(b.db, groupId)).toEqual([e]);
  });

  // ------------------------------------------------------------------ notifications
  it('a friend’s new bill becomes a notification after sync, and joining stays quiet', async () => {
    const { a, b, groupId, bob } = await sharedTrip(backend);
    const noon = new Date();
    noon.setHours(12, 0, 0, 0);
    const collect = (d: typeof a) => collectChangeNotices(d.db, DEFAULT_PREFS, noon, null);
    expect(collect(b)).toEqual([]); // the group's history is not news
    equalExpense(a, groupId, a.me(), [a.me(), bob], 264000, 'Dinner');
    collect(a);
    await a.sync();
    await b.sync();
    expect(collect(b).map((n) => n.body)).toEqual([expect.stringMatching(/ added “Dinner” · ₹2,640\.00\. Your share ₹1,320\.00\.$/)]);
    await a.sync();
    expect(collect(a)).toEqual([]);
  });

  it('push: wakes only the other members’ phones, and only for my own groups', async () => {
    const touched: string[][] = [];
    const { a, b, groupId, bob } = await sharedTrip(backend);
    const token = (n: string) => `${n}-${randomUUID()}`;
    const [ta, tb, tc] = [token('phone-a'), token('phone-b'), token('phone-c')];
    const c = device(backend, await backend.newUser());
    await c.sync();
    const register = (uid: string, t: string) => asUser(uid, 'select public.register_device($1, $2)', [t, 'android']);
    await register(a.uid, ta);
    await register(b.uid, tb);
    await register(c.uid, tc);
    const targets = async (uid: string) => (await pool.query('select public.push_targets($1, $2) as t', [uid, [groupId]])).rows.map((r) => r.t);
    expect(await targets(a.uid)).toEqual([tb]);
    expect(await targets(b.uid)).toEqual([ta]);
    expect(await targets(c.uid)).toEqual([]); // not a member: learns nothing
    await expect(asUser(a.uid, 'select public.push_targets($1, $2)', [a.uid, [groupId]])).rejects.toThrow(/permission denied/);
    await expect(asUser(a.uid, 'select * from public.device_tokens', [])).rejects.toThrow(/permission denied/);

    await register(c.uid, tb); // someone else signs in on Bob's old phone
    expect(await targets(a.uid)).toEqual([]);
    await asUser(b.uid, 'select public.unregister_device($1)', [ta]); // not Bob's phone: ignored
    expect(await targets(b.uid)).toEqual([ta]);
    await rpc(a.uid, 'delete_account');
    expect((await pool.query('select 1 from public.device_tokens where token = $1', [ta])).rowCount).toBe(0);

    // The engine reports exactly the shared groups a push touched.
    const b2 = createSyncEngine({ db: b.db, transport: b.transport, userId: b.uid, emit: () => undefined, hooks: { afterPush: async (g) => void touched.push(g) } });
    equalExpense(b, groupId, bob, [bob], 1000, 'Tea');
    await b2.syncOnce();
    await b2.syncOnce();
    expect(touched).toEqual([[groupId], []]);
  });

  it('a full pull of a big group stays well inside the 8 s statement timeout', async () => {
    const uid = await backend.newUser();
    const a = device(backend, uid);
    const g = createGroup(a.db, { name: 'Long trip', type: 'trip', newMembers: ['B', 'C', 'D', 'E'].map((displayName) => ({ displayName })) });
    await a.sync();
    // 250 expenses straight into the tables: what a phone downloads after a reinstall.
    const c = await pool.connect();
    try {
      await c.query('begin');
      await c.query(
        `with e as (insert into public.expenses (id, group_id, description, amount_minor, currency, spent_on, split_type, category_id, owner_user_id)
           select gen_random_uuid(), $1, 'Bill ' || i, 500, 'INR', current_date, 'equal', (select min(id) from public.categories where is_system), $2
             from generate_series(1, 250) i returning id),
         m as (select person_id, row_number() over (order by id) n from public.group_members where group_id = $1),
         p as (insert into public.expense_payers (id, expense_id, person_id, amount_minor)
           select gen_random_uuid(), e.id, m.person_id, 500 from e, m where m.n = 1)
         insert into public.expense_splits (id, expense_id, person_id, amount_minor)
           select gen_random_uuid(), e.id, m.person_id, 100 from e, m`,
        [g, uid],
      );
      await c.query('commit');
      await c.query('begin');
      await c.query('set local role authenticated');
      await c.query("set local statement_timeout = '8s'"); // Supabase's limit for signed-in users
      await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]);
      const { rows } = await c.query('select public.sync_pull(0, 500) as r');
      const docs = rows[0].r.changes.filter((x: { table: string }) => x.table === 'expenses');
      expect(docs).toHaveLength(250);
      for (const { doc } of docs) {
        expect(doc.payers).toHaveLength(1);
        expect(doc.splits).toHaveLength(5);
      }
    } finally {
      await c.query('rollback').catch(() => undefined);
      c.release();
    }
  }, 30_000);
});
