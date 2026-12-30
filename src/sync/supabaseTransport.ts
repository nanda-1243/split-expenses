/**
 * SyncTransport over Supabase RPCs (PostgREST). Argument names must match the SQL function
 * parameter names in supabase/migrations/*_sync.sql.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { ROW_TABLES } from './protocol';
import type { ClaimResult, GroupInviteStatus, InvitePreview, InviteResult, PullResult, PushChanges, PushResult, RegisterResult, Row, SyncTransport } from './protocol';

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
    pull: (cursor: number, maxRows: number) => call<PullResult>('sync_pull', { cursor, max_rows: maxRows, tables: ROW_TABLES }),
    createInvite: (groupId: string, personId: string) => call<InviteResult>('create_invite', { group_id: groupId, person_id: personId }),
    createGroupInvite: (groupId: string) => call<InviteResult>('create_group_invite', { group_id: groupId }),
    previewInvite: (token: string) => call<InvitePreview>('preview_invite', { token }),
    claimInvite: (token: string) => call<ClaimResult>('claim_invite', { token }),
    claimGroupInvite: (token: string, personId: string) => call<ClaimResult>('claim_group_invite', { token, person_id: personId }),
    groupInviteStatus: (groupId: string) => call<GroupInviteStatus>('group_invite_status', { group_id: groupId }),
    revokeGroupInvites: (groupId: string) => call<{ revoked: number }>('revoke_group_invites', { group_id: groupId }),
  };
}
