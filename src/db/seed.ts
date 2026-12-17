import { eq } from 'drizzle-orm';
import { uuidv7 } from '../lib/id';
import { categories, people, settings } from './schema';
import type { AppDB } from './types';

/**
 * System categories use stable ids so every device and the server agree on
 * them without a lookup. User categories get UUIDs.
 */
export const DEFAULT_CATEGORIES = [
  { id: 'cat_food', name: 'Food & Dining', icon: '🍽️', color: '#F97316' },
  { id: 'cat_groceries', name: 'Groceries', icon: '🛒', color: '#22C55E' },
  { id: 'cat_transport', name: 'Transport', icon: '🚕', color: '#3B82F6' },
  { id: 'cat_travel', name: 'Travel & Stay', icon: '✈️', color: '#0EA5E9' },
  { id: 'cat_rent', name: 'Rent', icon: '🏠', color: '#8B5CF6' },
  { id: 'cat_utilities', name: 'Bills & Utilities', icon: '💡', color: '#EAB308' },
  { id: 'cat_shopping', name: 'Shopping', icon: '🛍️', color: '#EC4899' },
  { id: 'cat_entertainment', name: 'Entertainment', icon: '🎬', color: '#F43F5E' },
  { id: 'cat_health', name: 'Health', icon: '💊', color: '#14B8A6' },
  { id: 'cat_subscriptions', name: 'Subscriptions', icon: '🔁', color: '#6366F1' },
  { id: 'cat_drinks', name: 'Drinks', icon: '🍻', color: '#D97706' },
  { id: 'cat_gifts', name: 'Gifts', icon: '🎁', color: '#DB2777' },
  { id: 'cat_other', name: 'Other', icon: '📦', color: '#64748B' },
] as const;

export const DEFAULT_INCOME_CATEGORIES = [
  { id: 'inc_salary', name: 'Salary', icon: '💼', color: '#16A34A' },
  { id: 'inc_freelance', name: 'Freelance', icon: '🧑‍💻', color: '#0891B2' },
  { id: 'inc_refund', name: 'Refund / Cashback', icon: '↩️', color: '#7C3AED' },
  { id: 'inc_interest', name: 'Interest & Dividends', icon: '📈', color: '#CA8A04' },
  { id: 'inc_gift', name: 'Gifts received', icon: '🎁', color: '#DB2777' },
  { id: 'inc_other', name: 'Other income', icon: '💰', color: '#64748B' },
] as const;

export const DEFAULT_CATEGORY_ID = 'cat_other';
export const DEFAULT_INCOME_CATEGORY_ID = 'inc_other';

export function seed(db: AppDB, opts: { selfName?: string } = {}): { selfPersonId: string } {
  return db.transaction((tx) => {
    tx.insert(categories)
      .values([
        ...DEFAULT_CATEGORIES.map((c, i) => ({ ...c, kind: 'expense' as const, sortOrder: i, isSystem: true, dirty: 0 })),
        ...DEFAULT_INCOME_CATEGORIES.map((c, i) => ({ ...c, kind: 'income' as const, sortOrder: 100 + i, isSystem: true, dirty: 0 })),
      ])
      .onConflictDoNothing()
      .run();

    const existing = tx.select().from(settings).where(eq(settings.key, 'self_person_id')).get();
    if (existing) return { selfPersonId: existing.value };

    const selfPersonId = uuidv7();
    tx.insert(people).values({ id: selfPersonId, displayName: opts.selfName ?? 'You', createdBy: selfPersonId }).run();
    tx.insert(settings)
      .values([
        { key: 'self_person_id', value: selfPersonId },
        { key: 'base_currency', value: 'INR' },
      ])
      .run();
    return { selfPersonId };
  });
}
