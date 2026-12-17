/**
 * SyncTransport over Supabase RPCs (PostgREST). Argument names must match the SQL function
 * parameter names in supabase/migrations/*_sync.sql.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ClaimResult, InviteResult, PullResult, PushChanges, PushResult, RegisterResult, Row, SyncTransport } from './protocol';

export class SyncRpcError extends Error {
  constructor(
    readonly rpc: string,
    message: string,
    readonly code?: string,
  ) {
    super(`${rpc}: ${message}`);
    this.name = 'SyncRpcError';
  }
}

export function createSupabaseTransport(client: SupabaseClient): SyncTransport {
  async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await client.rpc(fn, args);
    if (error) throw new SyncRpcError(fn, error.message || 'request failed', error.code);
    if (data === null || data === undefined) throw new SyncRpcError(fn, 'empty response');
    return data as T;
  }
  return {
    register: (self: Row) => call<RegisterResult>('sync_register', { self }),
    push: (changes: PushChanges) => call<PushResult>('sync_push', { changes }),
    pull: (cursor: number, maxRows: number) => call<PullResult>('sync_pull', { cursor, max_rows: maxRows }),
    createInvite: (groupId: string, personId: string) => call<InviteResult>('create_invite', { group_id: groupId, person_id: personId }),
    claimInvite: (token: string) => call<ClaimResult>('claim_invite', { token }),
  };
}
