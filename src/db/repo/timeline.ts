/** Saves what "Fix timeline" worked out (domain/fixTimeline.ts): dates and times, and nothing else. */
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { TimelineFix } from '../../domain/fixTimeline';
import { emitChange } from '../events';
import { expenses, settlements } from '../schema';
import type { AppDB } from '../types';
import { getSelfPersonId, logActivity, touched } from './common';

/**
 * Amounts, shares and the saved exchange rates stay as they are, so no balance moves. All of it is one
 * entry in the activity log, and so one line in the friends' notification. Returns how many entries changed.
 */
export function saveTimeline(db: AppDB, groupId: string, fixes: readonly TimelineFix[]): number {
  const before: TimelineFix[] = [];
  const after: TimelineFix[] = [];
  db.transaction((tx) => {
    for (const { id, date, time } of fixes) {
      const e = tx
        .select({ date: expenses.spentOn, time: expenses.spentTime })
        .from(expenses)
        .where(and(eq(expenses.id, id), eq(expenses.groupId, groupId), isNull(expenses.deletedAt)))
        .get();
      if (e) {
        tx.update(expenses)
          .set({ ...touched(), spentOn: date, ...(time ? { spentTime: time } : {}), rev: sql`${expenses.rev} + 1` })
          .where(eq(expenses.id, id))
          .run();
      }
      const s =
        !e &&
        tx
          .select({ date: settlements.settledOn, time: settlements.settledTime })
          .from(settlements)
          .where(and(eq(settlements.id, id), eq(settlements.groupId, groupId), isNull(settlements.deletedAt)))
          .get();
      if (s) {
        tx.update(settlements)
          .set({ ...touched(), settledOn: date, ...(time ? { settledTime: time } : {}), rev: sql`${settlements.rev} + 1` })
          .where(eq(settlements.id, id))
          .run();
      }
      const was = e || s;
      if (!was) continue; // deleted meanwhile
      before.push({ id, date: was.date, time: was.time || null });
      after.push({ id, date, time });
    }
    if (!after.length) return;
    logActivity(tx, {
      entityType: 'group',
      // Its own entity id: a notification merges changes per entity, and this must not hide a rename.
      entityId: `${groupId}:timeline`,
      groupId,
      action: 'update',
      actorPersonId: getSelfPersonId(tx),
      summary: `Fixed the timeline: ${after.length === 1 ? '1 entry has' : `${after.length} entries have`} a new date or time`,
      before,
      after,
    });
  });
  if (after.length) emitChange('expenses', 'settlements');
  return after.length;
}
