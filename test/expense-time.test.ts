import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate';
import { migrations } from '../src/db/migrations';
import { groupCsv, groupSummary } from '../src/db/queries/groupReports';
import { searchExpenses } from '../src/db/queries/search';
import { statementExpenses, statementSettlements } from '../src/db/queries/analytics';
import { expensesCsv } from '../src/db/repo/backup';
import { getSetting, setSetting } from '../src/db/repo/common';
import { changeDepositBackToExpense, markExpenseAsDeposit } from '../src/db/repo/deposits';
import { draftTime, getDraft, ingestSmsText } from '../src/db/repo/drafts';
import { getExpense, listExpenses, saveExpense, type ExpenseDraft } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers, listGroups } from '../src/db/repo/groups';
import { applyImport, planImport } from '../src/db/repo/importer';
import { createRecurring, materializeDue } from '../src/db/repo/recurring';
import { getSettlement, listSettlements, recordSettlement } from '../src/db/repo/settlements';
import * as schema from '../src/db/schema';
import { seed } from '../src/db/seed';
import type { AppDB } from '../src/db/types';
import { clockAt, formatClock, isClock, parseClock } from '../src/domain/clock';
import { parseImport } from '../src/domain/importCsv';
import { ingestCaptured } from '../src/features/autocapture/ingest';
import { ingestSmsItems } from '../src/features/smscapture/ingest';
import { makeDb } from './helpers';

function trip() {
  const { db, me } = makeDb();
  const groupId = createGroup(db, { name: 'Goa', type: 'trip', newMembers: [{ displayName: 'Asha' }] });
  const asha = listGroupMembers(db, groupId).find((m) => m.displayName === 'Asha')!.id;
  let n = 0;
  const add = (description: string, spentOn: string, spentTime?: string | null, more: Partial<ExpenseDraft> = {}) => {
    const r = saveExpense(db, {
      groupId, description, categoryId: 'cat_food', currency: 'INR', amountMinor: 10000, spentOn, spentTime,
      payers: [{ personId: me, amountMinor: 10000 }], splitType: 'equal', splitInputs: [{ personId: me }, { personId: asha }], ...more,
    });
    if (!r.ok) return r.error;
    // One a minute, so "added later" is never a tie.
    db.run(sql`UPDATE expenses SET created_at = ${new Date(Date.UTC(2026, 11, 30, 10, n++)).toISOString()} WHERE id = ${r.value.id} AND rev = 1`);
    return r.value.id;
  };
  return { db, me, asha, groupId, add: add as (...a: Parameters<typeof add>) => string };
}

describe('clock', () => {
  it('reads what people and spreadsheets write, and nothing else', () => {
    const cases: [string, string | null][] = [
      ['21:30', '21:30'], ['9:05', '09:05'], ['9:30 PM', '21:30'], ['9.30pm', '21:30'], ['12:15 am', '00:15'], ['12:15 p.m.', '12:15'], ['21:30:59', '21:30'], [' 0:00 ', '00:00'],
      ['24:00', null], ['13:00 pm', null], ['0:10 am', null], ['9', null], ['930', null], ['9:60', null], ['noon', null], ['', null],
    ];
    for (const [text, c] of cases) expect(parseClock(text), text).toBe(c);
    expect(['00:00', '12:00', '13:07', '23:59'].map(formatClock)).toEqual(['12:00 am', '12:00 pm', '1:07 pm', '11:59 pm']);
    expect(['9:05', '24:00', '', null, '21:30:00'].filter(isClock)).toEqual([]);
    expect(clockAt(new Date(2026, 11, 30, 7, 4))).toBe('07:04');
  });
});

describe('time on an expense', () => {
  it('new: stored as given; without one there is none; a wrong one is refused', () => {
    const { db, add } = trip();
    expect(getExpense(db, add('Dinner', '2026-12-28', '21:30'))).toMatchObject({ spentOn: '2026-12-28', spentTime: '21:30' });
    expect(getExpense(db, add('Lunch', '2026-12-28'))!.spentTime).toBeNull();
    expect(add('Snack', '2026-12-28', '25:00')).toEqual({ code: 'BAD_TIME' });
  });

  it('saved: day and time change on their own, and an edit that says nothing about the time keeps it', () => {
    const { db, add } = trip();
    const id = add('Dinner', '2026-12-28', '21:30');
    add('Dinner', '2026-12-01', undefined, { id });
    expect(getExpense(db, id)).toMatchObject({ spentOn: '2026-12-01', spentTime: '21:30', rev: 2 });
    add('Dinner', '2026-12-01', '20:15', { id });
    expect(getExpense(db, id)).toMatchObject({ spentOn: '2026-12-01', spentTime: '20:15' });
    add('Dinner', '2026-12-01', null, { id });
    expect(getExpense(db, id)!.spentTime).toBeNull();
    // The history keeps the version before.
    const last = db.all<{ before_json: string }>(sql`SELECT before_json FROM activity_log WHERE entity_id = ${id} ORDER BY rowid DESC LIMIT 1`)[0];
    expect(JSON.parse(last.before_json)).toMatchObject({ spentTime: '20:15' });
  });

  it('order within a day: latest time first, then the ones without a time as they were', () => {
    const { db, me, groupId, add } = trip();
    add('No time, added first', '2026-12-28');
    add('Dinner', '2026-12-28', '21:30');
    add('No time, added later', '2026-12-28');
    const gone = add('Time removed', '2026-12-28', '10:00');
    add('Breakfast', '2026-12-28', '08:05');
    add('Next day', '2026-12-29');
    add('Time removed', '2026-12-28', null, { id: gone });
    const newest = ['Next day', 'Dinner', 'Breakfast', 'Time removed', 'No time, added later', 'No time, added first'];
    expect(listExpenses(db, me, { groupId }).map((e) => e.description)).toEqual(newest);
    const all = { text: '', payerIds: [], categoryIds: [], from: null, to: null, minMinor: null, maxMinor: null };
    expect(searchExpenses(db, all).map((e) => [e.description, e.spentTime])).toEqual(listExpenses(db, me, { groupId }).map((e) => [e.description, e.spentTime]));
    const oldest = [...newest].reverse();
    expect(statementExpenses(db, me, { from: '2026-12-01', to: '2026-12-31' }).map((e) => e.description)).toEqual(oldest);
    expect(groupCsv(db, groupId).trimEnd().split('\r\n').slice(1).map((l) => l.split(',').slice(0, 2).join(' ').trim())).toEqual([
      '2026-12-28', '2026-12-28', '2026-12-28', '2026-12-28 08:05', '2026-12-28 21:30', '2026-12-29',
    ]);
    expect(expensesCsv(db)).toContain('2026-12-28,21:30,Goa,Dinner,');
    // Day totals look at the day alone.
    expect(groupSummary(db, groupId)!.dayRows).toEqual([{ spentOn: '2026-12-28', amountMinor: 50000 }, { spentOn: '2026-12-29', amountMinor: 10000 }]);
  });

  it('a deposit changed back to an expense still has its time', () => {
    const { db, me, asha, add } = trip();
    const id = add('Travel money', '2026-12-20', '18:00', { payers: [{ personId: asha, amountMinor: 10000 }], splitInputs: [{ personId: me }] });
    markExpenseAsDeposit(db, id);
    changeDepositBackToExpense(db, id);
    expect(getExpense(db, id)).toMatchObject({ spentTime: '18:00', deletedAt: null });
  });

  it('a repeating bill doesn’t copy the time of the first one', () => {
    const { db, me, groupId, asha } = trip();
    const draft = { groupId, description: 'Wifi', categoryId: 'cat_food', currency: 'INR', amountMinor: 100, payers: [{ personId: me, amountMinor: 100 }], splitType: 'equal' as const, splitInputs: [{ personId: asha }], spentTime: '21:30' };
    createRecurring(db, { template: { kind: 'expense', draft }, mode: 'auto', freq: 'monthly', startsOn: '2026-11-05' });
    materializeDue(db, '2026-12-30');
    expect(listExpenses(db, me, { groupId }).map((e) => [e.spentOn, e.spentTime])).toEqual([['2026-12-05', null], ['2026-11-05', null]]);
  });
});

describe('expenses from before times existed', () => {
  it('the update keeps every old expense as it is, without a time, and re-reads the server once', () => {
    const db = drizzle(new Database(':memory:'), { schema }) as unknown as AppDB;
    const before = migrations.filter((m) => m.version < 9);
    for (const m of before) for (const s of m.statements) db.run(sql.raw(s));
    db.run(sql.raw('PRAGMA user_version = 8'));
    const { selfPersonId } = seed(db, { selfName: 'Me' });
    db.run(sql`INSERT INTO expenses (id, description, category_id, amount_minor, currency, spent_on, rev, dirty, server_seq) VALUES ('old', 'Chai', 'cat_food', 2000, 'INR', '2026-10-02', 3, 0, 77)`);
    setSetting(db, 'sync_cursor', '900');
    expect(runMigrations(db).from).toBe(8);
    expect(getExpense(db, 'old')).toMatchObject({ spentOn: '2026-10-02', spentTime: null, rev: 3, dirty: 0, serverSeq: 77 });
    expect(listExpenses(db, selfPersonId)).toHaveLength(1);
    expect(getSetting(db, 'sync_cursor')).toBeUndefined();
  });
});

describe('a payment’s time', () => {
  it('the update from build 31 keeps every payment as it is, without a time, and re-reads the server once', () => {
    const db = drizzle(new Database(':memory:'), { schema }) as unknown as AppDB;
    for (const m of migrations.filter((x) => x.version < 11)) for (const s of m.statements) db.run(sql.raw(s));
    db.run(sql.raw('PRAGMA user_version = 10'));
    const { selfPersonId } = seed(db, { selfName: 'Me' });
    db.run(sql`INSERT INTO people (id, display_name) VALUES ('p', 'Asha')`);
    db.run(sql`INSERT INTO groups (id, name) VALUES ('g', 'Goa')`);
    db.run(sql`INSERT INTO settlements (id, group_id, from_person_id, to_person_id, amount_minor, currency, settled_on, rev, dirty, server_seq) VALUES ('old', 'g', 'p', ${selfPersonId}, 5000, 'INR', '2026-12-25', 3, 0, 77)`);
    setSetting(db, 'sync_cursor', '900');
    expect(runMigrations(db)).toEqual({ from: 10, to: 11 });
    expect(getSettlement(db, 'old')).toMatchObject({ settledOn: '2026-12-25', settledTime: null, amountMinor: 5000, rev: 3, dirty: 0, serverSeq: 77 });
    expect(getSetting(db, 'sync_cursor')).toBeUndefined();
  });

  it('is in the exported file and orders it, and in the statement’s order too', () => {
    const { db, me, groupId, asha, add } = trip();
    add('Lunch', '2026-12-28', '13:00');
    add('Tea', '2026-12-28');
    const pay = (amountMinor: number, settledTime: string | null) => recordSettlement(db, { groupId, fromPersonId: asha, toPersonId: me, amountMinor, currency: 'INR', method: 'cash', settledOn: '2026-12-28', settledTime });
    pay(300, '21:30');
    pay(200, '09:00');
    pay(100, null);
    expect(groupCsv(db, groupId).trimEnd().split('\r\n').slice(1).map((l) => l.split(',').slice(1, 6).filter(Boolean).join(' '))).toEqual([
      'expense Tea Food & Dining 100.00', 'settlement Asha paid Me Settle up 1.00', '09:00 settlement Asha paid Me Settle up 2.00', '13:00 expense Lunch Food & Dining 100.00', '21:30 settlement Asha paid Me Settle up 3.00',
    ]);
    expect(statementSettlements(db, me, { from: '2026-12-01', to: '2026-12-31' }).map((s) => s.amount_minor)).toEqual([100, 200, 300]);
  });

  it('comes along when a deposit is imported', () => {
    const { db } = makeDb();
    applyImport(db, parseImport('type,group,date,time,description,amount,paid_by,split\ndeposit,Goa,2026-12-07,9:30 PM,Advance,300,Asha,Me', 'INR'), 'Me');
    expect(listSettlements(db, listGroups(db)[0].id)).toMatchObject([{ kind: 'deposit', settledOn: '2026-12-07', settledTime: '21:30' }]);
  });
});

describe('import', () => {
  const HEAD = 'group,date,time,description,amount,paid_by,split';
  it('takes an optional time; a file without the column still works', () => {
    const { db, me } = makeDb();
    const p = parseImport(`${HEAD}\nGoa,2026-12-07,9:30 PM,Dinner,300,Me,Me;Asha\nGoa,2026-12-07,,Lunch,100,Me,Me;Asha\nGoa,2026-12-07,late,Bar,100,Me,Me;Asha`, 'INR');
    expect(p.errors).toEqual([{ line: 4, message: 'time “late” isn\'t a time (use 21:30 or 9:30 PM)' }]);
    applyImport(db, p, 'Me');
    const old = parseImport('group,date,description,amount,paid_by,split\nGoa,2026-12-08,Fuel,50,Me,Me;Asha', 'INR');
    applyImport(db, old, 'Me');
    const groupId = listGroups(db)[0].id;
    expect(listExpenses(db, me, { groupId }).map((e) => [e.description, e.spentTime])).toEqual([['Fuel', null], ['Dinner', '21:30'], ['Lunch', null]]);
  });

  it('an imported expense given a time later is still recognised when the file is imported again', () => {
    const { db, me } = makeDb();
    const file = parseImport('group,date,description,amount,paid_by,split\nGoa,2026-12-07,Dinner,300,Me,Me;Asha', 'INR');
    applyImport(db, file, 'Me');
    const e = getExpense(db, listExpenses(db, me)[0].id)!;
    saveExpense(db, { ...e, spentTime: '21:30', splitType: 'equal', splitInputs: e.splits.map((s) => ({ personId: s.personId })) });
    expect(planImport(db, file, 'Me').counts).toEqual({ new: 0, duplicates: 1, invalid: 0 });
    const timed = parseImport(`${HEAD}\nGoa,2026-12-07,20:00,Dinner,300,Me,Me;Asha`, 'INR');
    expect(planImport(db, timed, 'Me').counts).toEqual({ new: 0, duplicates: 1, invalid: 0 });
  });
});

describe('time of a detected payment', () => {
  const at = new Date(2026, 11, 28, 21, 34).getTime();
  const time = (db: AppDB, id: string) => draftTime(getDraft(db, id)!);

  it('comes from when the bank SMS or payment notification arrived', () => {
    const { db } = makeDb();
    const sms = ingestSmsItems(db, [{ sender: 'VM-HDFCBK', body: 'Rs.480.00 debited from A/c XX1234 to SWIGGY. UPI Ref 634512345678', receivedAt: at }]);
    expect(time(db, sms.ids[0])).toBe('21:34');
    const pay = ingestCaptured(db, [{ package: 'com.google.android.apps.nbu.paisa.user', title: '₹250 paid to Chai Point', text: '', bigText: '', postedAt: at + 3_600_000 }]);
    expect(time(db, pay.ids[0])).toBe('22:34');
  });

  it('is unknown for a message about an earlier day, and for pasted text', () => {
    const { db } = makeDb();
    const late = ingestSmsItems(db, [{ sender: 'VM-HDFCBK', body: 'Rs.99.00 debited from A/c XX1234 on 25-12-26 to NETFLIX. UPI Ref 634512345679', receivedAt: at }]);
    expect(getDraft(db, late.ids[0])!.occurredOn).toBe('2026-12-25');
    expect(time(db, late.ids[0])).toBeNull();
    const pasted = ingestSmsText(db, 'Rs.75.00 debited from A/c XX1234 to METRO. UPI Ref 634512345680', '2026-12-28');
    expect(time(db, pasted.ids[0])).toBeNull();
  });
});
