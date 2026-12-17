import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { formatMoney } from '../../domain/money';
import { nowIso, todayIso } from '../../lib/dates';
import { uuidv7 } from '../../lib/id';
import { emitChange } from '../events';
import { people, settlements, SETTLEMENT_METHODS } from '../schema';
import type { AppDB } from '../types';
import { getSelfPersonId, logActivity } from './common';

export interface SettlementInput {
  groupId: string;
  fromPersonId: string;
  toPersonId: string;
  amountMinor: number;
  currency: string;
  method: (typeof SETTLEMENT_METHODS)[number];
  settledOn?: string;
  externalRef?: string | null;
  note?: string | null;
}

/**
 * A settlement is an ordinary ledger row ("A paid B ₹X"). It is never linked
 * to specific expenses, so editing or deleting old expenses later simply
 * changes the derived balance (possibly re-opening a debt), which is the correct
 * accounting outcome.
 */
export function recordSettlement(db: AppDB, input: SettlementInput): string {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new Error('Invalid amount');
  if (input.fromPersonId === input.toPersonId) throw new Error('Cannot settle with yourself');
  const me = getSelfPersonId(db);
  const id = uuidv7();
  const name = (pid: string) => db.select().from(people).where(eq(people.id, pid)).get()?.displayName ?? '?';
  db.transaction((tx) => {
    tx.insert(settlements)
      .values({
        id,
        groupId: input.groupId,
        fromPersonId: input.fromPersonId,
        toPersonId: input.toPersonId,
        amountMinor: input.amountMinor,
        currency: input.currency,
        method: input.method,
        settledOn: input.settledOn ?? todayIso(),
        externalRef: input.externalRef ?? null,
        note: input.note ?? null,
        createdBy: me,
      })
      .run();
    logActivity(tx, {
      entityType: 'settlement',
      entityId: id,
      groupId: input.groupId,
      action: 'create',
      actorPersonId: me,
      summary: `${name(input.fromPersonId)} paid ${name(input.toPersonId)} ${formatMoney(input.amountMinor, input.currency)}${input.method === 'upi' ? ' via UPI' : ''}`,
      after: input,
    });
  });
  emitChange('settlements');
  return id;
}

export function deleteSettlement(db: AppDB, id: string) {
  const me = getSelfPersonId(db);
  const before = db.select().from(settlements).where(eq(settlements.id, id)).get();
  if (!before) throw new Error('Settlement not found');
  db.transaction((tx) => {
    tx.update(settlements)
      .set({ deletedAt: nowIso(), updatedAt: nowIso(), dirty: 1, rev: sql`${settlements.rev} + 1` })
      .where(eq(settlements.id, id))
      .run();
    logActivity(tx, {
      entityType: 'settlement',
      entityId: id,
      groupId: before.groupId,
      action: 'delete',
      actorPersonId: me,
      summary: `Deleted payment of ${formatMoney(before.amountMinor, before.currency)}`,
      before,
    });
  });
  emitChange('settlements');
}

export function listSettlements(db: AppDB, groupId: string) {
  return db
    .select()
    .from(settlements)
    .where(and(eq(settlements.groupId, groupId), isNull(settlements.deletedAt)))
    .orderBy(desc(settlements.settledOn), desc(settlements.createdAt))
    .all();
}
