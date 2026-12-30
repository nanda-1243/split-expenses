/** Which sort this phone shows for a group. It stays on this phone. */
import { eq } from 'drizzle-orm';
import type { SortBy } from '../../domain/expenseOrder';
import { emitChange } from '../events';
import { settings } from '../schema';
import type { AppDB } from '../types';
import { getSetting, setSetting, type DbOrTx } from './common';

const sortKey = (groupId: string) => `sort:${groupId}`;

export function getSortChoice(db: DbOrTx, groupId: string): SortBy {
  const picked = getSetting(db, sortKey(groupId));
  return picked === 'oldest' || picked === 'amount' ? picked : 'newest';
}

export function setSortChoice(db: AppDB, groupId: string, by: SortBy) {
  if (by === 'newest') db.delete(settings).where(eq(settings.key, sortKey(groupId))).run();
  else setSetting(db, sortKey(groupId), by);
  emitChange('settings');
}
