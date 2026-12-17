import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { uuidv7 } from '../../lib/id';
import { emitChange } from '../events';
import { categories, type Category } from '../schema';
import type { AppDB } from '../types';
import { touched } from './common';

export function listCategories(db: AppDB, kind: 'expense' | 'income' = 'expense'): Category[] {
  return db
    .select()
    .from(categories)
    .where(and(isNull(categories.deletedAt), eq(categories.kind, kind), eq(categories.external, false)))
    .orderBy(asc(categories.sortOrder), asc(categories.name))
    .all();
}

export function createCategory(db: AppDB, input: { name: string; icon: string; color: string; kind?: 'expense' | 'income' }): string {
  const id = uuidv7();
  const maxOrder = db.get<{ m: number | null }>(sql`SELECT MAX(sort_order) AS m FROM categories`)?.m ?? 0;
  db.insert(categories).values({ id, name: input.name.trim(), icon: input.icon, color: input.color, kind: input.kind ?? 'expense', sortOrder: maxOrder + 1 }).run();
  emitChange('categories');
  return id;
}

/** System categories can be hidden (soft-deleted) but keep their stable id. */
export function deleteCategory(db: AppDB, id: string) {
  db.update(categories)
    .set({ deletedAt: new Date().toISOString(), ...touched(), rev: sql`${categories.rev} + 1` })
    .where(and(eq(categories.id, id)))
    .run();
  emitChange('categories');
}

/** Rename / restyle a category. Built-in categories can be renamed too (their id stays stable). */
export function updateCategory(db: AppDB, id: string, patch: { name?: string; icon?: string; color?: string }) {
  const set: Partial<Category> = {};
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (!name) throw new Error('Name is required');
    set.name = name;
  }
  if (patch.icon !== undefined) set.icon = patch.icon.trim() || '🏷️';
  if (patch.color !== undefined) set.color = patch.color;
  db.update(categories)
    .set({ ...set, ...touched(), rev: sql`${categories.rev} + 1` })
    .where(eq(categories.id, id))
    .run();
  emitChange('categories');
}

/**
 * Hide a custom category. Built-ins are permanent (other devices and the
 * server rely on their stable ids). Past expenses keep showing it.
 */
export function hideCategory(db: AppDB, id: string) {
  const c = db.select().from(categories).where(eq(categories.id, id)).get();
  if (!c) throw new Error('Category not found');
  if (c.isSystem) throw new Error('Built-in categories can be renamed but not deleted');
  deleteCategory(db, id);
}

/** How many live expenses / incomes use each category. */
export function categoryUsage(db: AppDB): Map<string, number> {
  const rows = db.all<{ id: string; n: number }>(sql`
    SELECT category_id AS id, COUNT(*) AS n FROM expenses WHERE deleted_at IS NULL GROUP BY category_id
    UNION ALL
    SELECT category_id AS id, COUNT(*) AS n FROM incomes WHERE deleted_at IS NULL GROUP BY category_id
  `);
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.id, (m.get(r.id) ?? 0) + r.n);
  return m;
}

/** Accessible swatches for custom categories (each clears 3:1 against white). */
export const CATEGORY_SWATCHES = ['#2563EB', '#DC2626', '#16A34A', '#9333EA', '#C2410C', '#0E7490', '#BE185D', '#4D7C0F', '#B45309', '#475569'];
