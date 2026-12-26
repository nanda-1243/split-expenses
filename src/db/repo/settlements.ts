import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { formatMoney } from '../../domain/money';
import { nowIso, todayIso } from '../../lib/dates';
import { uuidv7 } from '../../lib/id';
import { emitChange } from '../events';
import { people, settlements, SETTLEMENT_KINDS, SETTLEMENT_METHODS } from '../schema';
import type { AppDB } from '../types';
import { getSelfPersonId, logActivity } from './common';
import { resolveFxFactor } from './fx';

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
  /** Default 'settle_up'. A 'deposit' is money handed over up front; neither is ever spending. */
  kind?: (typeof SETTLEMENT_KINDS)[number];
  /**
   * fx_rate_to_base snapshot (base minor per currency minor). Omit: 1 for the base currency, else
   * the cached/last known rate, else 1. The settle screen always passes it for foreign debts.
   */
  fxRateToBase?: number;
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
  const settledOn = input.settledOn ?? todayIso();
  if (input.fxRateToBase !== undefined && !(input.fxRateToBase > 0 && Number.isFinite(input.fxRateToBase))) throw new Error('Invalid exchange rate');
  // A settlement never blocks on a missing rate: it only feeds the "settled up" analytics figures.
  const fxRateToBase = input.fxRateToBase ?? resolveFxFactor(db, input.currency, settledOn) ?? 1;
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
        settledOn,
        fxRateToBase,
        externalRef: input.externalRef ?? null,
        note: input.note ?? null,
        kind: input.kind ?? 'settle_up',
        createdBy: me,
      })
      .run();
    logActivity(tx, {
      entityType: 'settlement',
      entityId: id,
      groupId: input.groupId,
      action: 'create',
      actorPersonId: me,
      summary: `${name(input.fromPersonId)} paid ${name(input.toPersonId)} ${formatMoney(input.amountMinor, input.currency)}${input.kind === 'deposit' ? ' as a deposit' : input.method === 'upi' ? ' via UPI' : ''}`,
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
