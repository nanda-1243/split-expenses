/**
 * Node-only SyncTransport against a real Postgres running the Supabase migrations.
 * Each call impersonates a user exactly like PostgREST does:
 *   BEGIN; SET LOCAL ROLE authenticated; set_config('request.jwt.claim.sub', uid, true); select rpc(...); COMMIT
 * Lives under test/ so `pg` never reaches the app bundle.
 */
import type { Pool } from 'pg';
import type { ClaimResult, InviteResult, PullResult, PushChanges, PushResult, RegisterResult, Row, SyncTransport } from '../../src/sync/protocol';

export function createPgTransport(pool: Pool, uid: string): SyncTransport {
  async function call<T>(sqlText: string, args: unknown[]): Promise<T> {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL ROLE authenticated');
      await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]);
      const res = await c.query(sqlText, args);
      await c.query('COMMIT');
      return res.rows[0].r as T;
    } catch (e) {
      await c.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }
  return {
    register: (self: Row) => call<RegisterResult>('select public.sync_register($1::jsonb) as r', [JSON.stringify(self)]),
    push: (changes: PushChanges) => call<PushResult>('select public.sync_push($1::jsonb) as r', [JSON.stringify(changes)]),
    pull: (cursor: number, maxRows: number) => call<PullResult>('select public.sync_pull($1::bigint, $2::int) as r', [cursor, maxRows]),
    createInvite: (groupId: string, personId: string) => call<InviteResult>('select public.create_invite($1::uuid, $2::uuid) as r', [groupId, personId]),
    claimInvite: (token: string) => call<ClaimResult>('select public.claim_invite($1::text) as r', [token]),
  };
}
