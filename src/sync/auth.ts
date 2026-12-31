/**
 * Accounts (M2): email-code sign-in via Supabase, the "whose data is this
 * phone's" guard, and wiring the sync engine's transport to the session.
 *
 * Signed out (or in a build without a backend) the app is fully local; sign-in
 * only ever ADDS sync. Signing out keeps every local row.
 */
import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { getDb } from '../db/client';
import { RECEIPT_BUCKET } from '../features/receipts/paths';
import { restoreLocalReceipts } from '../features/receipts/restore';
import { uploadPendingReceipts } from '../features/receipts/upload';
import { registerForPush, reportChanges, unregisterFromPush } from '../features/notifications/push';
import { getSupabase, isSyncConfigured } from '../lib/supabase';
import { bindAccount, checkAccount, detachAccount } from './account';
import { erasePhone } from './erase';
import { configureSync, startSync, stopSync, syncNow, whenSyncIdle } from './index';
import { createSupabaseTransport } from './supabaseTransport';

export interface AuthState {
  /** False when this build has no Supabase URL/key: everything stays local. */
  configured: boolean;
  /** False until the stored session has been read once. */
  ready: boolean;
  session: Session | null;
  user: User | null;
  /** Signed in, but this phone's data belongs to another account (docs/07 "Switching accounts"). */
  blocked: { boundEmail: string | null } | null;
}

let state: AuthState = { configured: isSyncConfigured(), ready: !isSyncConfigured(), session: null, user: null, blocked: null };
const listeners = new Set<() => void>();
function setState(patch: Partial<AuthState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const getAuthState = () => state;
export function useAuth(): AuthState {
  return useSyncExternalStore(subscribe, getAuthState, getAuthState);
}
export const getSessionUser = (): User | null => state.user;

// ---------------------------------------------------------------------------
// Sign-in with an emailed code (no passwords, no SMS cost). Supabase projects send 6 to 10 digits.
// ---------------------------------------------------------------------------

export type AuthError = 'not_configured' | 'invalid_email' | 'invalid_code' | 'expired_code' | 'rate_limited' | 'network' | 'unknown';

export const isValidEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());

function classify(e: unknown): AuthError {
  const err = e as { status?: number; code?: string; message?: string; name?: string } | null;
  const msg = `${err?.code ?? ''} ${err?.message ?? ''}`.toLowerCase();
  if (err?.status === 429 || msg.includes('rate limit') || msg.includes('over_email_send_rate_limit')) return 'rate_limited';
  if (msg.includes('expired')) return 'expired_code';
  if (msg.includes('otp') || msg.includes('token') || msg.includes('invalid')) return 'invalid_code';
  if (err?.name === 'AuthRetryableFetchError' || msg.includes('network') || msg.includes('fetch')) return 'network';
  return 'unknown';
}

export async function sendEmailCode(email: string): Promise<{ ok: true } | { ok: false; error: AuthError }> {
  const client = getSupabase();
  if (!client) return { ok: false, error: 'not_configured' };
  if (!isValidEmail(email)) return { ok: false, error: 'invalid_email' };
  try {
    const { error } = await client.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { shouldCreateUser: true } });
    return error ? { ok: false, error: classify(error) } : { ok: true };
  } catch (e) {
    return { ok: false, error: classify(e) };
  }
}

export async function verifyEmailCode(email: string, code: string): Promise<{ ok: true } | { ok: false; error: AuthError }> {
  const client = getSupabase();
  if (!client) return { ok: false, error: 'not_configured' };
  const token = code.replace(/\D/g, '');
  if (token.length < 6) return { ok: false, error: 'invalid_code' };
  try {
    const { data, error } = await client.auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: 'email' });
    if (error) return { ok: false, error: classify(error) };
    applySession(data.session);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: classify(e) };
  }
}

/** Ends the session on this phone. Local data, and which account owns it, are kept. */
export async function signOut(): Promise<void> {
  stopSync();
  const client = getSupabase();
  if (client) await unregisterFromPush(client); // while the session can still say whose phone this is
  // 'local' scope: sign out this device only, never the user's other phones.
  if (client) await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
  applySession(null);
}

/**
 * Delete the account and everything personal on the server (supabase/migrations/*_account_deletion.sql).
 * Bills in groups shared with friends stay for them, under a plain name. This phone keeps its copy,
 * belonging to no account. Nothing changes on the phone unless the server confirmed.
 */
export async function deleteAccount(): Promise<{ ok: true } | { ok: false; error: AuthError }> {
  const client = getSupabase();
  if (!client || !state.user || state.blocked) return { ok: false, error: 'not_configured' };
  stopSync();
  try {
    await whenSyncIdle(); // a sync still running could upload rows again mid-deletion
    // Files first: only the Storage API can remove them, and it needs the account to still exist.
    const paths = await client.rpc('account_receipt_paths');
    if (paths.error) throw paths.error;
    const files = (paths.data as string[] | null) ?? [];
    for (let i = 0; i < files.length; i += 100) {
      const { error } = await client.storage.from(RECEIPT_BUCKET).remove(files.slice(i, i + 100));
      if (error) throw error;
    }
    const { error } = await client.rpc('delete_account');
    if (error) throw error;
  } catch (e) {
    startSync();
    return { ok: false, error: classify(e) === 'network' ? 'network' : 'unknown' };
  }
  const { db } = getDb();
  restoreLocalReceipts(db);
  detachAccount(db);
  await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
  applySession(null);
  return { ok: true };
}

/**
 * The blocked-account escape hatch: wipe this phone's ledger and let the
 * signed-in account own it. The caller must have obtained a typed confirmation.
 */
export function eraseAndUseCurrentAccount(): void {
  const user = state.user;
  if (!user) return;
  const { db } = getDb();
  stopSync();
  erasePhone(db);
  bindAccount(db, user.id, user.email ?? null);
  setState({ blocked: null });
  startSync();
  void syncNow().catch(() => undefined);
}

// ---------------------------------------------------------------------------
// Session → sync engine wiring
// ---------------------------------------------------------------------------

function applySession(session: Session | null) {
  const user = session?.user ?? null;
  if (!user) {
    setState({ session: null, user: null, blocked: null, ready: true });
    stopSync();
    return;
  }
  const { db } = getDb();
  const check = checkAccount(db, user.id);
  if (!check.ok) {
    setState({ session, user, blocked: { boundEmail: check.boundEmail }, ready: true });
    stopSync();
    return;
  }
  bindAccount(db, user.id, user.email ?? null);
  const wasSignedIn = state.user?.id === user.id && !state.blocked;
  setState({ session, user, blocked: null, ready: true });
  if (!wasSignedIn) {
    startSync();
    void syncNow().catch(() => undefined);
    const client = getSupabase();
    if (client) void registerForPush(client);
  }
}

let initialized = false;
let sessionRestored: Promise<void> = Promise.resolve();

/**
 * One sync from a headless background task (no screen mounted). Resolves false when there's nothing
 * to sync with: no backend in this build, signed out, or blocked.
 */
export async function syncInBackground(): Promise<boolean> {
  initAccountSync();
  await sessionRestored;
  if (!state.user || state.blocked) return false;
  await syncNow();
  return true;
}

/** Call once from the root layout, after the database is ready. Safe to call again. */
export function initAccountSync(): void {
  if (initialized) return;
  initialized = true;
  const client: SupabaseClient | null = getSupabase();
  configureSync({
    // A transport exists only for a signed-in, non-blocked session; otherwise the engine idles as signed_out/disabled.
    transportFactory: () => (client && state.session && !state.blocked ? createSupabaseTransport(client) : null),
    hooks: {
      afterPush: async (groupIds) => {
        if (!client || !state.session || !state.user) return;
        if (groupIds.length) void reportChanges(client, groupIds); // friends' phones hear about it right away
        await uploadPendingReceipts(getDb().db, client, state.user.id);
      },
    },
  });
  if (!client) {
    setState({ ready: true });
    return;
  }
  sessionRestored = client.auth
    .getSession()
    .then(({ data }) => applySession(data.session))
    .catch(() => setState({ ready: true }));
  client.auth.onAuthStateChange((event, session) => {
    // Supabase: never await other client calls inside this callback (it holds a lock). Defer.
    if (event === 'INITIAL_SESSION') return;
    setTimeout(() => applySession(session), 0);
  });
}
