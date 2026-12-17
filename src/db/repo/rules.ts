import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { uuidv7 } from '../../lib/id';
import { emitChange } from '../events';
import { rules, type Rule } from '../schema';
import type { AppDB } from '../types';
import { getSelfPersonId, logActivity, touched } from './common';

export interface RuleInput {
  id?: string; // present => edit
  pattern: string;
  categoryId?: string | null;
  groupId?: string | null;
  enabled?: boolean;
}

export function listRules(db: AppDB): Rule[] {
  return db.select().from(rules).where(isNull(rules.deletedAt)).orderBy(asc(rules.sortOrder), asc(rules.createdAt)).all();
}

/** Create or update an auto-tracking rule. A rule must set a category or a group. */
export function saveRule(db: AppDB, input: RuleInput): string {
  const pattern = input.pattern
    .split('|')
    .map((p) => p.trim())
    .filter(Boolean)
    .join(' | ');
  if (!pattern) throw new Error('Pattern is required');
  if (!input.categoryId && !input.groupId) throw new Error('Pick a category or a group');
  const me = getSelfPersonId(db);
  const id = input.id ?? uuidv7();
  const row = { pattern, categoryId: input.categoryId ?? null, groupId: input.groupId ?? null, enabled: input.enabled ?? true };
  db.transaction((tx) => {
    const before = input.id ? tx.select().from(rules).where(eq(rules.id, id)).get() : undefined;
    if (before) {
      tx.update(rules).set({ ...row, ...touched(), rev: sql`${rules.rev} + 1` }).where(eq(rules.id, id)).run();
    } else {
      const max = tx.get<{ m: number | null }>(sql`SELECT MAX(sort_order) AS m FROM rules WHERE deleted_at IS NULL`)?.m ?? -1;
      tx.insert(rules).values({ id, ...row, sortOrder: max + 1 }).run();
    }
    logActivity(tx, { entityType: 'rule', entityId: id, groupId: null, action: before ? 'update' : 'create', actorPersonId: me, summary: `${before ? 'Edited' : 'Added'} rule “${pattern}”`, before, after: row });
  });
  emitChange('rules');
  return id;
}

export function setRuleEnabled(db: AppDB, id: string, enabled: boolean) {
  db.update(rules).set({ enabled, ...touched(), rev: sql`${rules.rev} + 1` }).where(eq(rules.id, id)).run();
  emitChange('rules');
}

export function deleteRule(db: AppDB, id: string) {
  const me = getSelfPersonId(db);
  const before = db.select().from(rules).where(and(eq(rules.id, id), isNull(rules.deletedAt))).get();
  if (!before) return;
  db.transaction((tx) => {
    tx.update(rules).set({ deletedAt: touched().updatedAt, ...touched(), rev: sql`${rules.rev} + 1` }).where(eq(rules.id, id)).run();
    logActivity(tx, { entityType: 'rule', entityId: id, groupId: null, action: 'delete', actorPersonId: me, summary: `Deleted rule “${before.pattern}”`, before });
  });
  emitChange('rules');
}

/** Persist a new priority order (first = highest priority). Unknown ids are ignored. */
export function reorderRules(db: AppDB, orderedIds: string[]) {
  db.transaction((tx) => {
    orderedIds.forEach((id, i) => {
      tx.update(rules).set({ sortOrder: i, ...touched(), rev: sql`${rules.rev} + 1` }).where(eq(rules.id, id)).run();
    });
  });
  emitChange('rules');
}
