/**
 * Apply a parsed CSV import (domain/importCsv.ts) to the local ledger.
 *
 * - One name in the file is "you" (the device's self person); every other name becomes a
 *   member of its group (matched by display name within that group, created if missing).
 * - Groups are matched by name among live, non-direct groups; missing ones are created as trips.
 * - Duplicates are skipped, never merged: a row identical to another row of the file, or to a
 *   live expense already in that group (same date, description, amount, payers and split), is
 *   counted and left out. An expense since marked as a deposit still counts as already there. Importing the same file twice therefore adds nothing the second time.
 */
import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { guessCategory } from '../../domain/categorize';
import { expenseKey, normalizeName, personKey, type ImportParse, type ImportRow } from '../../domain/importCsv';
import { computeSplits } from '../../domain/splits';
import { listCategories } from './categories';
import { getSelfPersonId } from './common';
import { saveExpense } from './expenses';
import { addMembers, createGroup, listGroupMembers } from './groups';
import { DEFAULT_CATEGORY_ID } from '../seed';
import { recordSettlement } from './settlements';
import { expensePayers, expenseSplits, expenses, groups, people, settlements } from '../schema';
import type { AppDB } from '../types';

export interface ImportPlanRow {
  row: ImportRow;
  status: 'new' | 'duplicate_in_file' | 'already_imported' | 'invalid';
  reason?: string;
  categoryId: string;
}

export interface ImportPlan {
  rows: ImportPlanRow[];
  /** Group name → existing group id (absent = will be created). */
  existingGroups: Map<string, string>;
  /** Names that will be created as new people, per group name ('' = personal). */
  newPeople: Map<string, string[]>;
  counts: { new: number; duplicates: number; invalid: number };
}

const lower = (s: string) => normalizeName(s).toLowerCase();

function findGroup(db: AppDB, name: string): string | null {
  const row = db
    .select({ id: groups.id })
    .from(groups)
    .where(and(isNull(groups.deletedAt), ne(groups.type, 'direct'), sql`lower(trim(${groups.name})) = ${lower(name)}`))
    .get();
  return row?.id ?? null;
}

function resolveCategory(db: AppDB, row: ImportRow): string {
  const cats = listCategories(db, 'expense');
  const want = lower(row.category);
  if (want) {
    const hit =
      cats.find((c) => c.id.toLowerCase() === want) ??
      cats.find((c) => c.name.toLowerCase() === want) ??
      cats.find((c) => c.name.toLowerCase().startsWith(want) || want.startsWith(c.name.toLowerCase().split(/[ &]/)[0]));
    if (hit) return hit.id;
  }
  return guessCategory(`${row.description} ${row.category}`) ?? DEFAULT_CATEGORY_ID;
}

/** Concrete split amounts by (lower-case) name, computed exactly like saveExpense would. */
function concreteSplit(row: ImportRow, idOf: (name: string) => string): { name: string; amountMinor: number }[] | null {
  if (row.splitMode === 'exact') return row.split.map((s) => ({ name: s.name, amountMinor: s.amountMinor as number }));
  const ids = row.split.map((s) => idOf(s.name));
  const r = computeSplits(row.amountMinor, 'equal', ids.map((personId) => ({ personId })));
  if (!r.ok) return null;
  const byId = new Map(r.value.map((c) => [c.personId, c.amountMinor]));
  return row.split.map((s) => ({ name: s.name, amountMinor: byId.get(idOf(s.name)) ?? 0 }));
}

/** Keys of live expenses already in a group, named the way the file names people. */
function existingKeys(db: AppDB, groupId: string, groupName: string, meId: string, meName: string): Set<string> {
  const exp = db
    .select({ id: expenses.id, spentOn: expenses.spentOn, description: expenses.description, amountMinor: expenses.amountMinor, currency: expenses.currency })
    .from(expenses)
    .where(and(eq(expenses.groupId, groupId), isNull(expenses.deletedAt)))
    .all();
  const ids = exp.map((e) => e.id);
  const names = new Map(db.select({ id: people.id, n: people.displayName }).from(people).all().map((p) => [p.id, p.id === meId ? meName : p.n]));
  const pay = new Map<string, { name: string; amountMinor: number }[]>();
  const spl = new Map<string, { name: string; amountMinor: number }[]>();
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    for (const p of db.select().from(expensePayers).where(inArray(expensePayers.expenseId, chunk)).all())
      (pay.get(p.expenseId) ?? pay.set(p.expenseId, []).get(p.expenseId)!).push({ name: names.get(p.personId) ?? p.personId, amountMinor: p.amountMinor });
    for (const s of db.select().from(expenseSplits).where(inArray(expenseSplits.expenseId, chunk)).all())
      (spl.get(s.expenseId) ?? spl.set(s.expenseId, []).get(s.expenseId)!).push({ name: names.get(s.personId) ?? s.personId, amountMinor: s.amountMinor });
  }
  const keys = new Set(
    exp.map((e) =>
      expenseKey({ group: groupName, date: e.spentOn, description: e.description, amountMinor: e.amountMinor, currency: e.currency, payers: pay.get(e.id) ?? [], split: spl.get(e.id) ?? [] }),
    ),
  );
  // Deposits, keyed like the expense they were (or would have been) entered as.
  const deposits = new Map<string, (typeof settlements.$inferSelect)[]>();
  for (const s of db
    .select()
    .from(settlements)
    .where(and(eq(settlements.groupId, groupId), eq(settlements.kind, 'deposit'), isNull(settlements.deletedAt)))
    .all())
    (deposits.get(s.sourceExpenseId ?? s.id) ?? deposits.set(s.sourceExpenseId ?? s.id, []).get(s.sourceExpenseId ?? s.id)!).push(s);
  const total = (rows: (typeof settlements.$inferSelect)[], side: 'fromPersonId' | 'toPersonId') => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r[side], (m.get(r[side]) ?? 0) + r.amountMinor);
    return [...m].map(([id, amountMinor]) => ({ name: names.get(id) ?? id, amountMinor }));
  };
  for (const rows of deposits.values())
    keys.add(
      expenseKey({
        group: groupName,
        date: rows[0].settledOn,
        description: rows[0].note ?? '',
        amountMinor: rows.reduce((a, r) => a + r.amountMinor, 0),
        currency: rows[0].currency,
        payers: total(rows, 'fromPersonId'),
        split: total(rows, 'toPersonId'),
      }),
    );
  return keys;
}

/**
 * Work out what an import would do, without writing anything. `meName` is the name in the file
 * that means "you" (null if you're not in the file).
 */
export function planImport(db: AppDB, parsed: ImportParse, meName: string | null): ImportPlan {
  const meId = getSelfPersonId(db);
  const me = meName ? personKey(meName) : null;
  const existingGroups = new Map<string, string>();
  const membersByGroup = new Map<string, Map<string, string>>(); // group lower → name lower → person id
  const newPeople = new Map<string, string[]>();
  const keysByGroup = new Map<string, Set<string>>();
  const seenInFile = new Set<string>();
  const plan: ImportPlanRow[] = [];

  for (const g of parsed.groups) {
    const id = findGroup(db, g);
    if (!id) continue;
    existingGroups.set(g, id);
    membersByGroup.set(lower(g), new Map(listGroupMembers(db, id).map((p) => [p.id === meId ? '\u0000me' : personKey(p.displayName), p.id])));
    keysByGroup.set(lower(g), existingKeys(db, id, g, meId, meName ?? '\u0000me'));
  }

  for (const row of parsed.rows) {
    const categoryId = resolveCategory(db, row);
    const names = [...row.payers.map((p) => p.name), ...row.split.map((s) => s.name)];
    if (!row.group && names.some((n) => personKey(n) !== me)) {
      plan.push({ row, status: 'invalid', reason: 'a personal expense (no group) can only involve you', categoryId });
      continue;
    }
    // Stable stand-in ids so equal splits round exactly as they will on save.
    const members = membersByGroup.get(lower(row.group));
    const idOf = (name: string) => (personKey(name) === me ? meId : (members?.get(personKey(name)) ?? `new:${personKey(name)}`));
    const split = concreteSplit(row, idOf);
    if (!split) {
      plan.push({ row, status: 'invalid', reason: 'could not split the amount', categoryId });
      continue;
    }
    // Discounts are stored negative, so key them that way too.
    const signed = <X extends { amountMinor: number }>(x: X): X => (row.type === 'discount' && x.amountMinor ? { ...x, amountMinor: -x.amountMinor } : x);
    const key = expenseKey({ group: row.group, date: row.date, description: row.description, amountMinor: signed(row).amountMinor, currency: row.currency, payers: row.payers.map(signed), split: split.map(signed) });
    if (seenInFile.has(key)) {
      plan.push({ row, status: 'duplicate_in_file', categoryId });
      continue;
    }
    seenInFile.add(key);
    if (keysByGroup.get(lower(row.group))?.has(key)) {
      plan.push({ row, status: 'already_imported', categoryId });
      continue;
    }
    plan.push({ row, status: 'new', categoryId });
    for (const n of names) {
      if (personKey(n) === me || members?.has(personKey(n))) continue;
      const list = newPeople.get(row.group) ?? [];
      if (!list.some((x) => personKey(x) === personKey(n))) list.push(n);
      newPeople.set(row.group, list);
    }
  }

  return {
    rows: plan,
    existingGroups,
    newPeople,
    counts: {
      new: plan.filter((p) => p.status === 'new').length,
      duplicates: plan.filter((p) => p.status === 'duplicate_in_file' || p.status === 'already_imported').length,
      invalid: plan.filter((p) => p.status === 'invalid').length + parsed.errors.length,
    },
  };
}

export interface ImportResult {
  imported: number;
  duplicates: number;
  skippedInvalid: number;
  failed: { line: number; message: string }[];
  /** Group id per group name touched by the import. */
  groupIds: Map<string, string>;
}

/** Apply the plan: create groups/people as needed, then save every 'new' row. */
export function applyImport(db: AppDB, parsed: ImportParse, meName: string | null): ImportResult {
  const plan = planImport(db, parsed, meName);
  const meId = getSelfPersonId(db);
  const me = meName ? personKey(meName) : null;
  const result: ImportResult = { imported: 0, duplicates: plan.counts.duplicates, skippedInvalid: plan.counts.invalid, failed: [], groupIds: new Map(plan.existingGroups) };

  // Groups and members first, so every row can resolve names to people.
  const needed = new Set(plan.rows.filter((p) => p.status === 'new' && p.row.group).map((p) => p.row.group));
  for (const g of needed) {
    const newNames = plan.newPeople.get(g) ?? [];
    const existing = result.groupIds.get(g);
    if (existing) {
      if (newNames.length) addMembers(db, existing, newNames.map((displayName) => ({ displayName })));
    } else {
      const dates = plan.rows.filter((p) => p.row.group === g).map((p) => p.row.date).sort();
      result.groupIds.set(
        g,
        createGroup(db, { name: g, type: 'trip', newMembers: newNames.map((displayName) => ({ displayName })), startOn: dates[0] ?? null, endOn: dates[dates.length - 1] ?? null }),
      );
    }
  }

  const idsByGroup = new Map<string, Map<string, string>>();
  const idFor = (group: string, name: string): string => {
    if (personKey(name) === me) return meId;
    let m = idsByGroup.get(group);
    if (!m) {
      m = new Map(listGroupMembers(db, result.groupIds.get(group)!).filter((p) => p.id !== meId).map((p) => [personKey(p.displayName), p.id]));
      idsByGroup.set(group, m);
    }
    return m.get(personKey(name))!;
  };

  for (const p of plan.rows) {
    if (p.status !== 'new') continue;
    const { row } = p;
    const groupId = row.group ? result.groupIds.get(row.group)! : null;
    if (row.type === 'deposit') {
      recordSettlement(db, {
        groupId: groupId!,
        fromPersonId: idFor(row.group, row.payers[0].name),
        toPersonId: idFor(row.group, row.split[0].name),
        amountMinor: row.amountMinor,
        currency: row.currency,
        method: 'other',
        settledOn: row.date,
        settledTime: row.time,
        note: row.description,
        kind: 'deposit',
      });
      result.imported++;
      continue;
    }
    const res = saveExpense(db, {
      groupId,
      description: row.description,
      categoryId: p.categoryId,
      currency: row.currency,
      amountMinor: row.amountMinor,
      discount: row.type === 'discount',
      spentOn: row.date,
      spentTime: row.time,
      payers: row.payers.map((x) => ({ personId: groupId ? idFor(row.group, x.name) : meId, amountMinor: x.amountMinor })),
      splitType: groupId ? row.splitMode : 'equal',
      splitInputs: groupId
        ? row.split.map((s) => ({ personId: idFor(row.group, s.name), value: row.splitMode === 'exact' ? (s.amountMinor as number) : undefined }))
        : [{ personId: meId }],
    });
    if (res.ok) result.imported++;
    else result.failed.push({ line: row.line, message: `couldn't save (${res.error.code})` });
  }
  return result;
}
