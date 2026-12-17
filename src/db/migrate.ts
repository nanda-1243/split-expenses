import { sql } from 'drizzle-orm';
import { migrations } from './migrations';
import type { AppDB } from './types';

/**
 * Forward-only migrations tracked with PRAGMA user_version. Each migration runs
 * in its own transaction, so a crash mid-migration leaves the DB at the
 * previous version.
 */
export function runMigrations(db: AppDB): { from: number; to: number } {
  db.run(sql`PRAGMA foreign_keys = ON`);
  const row = db.get<{ user_version: number }>(sql`PRAGMA user_version`);
  const from = row?.user_version ?? 0;
  let current = from;
  for (const m of migrations) {
    if (m.version <= current) continue;
    db.transaction((tx) => {
      for (const stmt of m.statements) tx.run(sql.raw(stmt));
      tx.run(sql.raw(`PRAGMA user_version = ${m.version}`));
    });
    current = m.version;
  }
  return { from, to: current };
}
