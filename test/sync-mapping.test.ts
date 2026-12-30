import { describe, expect, it } from 'vitest';
import { getTableColumns } from 'drizzle-orm';
import { createCategory } from '../src/db/repo/categories';
import { saveOrder } from './support/savedOrder';
import { saveExpense } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers } from '../src/db/repo/groups';
import { saveIncome } from '../src/db/repo/incomes';
import { createRecurring } from '../src/db/repo/recurring';
import { saveRule } from '../src/db/repo/rules';
import { saveBudget } from '../src/db/repo/budgets';
import { editMessage, sendMessage } from '../src/db/repo/messages';
import { recordSettlement } from '../src/db/repo/settlements';
import { expenses, settlements } from '../src/db/schema';
import { RECEIPT_PREFIX, TABLES, fromWire, normalizeTs, toWire } from '../src/sync/mapping';
import { ROW_TABLES, type SyncTable } from '../src/sync/protocol';
import { makeDb } from './helpers';

function populated() {
  const { db, me } = makeDb();
  const g = createGroup(db, { name: 'Goa', type: 'trip', newMembers: [{ displayName: 'Asha', upiVpa: 'asha@okicici' }], startOn: '2026-12-01', endOn: '2026-12-05' });
  const asha = listGroupMembers(db, g).find((m) => m.displayName === 'Asha')!.id;
  const cat = createCategory(db, { name: 'Shacks', icon: '🏖️', color: '#0EA5E9' });
  const lunch = saveExpense(db, {
    groupId: g, description: 'Lunch', categoryId: cat, currency: 'INR', amountMinor: 1001, spentOn: '2026-12-02',
    payers: [{ personId: me, amountMinor: 1001 }], splitType: 'percent', splitInputs: [{ personId: me, value: 3333 }, { personId: asha, value: 6667 }],
  });
  const paid = recordSettlement(db, { groupId: g, fromPersonId: asha, toPersonId: me, amountMinor: 500, currency: 'INR', method: 'upi', externalRef: '4345' });
  if (lunch.ok) saveOrder(db, g, [paid, lunch.value.id]);
  saveIncome(db, { description: 'Salary', categoryId: 'inc_salary', amountMinor: 8_500_000, currency: 'INR', receivedOn: '2026-12-01' });
  saveRule(db, { pattern: 'swiggy|zomato', categoryId: 'cat_food', groupId: null, enabled: true } as never);
  saveBudget(db, { categoryId: 'cat_food', amountMinor: 500000 });
  sendMessage(db, { groupId: g, body: 'Dinner at 8?' });
  editMessage(db, sendMessage(db, { groupId: g, expenseId: null, body: 'Shack was 🔥' }), 'Shack was 🔥🔥'); // edited_at set
  createRecurring(db, {
    template: { kind: 'income', income: { description: 'Rent in', categoryId: 'inc_other', amountMinor: 100, currency: 'INR' } },
    mode: 'remind', freq: 'monthly', startsOn: '2026-12-01',
  });
  return { db, me, g, asha };
}

const LOCAL_ONLY = new Set(['dirty', 'serverSeq', 'external']);

describe('sync mapping', () => {
  it('round-trips every synced table without loss', () => {
    const { db } = populated();
    for (const t of [...ROW_TABLES, 'expenses'] as SyncTable[]) {
      const table = TABLES[t].table;
      const rows = db.select().from(table).all() as Record<string, unknown>[];
      expect(rows.length, t).toBeGreaterThan(0);
      for (const r of rows) {
        const wire = toWire(t, r);
        for (const k of Object.keys(wire)) expect(k, `${t}.${k} must be snake_case`).toMatch(/^[a-z_]+$/);
        expect(wire).not.toHaveProperty('dirty');
        expect(wire).not.toHaveProperty('server_seq');
        // Through JSON, exactly like the network.
        const back = fromWire(t, JSON.parse(JSON.stringify(wire)));
        for (const key of Object.keys(getTableColumns(table))) {
          if (LOCAL_ONLY.has(key) || key === 'spentTime' || key === 'settledTime') continue; // left out when unknown: next test
          expect(back[key], `${t}.${key}`).toEqual(r[key] ?? null);
        }
      }
    }
  });

  it('renames and converts the special columns', () => {
    const { db } = populated();
    const rule = db.select().from(TABLES.recurring_rules.table).all()[0] as Record<string, unknown>;
    const w = toWire('recurring_rules', rule);
    expect(w).not.toHaveProperty('template_json');
    expect(typeof w.template).toBe('object');
    const act = db.select().from(TABLES.activity_log.table).all().find((a) => (a as { afterJson: string | null }).afterJson) as Record<string, unknown>;
    expect(typeof toWire('activity_log', act).after_json).toBe('object');
    const g = db.select().from(TABLES.groups.table).all()[0] as Record<string, unknown>;
    expect(toWire('groups', g).simplify_debts).toBe(true);
    const o = db.select().from(TABLES.expense_orders.table).all()[0] as Record<string, unknown>;
    expect(toWire('expense_orders', o).entry_ids).toEqual(JSON.parse(o.entryIds as string)); // a list on the wire, uuid[] on the server
  });

  it('a time travels when known, says nothing when unknown, and goes out as null when removed here', () => {
    const { db } = populated();
    const e = db.select().from(expenses).all()[0];
    expect(toWire('expenses', { ...e, spentTime: '21:30' }).spent_time).toBe('21:30');
    expect(toWire('expenses', { ...e, spentTime: null })).not.toHaveProperty('spent_time');
    expect(toWire('expenses', { ...e, spentTime: '' }).spent_time).toBeNull();
    expect(fromWire('expenses', { spent_time: '21:30' }).spentTime).toBe('21:30');
    expect(fromWire('expenses', { spent_time: null }).spentTime).toBeNull();
    expect(fromWire('expenses', { id: 'x' })).not.toHaveProperty('spentTime'); // an older server
    const s = db.select().from(settlements).all()[0];
    expect(toWire('settlements', { ...s, settledTime: '21:30' }).settled_time).toBe('21:30');
    expect(toWire('settlements', { ...s, settledTime: null })).not.toHaveProperty('settled_time');
    expect(toWire('settlements', { ...s, settledTime: '' }).settled_time).toBeNull();
  });

  it('only uploaded receipts travel; a local file stays local', () => {
    const { db } = populated();
    const e = db.select().from(expenses).all()[0];
    expect(toWire('expenses', { ...e, receiptUri: 'file:///data/receipts/x.jpg' }).receipt_path).toBeNull();
    expect(toWire('expenses', { ...e, receiptUri: `${RECEIPT_PREFIX}g1/e1.jpg` }).receipt_path).toBe('g1/e1.jpg');
    expect(fromWire('expenses', { receipt_path: 'g1/e1.jpg' }).receiptUri).toBe(`${RECEIPT_PREFIX}g1/e1.jpg`);
  });

  it('normalises Postgres timestamps and ignores unknown server columns', () => {
    expect(normalizeTs('2026-12-17T10:00:00.123456+00:00')).toBe('2026-12-17T10:00:00.123Z');
    expect(normalizeTs('2026-12-17T15:30:00+05:30')).toBe('2026-12-17T10:00:00.000Z');
    const v = fromWire('people', { id: 'p', display_name: 'A', owner_user_id: 'u', server_txid: 9, updated_at: '2026-12-17T10:00:00+00:00', rev: '3' });
    expect(v).toEqual({ id: 'p', displayName: 'A', updatedAt: '2026-12-17T10:00:00.000Z', rev: 3 });
  });
});
