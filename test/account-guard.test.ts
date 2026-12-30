import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createCategory } from '../src/db/repo/categories';
import { getSetting, setSetting } from '../src/db/repo/common';
import { ingestSmsText } from '../src/db/repo/drafts';
import { saveExpense } from '../src/db/repo/expenses';
import { setSortChoice } from '../src/db/repo/sortChoice';
import { saveOrder } from './support/savedOrder';
import { createGroup, listGroupMembers } from '../src/db/repo/groups';
import { saveIncome } from '../src/db/repo/incomes';
import { saveRule } from '../src/db/repo/rules';
import { recordSettlement } from '../src/db/repo/settlements';
import { DEFAULT_CATEGORIES, DEFAULT_INCOME_CATEGORIES } from '../src/db/seed';
import { bindAccount, checkAccount, eraseLocalDataAndReset, maskEmail } from '../src/sync/account';
import { SYNC_KEYS } from '../src/sync/protocol';
import { isLocalReceipt, receiptStoragePath, resizeFor, storagePathOf, toStorageUri } from '../src/features/receipts/paths';
import { makeDb } from './helpers';

const count = (db: ReturnType<typeof makeDb>['db'], table: string) => db.get<{ n: number }>(sql.raw(`SELECT COUNT(*) AS n FROM ${table}`))!.n;

describe('account guard', () => {
  it('binds the first account and refuses a different one', () => {
    const { db } = makeDb();
    expect(checkAccount(db, 'u1')).toEqual({ ok: true, firstSignIn: true });
    expect(bindAccount(db, 'u1', 'asha@example.com')).toBe(true);
    expect(checkAccount(db, 'u1')).toEqual({ ok: true, firstSignIn: false });
    expect(checkAccount(db, 'u2')).toEqual({ ok: false, blocked: true, boundUserId: 'u1', boundEmail: 'asha@example.com' });
    expect(bindAccount(db, 'u2', 'ravi@example.com')).toBe(false);
    expect(getSetting(db, SYNC_KEYS.userId)).toBe('u1');
  });

  it('masks emails', () => {
    expect(maskEmail('asha.k@example.com')).toBe('a…@example.com');
    expect(maskEmail(null)).toBe('another account');
    expect(maskEmail('nope')).toBe('another account');
  });
});

describe('eraseLocalDataAndReset', () => {
  it('wipes every ledger row, keeps the self id, reseeds system categories and lets a new account bind', () => {
    const { db, me } = makeDb();
    bindAccount(db, 'u1', 'asha@example.com');
    setSetting(db, SYNC_KEYS.cursor, '42');
    setSetting(db, 'last_group_id', 'x');
    db.run(sql`UPDATE people SET user_id = 'u1', display_name = 'Asha', upi_vpa = 'asha@okicici', dirty = 0, server_seq = 9 WHERE id = ${me}`);

    const gid = createGroup(db, { name: 'Goa', type: 'trip', newMembers: [{ displayName: 'Ravi' }] });
    const ravi = listGroupMembers(db, gid).find((m) => m.id !== me)!.id;
    const custom = createCategory(db, { name: 'Booze', icon: '🍹', color: '#000000' });
    const res = saveExpense(db, {
      groupId: gid, description: 'Villa', categoryId: custom, currency: 'INR', amountMinor: 10000, spentOn: '2026-12-01',
      payers: [{ personId: me, amountMinor: 10000 }], splitType: 'equal', splitInputs: [{ personId: me }, { personId: ravi }],
    });
    expect(res.ok).toBe(true);
    recordSettlement(db, { groupId: gid, fromPersonId: ravi, toPersonId: me, amountMinor: 5000, currency: 'INR', method: 'cash' });
    saveIncome(db, { description: 'Salary', categoryId: 'inc_salary', amountMinor: 100, currency: 'INR', receivedOn: '2026-12-01' });
    saveRule(db, { pattern: 'swiggy', categoryId: 'cat_food' });
    ingestSmsText(db, 'Rs.250.00 debited from A/c XX1234 to swiggy@icici on 12-12-24. UPI Ref 434512345678', '2026-12-17');
    expect(count(db, 'drafts')).toBe(1);

    saveOrder(db, gid, res.ok ? [res.value.id] : []);
    setSortChoice(db, gid, 'amount');
    expect(getSetting(db, `sort:${gid}`)).toBe('amount');

    eraseLocalDataAndReset(db);

    for (const t of ['expenses', 'expense_payers', 'expense_splits', 'settlements', 'incomes', 'drafts', 'rules', 'recurring_rules', 'group_members', 'groups', 'activity_log', 'expense_orders']) {
      expect(count(db, t), t).toBe(0);
    }
    expect(count(db, 'people')).toBe(1);
    const self = db.get<{ id: string; display_name: string; user_id: string | null; upi_vpa: string | null; dirty: number; server_seq: number | null }>(
      sql`SELECT id, display_name, user_id, upi_vpa, dirty, server_seq FROM people`,
    )!;
    expect(self).toEqual({ id: me, display_name: 'You', user_id: null, upi_vpa: null, dirty: 1, server_seq: null });
    expect(getSetting(db, 'self_person_id')).toBe(me);
    expect(getSetting(db, 'base_currency')).toBe('INR');
    expect(getSetting(db, SYNC_KEYS.cursor)).toBeUndefined();
    expect(getSetting(db, 'last_group_id')).toBeUndefined();
    expect(getSetting(db, `sort:${gid}`)).toBeUndefined();
    expect(count(db, 'categories')).toBe(DEFAULT_CATEGORIES.length + DEFAULT_INCOME_CATEGORIES.length);
    expect(db.all(sql`PRAGMA foreign_key_check`)).toEqual([]);

    expect(checkAccount(db, 'u2')).toEqual({ ok: true, firstSignIn: true });
    expect(bindAccount(db, 'u2', null)).toBe(true);
  });
});

describe('receipt paths', () => {
  it('maps group and personal receipts into the bucket', () => {
    expect(receiptStoragePath('g1', 'e1', 'u1')).toBe('g1/e1.jpg');
    expect(receiptStoragePath(null, 'e1', 'u1')).toBe('personal-u1/e1.jpg');
    const uri = toStorageUri('g1/e1.jpg');
    expect(uri).toBe('sb://receipts/g1/e1.jpg');
    expect(storagePathOf(uri)).toBe('g1/e1.jpg');
    expect(storagePathOf('file:///x.jpg')).toBeNull();
  });

  it('knows which receipts still need uploading', () => {
    expect(isLocalReceipt('file:///data/receipts/a.jpg')).toBe(true);
    expect(isLocalReceipt('sb://receipts/g1/e1.jpg')).toBe(false);
    expect(isLocalReceipt(null)).toBe(false);
    expect(isLocalReceipt('https://evil.example/x.jpg')).toBe(false);
  });

  it('caps the long edge without upscaling', () => {
    expect(resizeFor(4000, 3000)).toEqual({ width: 1280 });
    expect(resizeFor(3000, 4000)).toEqual({ height: 1280 });
    expect(resizeFor(1280, 900)).toBeNull();
    expect(resizeFor(0, 0)).toBeNull();
  });
});
