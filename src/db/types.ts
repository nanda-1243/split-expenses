import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import type * as schema from './schema';

/**
 * Any synchronous Drizzle SQLite database with our schema. In the app this is
 * drizzle(expo-sqlite); in tests it's drizzle(better-sqlite3). Repositories
 * accept this type so the exact same SQL is exercised in both.
 */
export type AppDB = BaseSQLiteDatabase<'sync', any, typeof schema>;
