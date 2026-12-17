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
import { createGroup, listGroupMembers } from '../src/db/repo/groups';
import { createPgTransport } from './support/pgTransport';
import { defineSyncScenarios, device, equalExpense, type Backend } from './support/syncScenarios';

const URL = process.env.HISAAB_PG_URL;

describe.skipIf(!URL)('sync engine × real Postgres (RLS + RPCs)', () => {
  let pool: Pool;
  const backend: Backend = {
    newUser: async () => {
      const id = randomUUID();
      await pool.query('insert into auth.users (id) values ($1)', [id]);
      return id;
    },
    transport: (uid) => createPgTransport(pool, uid),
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
});
