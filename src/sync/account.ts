/**
 * Which account this phone's ledger belongs to (docs/07-sync-protocol.md,
 * "Switching accounts"). Pure database logic, with no Supabase import, so it is
 * unit-tested on real SQLite.
 *
 * Rule: the first account that signs in on this device "owns" its data
 * (settings.sync_user_id). Signing in with a different account is refused:
 * two people's ledgers are never silently mixed. The only ways out are signing
 * back in as the owner, or explicitly erasing this phone's data.
 */
import { sql } from 'drizzle-orm';
import { emitChange } from '../db/events';
import { getSelfPersonId, getSetting, setSetting } from '../db/repo/common';
import { getPerson } from '../db/repo/people';
import { OWN_PHOTO_KEY } from '../db/repo/sceneChoice';
import { seed } from '../db/seed';
import type { AppDB } from '../db/types';
import { uuidv7 } from '../lib/id';
import { SYNC_KEYS } from './protocol';
import { remapPerson } from './remap';

/** Email of the owning account, kept only to explain a refusal ("belongs to a…@…"). */
export const ACCOUNT_EMAIL_KEY = 'sync_user_email';

export type AccountCheck =
  | { ok: true; firstSignIn: boolean }
  | { ok: false; blocked: true; boundUserId: string; boundEmail: string | null };

export function checkAccount(db: AppDB, userId: string): AccountCheck {
  const bound = getSetting(db, SYNC_KEYS.userId);
  if (!bound) return { ok: true, firstSignIn: true };
  if (bound === userId) return { ok: true, firstSignIn: false };
  return { ok: false, blocked: true, boundUserId: bound, boundEmail: getSetting(db, ACCOUNT_EMAIL_KEY) ?? null };
}

/** Claim this device's data for `userId`. Refuses (returns false) if another account owns it. */
export function bindAccount(db: AppDB, userId: string, email: string | null): boolean {
  const check = checkAccount(db, userId);
  if (!check.ok) return false;
  setSetting(db, SYNC_KEYS.userId, userId);
  if (email) setSetting(db, ACCOUNT_EMAIL_KEY, email);
  return true;
}

/** "a…@gmail.com": enough to recognise your own address, not enough to leak it. */
export function maskEmail(email: string | null | undefined): string {
  if (!email) return 'another account';
  const at = email.indexOf('@');
  if (at <= 0) return 'another account';
  return `${email[0]}…${email.slice(at)}`;
}

/**
 * Data tables, children before parents, so the deletes never trip a foreign key.
 * `settings` and system categories are handled separately; `people` keeps the self row.
 */
const DATA_TABLES_IN_DELETE_ORDER = [
  'expense_payers',
  'expense_splits',
  'expenses',
  'settlements',
  'incomes',
  'drafts',
  'rules',
  'budgets',
  'messages',
  'expense_orders',
  'recurring_rules',
  'group_members',
  'groups',
  'activity_log',
  'fx_rates',
] as const;

/** Device-local settings that describe the erased data (everything else, like base currency, stays). */
const SETTINGS_TO_CLEAR = [...Object.values(SYNC_KEYS), ACCOUNT_EMAIL_KEY, 'last_group_id', OWN_PHOTO_KEY];

/**
 * Wipe every ledger row on this phone and start fresh, so a different account
 * can sign in. Irreversible: the UI must get a typed confirmation first, and goes through
 * erasePhone (erase.ts), which deletes the photos too.
 *
 * The self person keeps its id (the running app caches it), but its profile and
 * sync identity are reset so the next sign-in registers it as a brand-new person.
 */
export function eraseLocalDataAndReset(db: AppDB): void {
  const me = getSelfPersonId(db);
  db.transaction((tx) => {
    for (const table of DATA_TABLES_IN_DELETE_ORDER) tx.run(sql.raw(`DELETE FROM ${table}`));
    tx.run(sql`DELETE FROM categories WHERE is_system = 0`);
    tx.run(sql`DELETE FROM people WHERE id <> ${me}`);
    tx.run(
      sql`UPDATE people SET display_name = 'You', phone = NULL, email = NULL, upi_vpa = NULL, user_id = NULL,
          deleted_at = NULL, rev = 1, dirty = 1, server_seq = NULL,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ${me}`,
    );
    for (const key of SETTINGS_TO_CLEAR) tx.run(sql`DELETE FROM settings WHERE key = ${key}`);
    tx.run(sql`DELETE FROM settings WHERE key LIKE 'trip_checklist:%'`);
    tx.run(sql`DELETE FROM settings WHERE key LIKE 'chat_%'`); // read marks, blocked people, reports
    tx.run(sql`DELETE FROM settings WHERE key LIKE 'sort:%'`);
  });
  seed(db); // restores any system category; self person and base currency already exist
  emitChange('people', 'groups', 'expenses', 'settlements', 'incomes', 'drafts', 'rules', 'budgets', 'messages', 'expense_orders', 'recurring', 'categories', 'settings');
}

/** Every synced table: after detaching, all of it is "not uploaded yet" again. */
const SYNCED_TABLES = ['people', 'groups', 'group_members', 'categories', 'recurring_rules', 'expenses', 'settlements', 'incomes', 'rules', 'budgets', 'activity_log', 'messages', 'expense_orders'] as const;

/**
 * The server account was deleted: keep this phone's ledger as a plain local copy that belongs to no
 * account. The user gets a fresh person id, because in groups shared with friends the old one stays
 * behind on the server as a name. Signing in later (any account) uploads this copy as new data.
 */
export function detachAccount(db: AppDB): void {
  const oldId = getSelfPersonId(db);
  const old = getPerson(db, oldId);
  const newId = uuidv7();
  db.transaction((tx) => {
    remapPerson(tx, oldId, newId);
    tx.run(sql`UPDATE people SET display_name = ${old?.displayName ?? 'You'}, user_id = NULL, rev = 1, created_by = ${newId},
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ${newId}`);
    for (const table of SYNCED_TABLES) {
      const own = table === 'categories' ? ' WHERE is_system = 0 AND external = 0' : table === 'activity_log' ? '' : ' WHERE rev > 0';
      tx.run(sql.raw(`UPDATE ${table} SET dirty = 1, server_seq = NULL${own}`));
    }
    for (const key of [...Object.values(SYNC_KEYS), ACCOUNT_EMAIL_KEY]) tx.run(sql`DELETE FROM settings WHERE key = ${key}`);
  });
  emitChange('people', 'groups', 'expenses', 'settlements', 'incomes', 'rules', 'budgets', 'messages', 'expense_orders', 'recurring', 'categories', 'settings');
}
