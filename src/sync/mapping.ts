/**
 * Local Drizzle rows <-> wire rows (protocol.ts). Wire keys are the SERVER column names.
 *
 * The local SQL column names already match the server's, with two exceptions:
 *   expenses.receipt_uri        <-> receipt_path   (only uploaded `sb://receipts/<path>` values travel)
 *   recurring_rules.template_json (text) <-> template (jsonb)
 * expense_orders.entry_ids is JSON text here and uuid[] there; on the wire both are a list.
 * expenses.spent_time and settlements.settled_time travel only when this phone knows something: null locally (no time known) is left
 * out, and the server keeps what it has; '' locally (time removed here) goes out as null.
 * Conversions: booleans 0/1 <-> true/false, JSON text <-> objects, timestamps normalised to ISO-8601 'Z'
 * with millisecond precision (Postgres returns "+00:00" and may hold microseconds).
 * Device-local columns (dirty, server_seq, external) never travel; unknown wire keys (owner_user_id,
 * server_txid…) are ignored on the way in.
 */
import { getTableColumns } from 'drizzle-orm';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { activityLog, budgets, categories, messages, expenseOrders, expensePayers, expenseSplits, expenses, groupMembers, groups, incomes, people, recurringRules, rules, settlements } from '../db/schema';
import type { ExpenseDoc, Row, RowTable, SyncTable } from './protocol';

export const RECEIPT_PREFIX = 'sb://receipts/';

interface TableSpec {
  table: SQLiteTable;
  /** local sql column name -> wire key */
  rename?: Record<string, string>;
  /** wire keys holding JSON (text locally, jsonb on the server) */
  json?: string[];
}

export const TABLES: Record<SyncTable, TableSpec> = {
  people: { table: people },
  groups: { table: groups },
  group_members: { table: groupMembers },
  categories: { table: categories },
  recurring_rules: { table: recurringRules, rename: { template_json: 'template' }, json: ['template'] },
  expenses: { table: expenses, rename: { receipt_uri: 'receipt_path' } },
  settlements: { table: settlements },
  incomes: { table: incomes },
  rules: { table: rules },
  budgets: { table: budgets },
  activity_log: { table: activityLog, json: ['before_json', 'after_json'] },
  messages: { table: messages },
  expense_orders: { table: expenseOrders, json: ['entry_ids'] },
};

/** Times of day, wire keys: see the top of this file. */
const TIMES = new Set(['spent_time', 'settled_time']);

/** Columns that exist only on this device. */
const LOCAL_ONLY = new Set(['dirty', 'server_seq', 'external']);

type AnyRow = Record<string, unknown>;

function columns(table: SQLiteTable): [string, SQLiteColumn][] {
  return Object.entries(getTableColumns(table)) as [string, SQLiteColumn][];
}

const isBool = (c: SQLiteColumn) => c.columnType === 'SQLiteBoolean';
const isInt = (c: SQLiteColumn) => c.columnType === 'SQLiteInteger';
const isReal = (c: SQLiteColumn) => c.columnType === 'SQLiteReal';
const isTimestamp = (c: SQLiteColumn) => c.name.endsWith('_at');

/** Normalise any timestamp representation to `2026-12-17T10:00:00.000Z`. Invalid input is kept as-is. */
export function normalizeTs(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? v : d.toISOString();
}

/** Millisecond epoch of an ISO timestamp (for LWW comparisons across formats). */
export function tsMs(v: unknown): number {
  const n = new Date(String(v ?? '')).getTime();
  return Number.isNaN(n) ? 0 : n;
}

function parseJson(text: unknown): unknown {
  if (text === null || text === undefined) return null;
  if (typeof text !== 'string') return text;
  try {
    return JSON.parse(text);
  } catch {
    return text; // not JSON: ship the raw string rather than losing it
  }
}

/** Local camelCase row (from `db.select()`) -> wire row. */
export function toWire(t: SyncTable, local: AnyRow): Row {
  const spec = TABLES[t];
  const out: AnyRow = {};
  for (const [key, col] of columns(spec.table)) {
    if (LOCAL_ONLY.has(col.name)) continue;
    const wireKey = spec.rename?.[col.name] ?? col.name;
    let v = local[key];
    if (v === undefined) continue;
    if (TIMES.has(wireKey)) {
      if (v === null) continue;
      v = v || null;
    }
    if (isBool(col)) v = v === null ? null : Boolean(v);
    else if (spec.json?.includes(wireKey)) v = parseJson(v);
    else if (isTimestamp(col)) v = normalizeTs(v);
    if (t === 'expenses' && wireKey === 'receipt_path') {
      // A local file is not reachable by anyone else: send null until the upload succeeds.
      v = typeof v === 'string' && v.startsWith(RECEIPT_PREFIX) ? v.slice(RECEIPT_PREFIX.length) : null;
    }
    out[wireKey] = v;
  }
  return out as Row;
}

/**
 * Wire row -> local camelCase values for insert/update. Keys absent from the wire row are left
 * out (so an older server never nulls a newer local column). Sync bookkeeping is the caller's job.
 */
export function fromWire(t: SyncTable, wire: AnyRow): AnyRow {
  const spec = TABLES[t];
  const out: AnyRow = {};
  for (const [key, col] of columns(spec.table)) {
    if (LOCAL_ONLY.has(col.name)) continue;
    const wireKey = spec.rename?.[col.name] ?? col.name;
    if (!(wireKey in wire)) continue;
    let v = wire[wireKey];
    if (v === null || v === undefined) {
      out[key] = null;
      continue;
    }
    if (spec.json?.includes(wireKey)) v = typeof v === 'string' ? v : JSON.stringify(v);
    else if (isBool(col)) v = v === true || v === 1 || v === 't' || v === 'true';
    else if (isTimestamp(col)) v = normalizeTs(v);
    else if (isInt(col) || isReal(col)) v = Number(v);
    if (t === 'expenses' && wireKey === 'receipt_path') v = `${RECEIPT_PREFIX}${String(v)}`;
    out[key] = v;
  }
  return out;
}

export interface LocalExpenseAggregate {
  expense: AnyRow;
  payers: AnyRow[];
  splits: AnyRow[];
}

export function expenseToDoc(a: LocalExpenseAggregate): ExpenseDoc {
  return {
    expense: toWire('expenses', a.expense) as ExpenseDoc['expense'],
    payers: a.payers.map((p) => ({ id: String(p.id), person_id: String(p.personId), amount_minor: Number(p.amountMinor) })),
    splits: a.splits.map((s) => ({
      id: String(s.id),
      person_id: String(s.personId),
      amount_minor: Number(s.amountMinor),
      input_value: s.inputValue === null || s.inputValue === undefined ? null : Number(s.inputValue),
    })),
  };
}

export function docChildrenFromWire(doc: ExpenseDoc) {
  const expenseId = doc.expense.id;
  return {
    payers: (doc.payers ?? []).map((p) => ({ id: p.id, expenseId, personId: p.person_id, amountMinor: Number(p.amount_minor) })),
    splits: (doc.splits ?? []).map((s) => ({
      id: s.id,
      expenseId,
      personId: s.person_id,
      amountMinor: Number(s.amount_minor),
      inputValue: s.input_value === null || s.input_value === undefined ? null : Number(s.input_value),
    })),
  };
}

/** Child tables of the expense aggregate (no sync columns of their own). */
export const EXPENSE_CHILDREN = { payers: expensePayers, splits: expenseSplits };

export function isRowTable(t: string): t is RowTable {
  return t !== 'expenses' && t in TABLES;
}
