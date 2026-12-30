/**
 * Node-only SyncTransport against a real Postgres running the Supabase migrations.
 * Each call impersonates a user exactly like PostgREST does:
 *   BEGIN; SET LOCAL ROLE authenticated; set_config('request.jwt.claim.sub', uid, true); select rpc(...); COMMIT
 * Lives under test/ so `pg` never reaches the app bundle.
 */
import type { Pool } from 'pg';
import { ROW_TABLES } from '../../src/sync/protocol';
import type { ClaimResult, GroupInviteStatus, InvitePreview, InviteResult, PullResult, PushChanges, PushResult, RegisterResult, Row, SyncTransport } from '../../src/sync/protocol';

/** `oldBuild`: call sync_pull the way builds up to 30 do, without saying which tables the app knows. */
export function createPgTransport(pool: Pool, uid: string, oldBuild = false): SyncTransport {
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
    pull: (cursor: number, maxRows: number) =>
      oldBuild
        ? call<PullResult>('select public.sync_pull(cursor => $1::bigint, max_rows => $2::int) as r', [cursor, maxRows])
        : call<PullResult>('select public.sync_pull(cursor => $1::bigint, max_rows => $2::int, tables => $3::text[]) as r', [cursor, maxRows, ROW_TABLES]),
    createInvite: (groupId: string, personId: string) => call<InviteResult>('select public.create_invite($1::uuid, $2::uuid) as r', [groupId, personId]),
    createGroupInvite: (groupId: string) => call<InviteResult>('select public.create_group_invite($1::uuid) as r', [groupId]),
    previewInvite: (token: string) => call<InvitePreview>('select public.preview_invite($1::text) as r', [token]),
    claimInvite: (token: string) => call<ClaimResult>('select public.claim_invite($1::text) as r', [token]),
    claimGroupInvite: (token: string, personId: string) => call<ClaimResult>('select public.claim_group_invite($1::text, $2::uuid) as r', [token, personId]),
    groupInviteStatus: (groupId: string) => call<GroupInviteStatus>('select public.group_invite_status($1::uuid) as r', [groupId]),
    revokeGroupInvites: (groupId: string) => call<{ revoked: number }>('select public.revoke_group_invites($1::uuid) as r', [groupId]),
  };
}
