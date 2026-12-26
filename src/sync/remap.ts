/**
 * remapPerson(db, oldId, newId): make every local reference to person `oldId` point at `newId`.
 *
 * Used when identities merge: second-device sign-in (local self -> the account's canonical person),
 * a claimed invite (my old person -> the placeholder), and every `person_aliases` row pulled from
 * the server. It mirrors what the server's merge did, so it does NOT mark rows dirty or bump rev:
 * rows that were already dirty stay dirty and push with the new id; clean rows will be overwritten
 * by the server's merged versions anyway.
 *
 * Collisions are resolved the way the server resolves them:
 *  - both in the same group      -> the old membership is soft-deleted (it keeps person_id = old)
 *  - both payers / both splits    -> merged into one row (amounts summed), so sums stay exact
 *  - a settlement old -> new      -> becomes a self-payment: soft-deleted
 * The old person is soft-deleted (never hard-deleted: pulled rows may still reference it).
 * Idempotent: a second run finds nothing left to move.
 */
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import { nowIso } from '../lib/dates';
import { activityLog, drafts, expensePayers, expenseSplits, expenses, groupMembers, groups, incomes, messages, people, recurringRules, settings, settlements } from '../db/schema';
import type { AppDB } from '../db/types';
import type { DbOrTx } from '../db/repo/common';

/** Replace whole-token occurrences of oldId inside a JSON text (ids are UUIDs: no partial matches). */
function rewriteJson(text: string | null, oldId: string, newId: string): string | null {
  if (!text || !text.includes(oldId)) return text;
  return text.split(`"${oldId}"`).join(`"${newId}"`);
}

/** Ensure a person row exists for `id`; when missing, clone display data from `from` as a placeholder. */
export function ensurePerson(tx: DbOrTx, id: string, from?: { displayName: string; upiVpa: string | null; phone: string | null; email: string | null }) {
  if (tx.select({ id: people.id }).from(people).where(eq(people.id, id)).get()) return;
  tx.insert(people)
    .values({
      id,
      displayName: from?.displayName ?? 'Someone',
      upiVpa: from?.upiVpa ?? null,
      phone: from?.phone ?? null,
      email: from?.email ?? null,
      // Placeholder: rev 0 loses to any server version, dirty 0 is never pushed.
      rev: 0,
      dirty: 0,
      updatedAt: '1970-01-01T00:00:00.000Z',
    })
    .run();
}

export function remapPerson(db: AppDB | DbOrTx, oldId: string, newId: string): void {
  if (!oldId || !newId || oldId === newId) return;
  const run = (tx: DbOrTx) => {
    const old = tx.select().from(people).where(eq(people.id, oldId)).get();
    ensurePerson(tx, newId, old ?? undefined);
    const now = nowIso();

    // Memberships: move, or soft-delete when the new person is already in that group.
    for (const m of tx.select().from(groupMembers).where(eq(groupMembers.personId, oldId)).all()) {
      const dup = tx
        .select({ id: groupMembers.id })
        .from(groupMembers)
        .where(and(eq(groupMembers.groupId, m.groupId), eq(groupMembers.personId, newId)))
        .get();
      if (dup) {
        if (!m.deletedAt) tx.update(groupMembers).set({ deletedAt: now }).where(eq(groupMembers.id, m.id)).run();
      } else {
        tx.update(groupMembers).set({ personId: newId }).where(eq(groupMembers.id, m.id)).run();
      }
    }

    // Payers / splits: merge rows when both people are on the same expense.
    for (const [table, hasInput] of [
      [expensePayers, false],
      [expenseSplits, true],
    ] as const) {
      for (const r of tx.select().from(table).where(eq(table.personId, oldId)).all()) {
        const dup = tx
          .select()
          .from(table)
          .where(and(eq(table.expenseId, r.expenseId), eq(table.personId, newId)))
          .get();
        if (dup) {
          const merged: Record<string, unknown> = { amountMinor: dup.amountMinor + r.amountMinor };
          if (hasInput) {
            const a = (dup as { inputValue: number | null }).inputValue;
            const b = (r as { inputValue: number | null }).inputValue;
            merged.inputValue = a !== null && b !== null ? a + b : null;
          }
          tx.update(table).set(merged).where(eq(table.id, dup.id)).run();
          tx.delete(table).where(eq(table.id, r.id)).run();
        } else {
          tx.update(table).set({ personId: newId }).where(eq(table.id, r.id)).run();
        }
      }
    }

    // Settlements: repoint both ends; a payment between the two merged identities is now a no-op.
    tx.update(settlements).set({ fromPersonId: newId }).where(eq(settlements.fromPersonId, oldId)).run();
    tx.update(settlements).set({ toPersonId: newId }).where(eq(settlements.toPersonId, oldId)).run();
    tx.update(settlements)
      .set({ deletedAt: now })
      .where(and(eq(settlements.fromPersonId, newId), eq(settlements.toPersonId, newId), isNull(settlements.deletedAt)))
      .run();

    // created_by / actor columns.
    tx.update(expenses).set({ createdBy: newId }).where(eq(expenses.createdBy, oldId)).run();
    tx.update(settlements).set({ createdBy: newId }).where(eq(settlements.createdBy, oldId)).run();
    tx.update(groups).set({ createdBy: newId }).where(eq(groups.createdBy, oldId)).run();
    tx.update(people).set({ createdBy: newId }).where(and(eq(people.createdBy, oldId), ne(people.id, oldId))).run();
    tx.update(incomes).set({ createdBy: newId }).where(eq(incomes.createdBy, oldId)).run();
    tx.update(recurringRules).set({ createdBy: newId }).where(eq(recurringRules.createdBy, oldId)).run();
    tx.update(activityLog).set({ actorPersonId: newId }).where(eq(activityLog.actorPersonId, oldId)).run();
    tx.update(messages).set({ authorPersonId: newId }).where(eq(messages.authorPersonId, oldId)).run();
    const blocked = tx.select().from(settings).where(eq(settings.key, 'chat_blocked')).get();
    if (blocked?.value.includes(oldId)) {
      tx.update(settings).set({ value: blocked.value.split(oldId).join(newId) }).where(eq(settings.key, 'chat_blocked')).run();
    }

    // Person ids embedded in JSON: recurring templates (payers/splits) and reminder drafts.
    for (const r of tx.select({ id: recurringRules.id, t: recurringRules.templateJson }).from(recurringRules).where(sql`instr(${recurringRules.templateJson}, ${oldId}) > 0`).all()) {
      tx.update(recurringRules).set({ templateJson: rewriteJson(r.t, oldId, newId)! }).where(eq(recurringRules.id, r.id)).run();
    }
    for (const d of tx.select({ id: drafts.id, p: drafts.payloadJson }).from(drafts).where(sql`instr(${drafts.payloadJson}, ${oldId}) > 0`).all()) {
      tx.update(drafts).set({ payloadJson: rewriteJson(d.p, oldId, newId) }).where(eq(drafts.id, d.id)).run();
    }

    // Self pointer + the old row itself.
    const self = tx.select().from(settings).where(eq(settings.key, 'self_person_id')).get();
    if (self?.value === oldId) tx.update(settings).set({ value: newId }).where(eq(settings.key, 'self_person_id')).run();
    if (old && !old.deletedAt) tx.update(people).set({ deletedAt: now, userId: null }).where(eq(people.id, oldId)).run();
  };
  // Inside a pull transaction this nests as a SAVEPOINT; on its own it is one transaction.
  (db as AppDB).transaction((tx) => run(tx));
}
