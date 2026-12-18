import { eq } from 'drizzle-orm';
import { nowIso } from '../../lib/dates';
import { uuidv7 } from '../../lib/id';
import { activityLog, settings } from '../schema';
import type { AppDB } from '../types';

type Tx = Parameters<Parameters<AppDB['transaction']>[0]>[0];
export type DbOrTx = AppDB | Tx;

export function getSetting(db: DbOrTx, key: string): string | undefined {
  return db.select().from(settings).where(eq(settings.key, key)).get()?.value;
}

export function setSetting(db: DbOrTx, key: string, value: string) {
  db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}

export function getSelfPersonId(db: DbOrTx): string {
  const id = getSetting(db, 'self_person_id');
  if (!id) throw new Error('Database not seeded: missing self_person_id');
  return id;
}

export function logActivity(
  db: DbOrTx,
  a: {
    entityType: 'expense' | 'settlement' | 'group' | 'person' | 'category' | 'income' | 'recurring' | 'rule' | 'budget';
    entityId: string;
    groupId: string | null;
    action: 'create' | 'update' | 'delete' | 'restore';
    actorPersonId: string;
    summary: string;
    before?: unknown;
    after?: unknown;
  },
) {
  db.insert(activityLog)
    .values({
      id: uuidv7(),
      entityType: a.entityType,
      entityId: a.entityId,
      groupId: a.groupId,
      action: a.action,
      actorPersonId: a.actorPersonId,
      summary: a.summary,
      beforeJson: a.before === undefined ? null : JSON.stringify(a.before),
      afterJson: a.after === undefined ? null : JSON.stringify(a.after),
      createdAt: nowIso(),
    })
    .run();
}

/** Columns to set on every local edit of a synced row. */
export const touched = () => ({ updatedAt: nowIso(), dirty: 1 });
