/**
 * Concurrent-edit notices. When two phones edit the same expense offline, the
 * server keeps the newer version and logs the losing one to activity_log with a
 * summary starting "Concurrent edit discarded" (supabase sync_push). That entry
 * syncs down; this finds it so the editor can explain what happened.
 */
import { and, desc, eq, like } from 'drizzle-orm';
import { activityLog } from '../../db/schema';
import type { AppDB } from '../../db/types';

export const CONFLICT_SUMMARY_PREFIX = 'Concurrent edit discarded';
/** A notice older than this, relative to the current version, is history, not news. */
export const CONFLICT_WINDOW_MS = 24 * 60 * 60 * 1000;

export function latestConflictAt(db: AppDB, expenseId: string): string | null {
  const row = db
    .select({ at: activityLog.createdAt })
    .from(activityLog)
    .where(and(eq(activityLog.entityId, expenseId), like(activityLog.summary, `${CONFLICT_SUMMARY_PREFIX}%`)))
    .orderBy(desc(activityLog.createdAt))
    .limit(1)
    .get();
  return row?.at ?? null;
}

/** Show the banner only while the conflict concerns the version on screen. */
export function isConflictRelevant(conflictAt: string | null, expenseUpdatedAt: string | null | undefined): boolean {
  if (!conflictAt || !expenseUpdatedAt) return false;
  const c = Date.parse(conflictAt);
  const u = Date.parse(expenseUpdatedAt);
  if (!Number.isFinite(c) || !Number.isFinite(u)) return false;
  return c >= u - CONFLICT_WINDOW_MS;
}
