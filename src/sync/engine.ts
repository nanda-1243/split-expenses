/**
 * The sync engine: one `syncOnce()` = register (first time) -> push dirty rows -> pull since cursor.
 * Pure TypeScript over Drizzle + a SyncTransport, so the same code runs in the app (expo-sqlite +
 * Supabase) and in tests (better-sqlite3 + FakeTransport / real Postgres).
 *
 * Invariants (docs/07-sync-protocol.md):
 *  - dirty is cleared only if the row's rev is still the one that was pushed;
 *  - a pulled row overwrites the local one unless the local row is dirty AND strictly newer by
 *    (rev, updated_at); ties go to the server;
 *  - one SQLite transaction per pulled page: aliases first, then rows in dependency order, then cursor;
 *  - rows referencing something not (yet) visible locally get rev-0 placeholders that any real
 *    version overwrites, so foreign keys never block a pull.
 */
import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { categories, expensePayers, expenseSplits, expenses, groupMembers, groups, people } from '../db/schema';
import type { AppDB } from '../db/types';
import { getSetting, setSetting, type DbOrTx } from '../db/repo/common';
import { emitChange } from '../db/events';
import { RECEIPT_PREFIX, TABLES, docChildrenFromWire, expenseToDoc, fromWire, toWire, tsMs } from './mapping';
import { ensurePerson, remapPerson } from './remap';
import { ROW_TABLES, SYNC_KEYS, type ExpenseDoc, type PullChange, type PushChanges, type Row, type RowTable, type SyncHooks, type SyncTable, type SyncTransport } from './protocol';

export interface SyncEngineOptions {
  db: AppDB;
  transport: SyncTransport;
  /** The signed-in account (auth.uid()). Guards against mixing two accounts' data on one device. */
  userId: string;
  hooks?: SyncHooks;
  /** Pull page size (max_rows). Default 500. */
  pageSize?: number;
  /** Push items per RPC. Default 200. */
  batchSize?: number;
  /** Change notification after a pull applied rows. Default: emitChange. */
  emit?: (tables: string[]) => void;
  now?: () => string;
}

export interface SyncReport {
  pushed: number;
  stale: number;
  rejected: number;
  /** "table:id: message" for each rejected item (first few). */
  rejectedErrors: string[];
  pulled: number;
  registered: boolean;
  remappedSelf: boolean;
}

export class AccountMismatchError extends Error {
  constructor(
    readonly deviceUserId: string,
    readonly signedInUserId: string,
  ) {
    super('This device holds another account’s data. Sign in with that account, or erase local data first.');
    this.name = 'AccountMismatchError';
  }
}

/** Apply order inside a page: referenced tables before referencing ones. */
const APPLY_ORDER: SyncTable[] = ['people', 'groups', 'group_members', 'categories', 'recurring_rules', 'expenses', 'settlements', 'incomes', 'rules', 'budgets', 'activity_log', 'messages', 'expense_orders'];
const PLACEHOLDER_TS = '1970-01-01T00:00:00.000Z';
/** Engine-private: `${userId}:${selfPersonId}` once sync_register succeeded for that pair. */
export const REGISTERED_KEY = 'sync_registered';

type AnyRow = Record<string, unknown>;

function col(table: SQLiteTable, key: string): SQLiteColumn {
  return (getTableColumns(table) as Record<string, SQLiteColumn>)[key];
}
const hasRev = (t: SyncTable) => t !== 'activity_log';

// Drizzle's builders are generic over the concrete table; the engine works table-agnostically,
// so these thin helpers erase the table type in one place.
const selectById = (db: DbOrTx, table: SQLiteTable, id: string): AnyRow | undefined =>
  (db as any).select().from(table).where(eq(col(table, 'id'), id)).get();
const upsert = (db: DbOrTx, table: SQLiteTable, values: AnyRow) =>
  (db as any).insert(table).values(values).onConflictDoUpdate({ target: col(table, 'id'), set: values }).run();
const insertIgnore = (db: DbOrTx, table: SQLiteTable, values: AnyRow) => (db as any).insert(table).values(values).onConflictDoNothing().run();
const selectDirty = (db: DbOrTx, table: SQLiteTable): AnyRow[] => (db as any).select().from(table).where(eq(col(table, 'dirty'), 1)).all();

/** Is the local row strictly newer than the incoming wire row? */
function localWins(local: AnyRow, wire: AnyRow): boolean {
  const lr = Number(local.rev ?? 0);
  const wr = Number(wire.rev ?? 0);
  if (lr !== wr) return lr > wr;
  return tsMs(local.updatedAt) > tsMs(wire.updated_at);
}

type PushItem = { table: RowTable; row: Row; rev: number | null } | { table: 'expenses'; doc: ExpenseDoc; rev: number };

export function createSyncEngine(opts: SyncEngineOptions) {
  const { db, transport, userId } = opts;
  const pageSize = opts.pageSize ?? 500;
  const batchSize = opts.batchSize ?? 200;
  const emit = opts.emit ?? ((tables: string[]) => emitChange(...tables));
  const now = opts.now ?? (() => new Date().toISOString());

  // ---------------------------------------------------------------- register
  async function ensureRegistered(report: SyncReport) {
    // Account guard: the UI binds sync_user_id at sign-in; a direct caller (tests) binds it here.
    const owner = getSetting(db, SYNC_KEYS.userId);
    if (owner && owner !== userId) throw new AccountMismatchError(owner, userId);
    if (!owner) setSetting(db, SYNC_KEYS.userId, userId);
    const selfId = getSetting(db, 'self_person_id');
    if (!selfId) throw new Error('Database not seeded: missing self_person_id');
    // Registered = this account + this self person. Erasing local data or a new account re-registers.
    if (getSetting(db, REGISTERED_KEY) === `${userId}:${selfId}`) return;
    const self = selectById(db, people, selfId);
    if (!self) throw new Error('Self person row missing');
    const res = await transport.register(toWire('people', self));
    db.transaction((tx) => {
      let canonical = selfId;
      if (res.remapped && res.person_id !== selfId) {
        remapPerson(tx, selfId, res.person_id);
        canonical = res.person_id;
        report.remappedSelf = true;
      }
      setSetting(tx, REGISTERED_KEY, `${userId}:${canonical}`);
    });
    report.registered = true;
  }

  // ---------------------------------------------------------------- push
  function collectPush(): PushItem[] {
    const items: PushItem[] = [];
    for (const t of ROW_TABLES) {
      const table = TABLES[t].table;
      for (const r of selectDirty(db, table)) {
        // System categories are seeded identically everywhere; others' categories are read-only.
        if (t === 'categories' && (r.isSystem || r.external)) continue;
        items.push({ table: t, row: toWire(t, r), rev: hasRev(t) ? Number(r.rev) : null });
      }
    }
    for (const e of selectDirty(db, expenses)) {
      const id = String(e.id);
      const payers = db.select().from(expensePayers).where(eq(expensePayers.expenseId, id)).all();
      const splits = db.select().from(expenseSplits).where(eq(expenseSplits.expenseId, id)).all();
      items.push({ table: 'expenses', doc: expenseToDoc({ expense: e, payers, splits }), rev: Number(e.rev) });
    }
    return items;
  }

  async function push(report: SyncReport) {
    const items = collectPush();
    const touchedGroups = new Set<string>();
    for (let i = 0; i < items.length; i += batchSize) {
      const chunk = items.slice(i, i + batchSize);
      const changes: PushChanges = { rows: {}, expenses: [] };
      const sent = new Map<string, PushItem>();
      for (const it of chunk) {
        sent.set(`${it.table}:${it.table === 'expenses' ? it.doc.expense.id : it.row.id}`, it);
        if (it.table === 'expenses') changes.expenses.push(it.doc);
        else (changes.rows[it.table] ??= []).push(it.row);
      }
      const { results } = await transport.push(changes);
      db.transaction((tx) => {
        for (const r of results) {
          const it = sent.get(`${r.table}:${r.id}`);
          if (!it) continue;
          if (r.status === 'rejected') {
            report.rejected++;
            if (report.rejectedErrors.length < 5) report.rejectedErrors.push(`${r.table}:${r.id}: ${r.error ?? 'rejected'}`);
            // Refused edit of a row the server already has (e.g. renaming a co-member who has
            // an account): remember it and re-pull from just before the server's copy, which
            // then replaces the refused edit instead of retrying it forever. A refused NEW row
            // stays dirty and is retried (it may succeed once its parent is accepted).
            const local = selectById(tx, TABLES[r.table].table, r.id);
            const knownSeq = Number(local?.serverSeq ?? 0);
            if (it.rev !== null && knownSeq > 0) {
              refused.set(`${r.table}:${r.id}`, it.rev);
              const cursor = Number(getSetting(tx, SYNC_KEYS.cursor) ?? 0);
              if (knownSeq <= cursor) setSetting(tx, SYNC_KEYS.cursor, String(knownSeq - 1));
            }
            continue;
          }
          if (r.status === 'stale') report.stale++;
          else {
            report.pushed++;
            // What friends are told about: activity entries and chat messages.
            if ((r.table === 'activity_log' || r.table === 'messages') && it.table === r.table && typeof it.row.group_id === 'string') touchedGroups.add(it.row.group_id);
          }
          const table = TABLES[r.table].table;
          const conds = [eq(col(table, 'id'), r.id)];
          // An edit made while this push was in flight bumped rev: leave that row dirty.
          if (it.rev !== null) conds.push(eq(col(table, 'rev'), it.rev));
          tx.update(table)
            .set({ dirty: 0, serverSeq: r.server_seq ?? null } as never)
            .where(and(...conds))
            .run();
          // The server kept a newer copy: make sure the next pull fetches it even if the cursor
          // already moved past (rows are re-applied idempotently).
          if (r.status === 'stale' && typeof r.server_seq === 'number') {
            const cursor = Number(getSetting(tx, SYNC_KEYS.cursor) ?? 0);
            if (r.server_seq <= cursor) setSetting(tx, SYNC_KEYS.cursor, String(Math.max(0, r.server_seq - 1)));
          }
        }
      });
    }
    if (opts.hooks?.afterPush) await opts.hooks.afterPush([...touchedGroups]);
  }

  // ---------------------------------------------------------------- pull
  /** Rows the server refused in this run, by `table:id` -> the rev that was refused. */
  const refused = new Map<string, number>();
  /** A refused local edit (same rev as refused) gives way to the server's copy. */
  function takeServerAfterRefusal(t: SyncTable, local: AnyRow): boolean {
    const key = `${t}:${String(local.id)}`;
    const rev = refused.get(key);
    if (rev === undefined || rev !== Number(local.rev)) return false;
    refused.delete(key);
    return true;
  }

  function placeholderGroup(tx: DbOrTx, id: string | null | undefined) {
    if (!id || selectById(tx, groups, id)) return;
    tx.insert(groups).values({ id, name: 'Shared group', type: 'other', rev: 0, dirty: 0, updatedAt: PLACEHOLDER_TS }).run();
  }
  function placeholderCategory(tx: DbOrTx, id: string | null | undefined, kind: 'expense' | 'income') {
    if (!id || selectById(tx, categories, id)) return;
    tx.insert(categories)
      .values({ id, name: kind === 'income' ? 'Other income' : 'Other', icon: kind === 'income' ? '💰' : '📦', color: '#64748B', kind, external: true, rev: 0, dirty: 0, updatedAt: PLACEHOLDER_TS })
      .run();
  }
  function placeholderPerson(tx: DbOrTx, id: unknown) {
    if (typeof id === 'string' && id) ensurePerson(tx, id);
  }

  /** Make every local foreign key of `values` resolvable before writing it. */
  function ensureRefs(tx: DbOrTx, t: SyncTable, v: AnyRow) {
    switch (t) {
      case 'group_members':
        placeholderGroup(tx, v.groupId as string);
        placeholderPerson(tx, v.personId);
        break;
      case 'expenses':
        placeholderGroup(tx, v.groupId as string | null);
        placeholderCategory(tx, v.categoryId as string, 'expense');
        break;
      case 'settlements':
        placeholderGroup(tx, v.groupId as string | null);
        placeholderPerson(tx, v.fromPersonId);
        placeholderPerson(tx, v.toPersonId);
        break;
      case 'incomes':
        placeholderCategory(tx, v.categoryId as string, 'income');
        break;
      case 'messages':
        placeholderPerson(tx, v.authorPersonId); // expense_id / group_id are soft references
        break;
    }
  }

  function applyRow(tx: DbOrTx, t: RowTable, wire: Row, seq: number): boolean {
    const table = TABLES[t].table;
    const local = selectById(tx, table, wire.id);
    if (t === 'activity_log') {
      // Append-only: insert if new; acknowledge our own entries.
      const v = { ...fromWire(t, wire), dirty: 0, serverSeq: seq };
      if (local) tx.update(table).set({ dirty: 0, serverSeq: seq } as never).where(eq(col(table, 'id'), wire.id)).run();
      else insertIgnore(tx, table, v);
      return true;
    }
    if (local && Number(local.dirty) === 1 && localWins(local, wire) && !takeServerAfterRefusal(t, local)) return false;
    const values: AnyRow = { ...fromWire(t, wire), dirty: 0, serverSeq: seq };
    if (t === 'categories') {
      const owner = wire.owner_user_id;
      values.external = !wire.is_system && typeof owner === 'string' && owner !== userId;
    }
    ensureRefs(tx, t, values);
    upsert(tx, table, values);
    return true;
  }

  function applyExpense(tx: DbOrTx, doc: ExpenseDoc, seq: number): boolean {
    const wire = doc.expense;
    const local = selectById(tx, expenses, wire.id);
    if (local && Number(local.dirty) === 1 && localWins(local, wire) && !takeServerAfterRefusal('expenses', local)) return false;
    const values: AnyRow = { ...fromWire('expenses', wire), dirty: 0, serverSeq: seq };
    // A receipt still waiting to upload lives only on this phone: don't let a server copy
    // without one erase the pointer to the local file.
    const localUri = local?.receiptUri;
    if (values.receiptUri == null && typeof localUri === 'string' && !localUri.startsWith(RECEIPT_PREFIX)) values.receiptUri = localUri;
    ensureRefs(tx, 'expenses', values);
    upsert(tx, expenses, values);
    const { payers, splits } = docChildrenFromWire(doc);
    tx.delete(expensePayers).where(eq(expensePayers.expenseId, wire.id)).run();
    tx.delete(expenseSplits).where(eq(expenseSplits.expenseId, wire.id)).run();
    for (const p of payers) {
      placeholderPerson(tx, p.personId);
      tx.insert(expensePayers).values(p).run();
    }
    for (const s of splits) {
      placeholderPerson(tx, s.personId);
      tx.insert(expenseSplits).values(s).run();
    }
    return true;
  }

  /**
   * Rows written before this account could see them carry server_seq values below our cursor, so
   * a cursor-only pull would never deliver them. That happens exactly when our identity or our
   * memberships change: a claimed invite or second-device merge (our self person is remapped),
   * or someone adds our person to a group that already has history. Those events are rare, so
   * the engine answers them with one full re-pull from 0 (idempotent; dirty local rows still win
   * by LWW) instead of needing per-group backfill on the server.
   */
  function gainsAccess(tx: DbOrTx, c: PullChange, selfId: string): boolean {
    if (c.table !== 'group_members' || c.row.deleted_at) return false;
    if (c.row.person_id !== selfId) return false;
    const local = selectById(tx, groupMembers, c.row.id);
    return !local || !!local.deletedAt;
  }

  async function pullPages(report: SyncReport, affected: Set<string>): Promise<boolean> {
    let needsFull = false;
    for (let guard = 0; guard < 100_000; guard++) {
      const cursor = Number(getSetting(db, SYNC_KEYS.cursor) ?? 0);
      const page = await transport.pull(cursor, pageSize);
      const ordered = [...page.changes].sort(
        (a, b) => APPLY_ORDER.indexOf(a.table) - APPLY_ORDER.indexOf(b.table) || a.server_seq - b.server_seq,
      );
      db.transaction((tx) => {
        for (const a of page.aliases ?? []) {
          if (a.old_id === getSetting(tx, 'self_person_id')) needsFull = true;
          remapPerson(tx, a.old_id, a.new_id);
          affected.add('people');
        }
        const selfId = getSetting(tx, 'self_person_id') ?? '';
        for (const c of ordered as PullChange[]) {
          if (gainsAccess(tx, c, selfId)) needsFull = true;
          const applied = c.table === 'expenses' ? applyExpense(tx, c.doc, c.server_seq) : applyRow(tx, c.table, c.row, c.server_seq);
          if (applied) {
            report.pulled++;
            affected.add(c.table);
          }
        }
        setSetting(tx, SYNC_KEYS.cursor, String(Math.max(cursor, Number(page.next_cursor) || 0)));
      });
      if (!page.has_more) break;
      if (Number(page.next_cursor) <= cursor) throw new Error('Sync pull made no progress (server cursor did not advance)');
    }
    return needsFull;
  }

  async function pull(report: SyncReport) {
    const affected = new Set<string>();
    if (report.remappedSelf) setSetting(db, SYNC_KEYS.cursor, '0');
    if (await pullPages(report, affected)) {
      setSetting(db, SYNC_KEYS.cursor, '0');
      await pullPages(report, affected);
    }
    if (affected.size) emit([...affected]);
  }

  // ---------------------------------------------------------------- public
  async function syncOnce(): Promise<SyncReport> {
    const report: SyncReport = { pushed: 0, stale: 0, rejected: 0, rejectedErrors: [], pulled: 0, registered: false, remappedSelf: false };
    await ensureRegistered(report);
    await push(report);
    await pull(report);
    if (report.remappedSelf) emit(['people', 'settings']);
    setSetting(db, SYNC_KEYS.lastSyncedAt, now());
    return report;
  }

  return { syncOnce, pendingCount: () => pendingCount(db) };
}

/** Local changes waiting to be pushed (an expense with its payers/splits counts once). */
export function pendingCount(db: AppDB): number {
  let n = 0;
  for (const t of [...ROW_TABLES, 'expenses'] as const) {
    const table = TABLES[t].table;
    const extra = t === 'categories' ? sql` AND is_system = 0 AND external = 0` : sql``;
    const row = db.get<{ n: number }>(sql`SELECT COUNT(*) AS n FROM ${table} WHERE dirty = 1${extra}`);
    n += row?.n ?? 0;
  }
  return n;
}

export type SyncEngine = ReturnType<typeof createSyncEngine>;
