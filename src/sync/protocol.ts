/**
 * M2 sync protocol: the CONTRACT shared by the Postgres RPCs (supabase/migrations/*_sync.sql),
 * the client engine (src/sync/engine.ts) and the account UI. See docs/07-sync-protocol.md.
 *
 * Wire format: rows are plain JSON objects whose keys are the SERVER column names (snake_case).
 * Timestamps are ISO-8601 strings, dates YYYY-MM-DD, money integer minor units, booleans true/false.
 * Device-local columns (dirty) and device-local tables (drafts, settings, fx_rates) never travel.
 */

/** Row tables that sync as individual rows, in dependency (push) order. */
export const ROW_TABLES = [
  'people',
  'groups',
  'group_members',
  'categories',
  'recurring_rules',
  'settlements',
  'incomes',
  'rules',
  'budgets',
  'activity_log',
  'messages',
  'expense_orders',
] as const;
export type RowTable = (typeof ROW_TABLES)[number];

/** Every syncable table name as it appears in pull results. 'expenses' travels as an aggregate doc. */
export type SyncTable = RowTable | 'expenses';

export type Row = Record<string, unknown> & { id: string };

/**
 * An expense aggregate: the expense row plus ALL its payers and splits (children replaced wholesale).
 * `expense.spent_time` and a settlement's `settled_time` ('HH:MM') may be missing from a push: the server then keeps the time it has.
 * Builds up to 30 never send it, and newer ones leave it out when they know of no time. null removes it.
 */
export interface ExpenseDoc {
  expense: Row & { rev: number; updated_at: string };
  payers: { id: string; person_id: string; amount_minor: number }[];
  splits: { id: string; person_id: string; amount_minor: number; input_value: number | null }[];
}

// ---------------------------------------------------------------------------
// RPC: sync_register(self jsonb) -> RegisterResult
// Called once per sign-in. `self` is the device's self person row (people columns).
// If the account already has a canonical person (people.user_id = auth.uid()), that id is
// returned and the client remaps its local self id to it. Otherwise the server upserts `self`
// with user_id = auth.uid() and returns its id unchanged.
// ---------------------------------------------------------------------------
export interface RegisterResult {
  person_id: string;
  /** True when person_id differs from the id sent: the client must remap. */
  remapped: boolean;
}

// ---------------------------------------------------------------------------
// RPC: sync_push(changes jsonb) -> PushResult
// Server applies, per row, last-writer-wins by (rev, updated_at); ties keep the server copy.
// Each row is applied in its own savepoint: one bad row never fails the batch.
// ---------------------------------------------------------------------------
export interface PushChanges {
  rows: Partial<Record<RowTable, Row[]>>;
  expenses: ExpenseDoc[];
}
export type PushStatus = 'applied' | 'stale' | 'rejected';
export interface PushResultItem {
  table: SyncTable;
  id: string;
  status: PushStatus;
  /** Present for applied and stale. */
  server_seq?: number;
  /** For rejected: SQLSTATE + message (RLS violation, check constraint, FK…). */
  error?: string;
}
export interface PushResult {
  results: PushResultItem[];
}

// ---------------------------------------------------------------------------
// RPC: sync_pull(cursor bigint, max_rows int, tables text[]) -> PullResult
// Returns every row visible to the caller (RLS) with server_seq > cursor, ordered by server_seq,
// restricted to rows whose writing transaction is older than every in-flight transaction
// (pg_snapshot_xmin), so a cursor can never skip a row that commits late.
// `tables`: the row tables this app knows (ROW_TABLES). Without it, as builds up to 30 call it, only the
// tables those builds know are returned. A new table therefore also needs a local migration that sets
// the cursor back to 0: what a phone wasn't sent before its update lies behind its cursor.
// ---------------------------------------------------------------------------
export type PullChange =
  | { table: RowTable; server_seq: number; row: Row }
  | { table: 'expenses'; server_seq: number; doc: ExpenseDoc };

export interface PersonAlias {
  old_id: string;
  new_id: string;
  server_seq: number;
}

export interface PullResult {
  changes: PullChange[];
  /** Person merges (claims, second-device sign-in) after the cursor. Apply BEFORE changes. */
  aliases: PersonAlias[];
  next_cursor: number;
  has_more: boolean;
}

// ---------------------------------------------------------------------------
// Invites (supabase/migrations/*_sync.sql and *_group_invites.sql). Only sha256(token) is stored.
//   create_invite(group_id uuid, person_id uuid) -> InviteResult
//     For ONE unclaimed placeholder member. Single-use, 14 days. Caller must be in the group.
//   create_group_invite(group_id uuid) -> InviteResult
//     One link for the whole group: every friend picks their own name. 7 days, or until revoked.
//   preview_invite(token text) -> InvitePreview
//     Whose invite it is. Changes nothing; the join screen shows it before anyone joins.
//   claim_invite(token text) / claim_group_invite(token text, person_id uuid) -> ClaimResult
//     Links the placeholder to auth.uid(). If the caller already had a canonical person, it is
//     merged INTO the placeholder (references repointed, a person_aliases row written), but never
//     when the two were side by side in a group or on a bill: then they are two people.
//   group_invite_status(group_id uuid) -> GroupInviteStatus, revoke_group_invites(group_id uuid)
// ---------------------------------------------------------------------------
export interface InviteResult {
  token: string;
  expires_at: string;
}
export interface InviteMember {
  id: string;
  name: string;
  /** 'joined': somebody already is this member. 'not_you': shares another group or bill with the caller. */
  status: 'free' | 'joined' | 'not_you';
}
export interface InvitePreview {
  kind: 'person' | 'group';
  group_id: string;
  group_name: string;
  from_name: string | null;
  expires_at: string;
  /** Set when the caller is already in this group: there is nothing to join. */
  you: { id: string; name: string } | null;
  /** The invited person ('person'), or every member of the group ('group'). */
  members: InviteMember[];
}
export interface ClaimResult {
  group_id: string;
  person_id: string;
  /** The caller's previous canonical person id, when a merge happened. */
  merged_from: string | null;
}
export interface GroupInviteStatus {
  /** When the group's link stops working, or null when none is on. */
  expires_at: string | null;
}

/** Deep link carried by invite shares. The web URL form is for future hosting. */
export const INVITE_SCHEME_PREFIX = 'hisaab://join?t=';

/** Transport abstraction: SupabaseTransport in the app, PgTransport / FakeTransport in tests. */
export interface SyncTransport {
  register(self: Row): Promise<RegisterResult>;
  push(changes: PushChanges): Promise<PushResult>;
  pull(cursor: number, maxRows: number): Promise<PullResult>;
  createInvite(groupId: string, personId: string): Promise<InviteResult>;
  createGroupInvite(groupId: string): Promise<InviteResult>;
  previewInvite(token: string): Promise<InvitePreview>;
  claimInvite(token: string): Promise<ClaimResult>;
  claimGroupInvite(token: string, personId: string): Promise<ClaimResult>;
  groupInviteStatus(groupId: string): Promise<GroupInviteStatus>;
  revokeGroupInvites(groupId: string): Promise<{ revoked: number }>;
}

/** Optional engine hooks (receipt uploads run after a successful push). */
export interface SyncHooks {
  /** `groupIds`: shared groups whose activity or chat this push changed on the server. */
  afterPush?: (groupIds: string[]) => Promise<void>;
}

export type SyncPhase = 'disabled' | 'signed_out' | 'idle' | 'syncing' | 'error';

export interface SyncStatus {
  phase: SyncPhase;
  lastSyncedAt: string | null;
  /** Local rows waiting to be pushed (dirty = 1), expense aggregates counted once. */
  pending: number;
  /** Rows the server rejected in the last push (they stay dirty and are retried). */
  rejected: number;
  lastError: string | null;
}

/** Settings-table keys the engine owns. */
export const SYNC_KEYS = {
  cursor: 'sync_cursor',
  userId: 'sync_user_id',
  lastSyncedAt: 'sync_last_synced_at',
  lastError: 'sync_last_error',
} as const;
