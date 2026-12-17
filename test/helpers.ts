import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { runMigrations } from '../src/db/migrate';
import * as schema from '../src/db/schema';
import { seed } from '../src/db/seed';
import type { AppDB } from '../src/db/types';

/** Fresh in-memory DB running the exact migrations the app runs. */
export function makeDb(): { db: AppDB; me: string } {
  const db = drizzle(new Database(':memory:'), { schema }) as unknown as AppDB;
  runMigrations(db);
  const { selfPersonId } = seed(db, { selfName: 'Me' });
  return { db, me: selfPersonId };
}

/** Deterministic PRNG for property tests. */
export function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
