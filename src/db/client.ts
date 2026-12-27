/**
 * App-side database singleton (expo-sqlite + Drizzle). Opening, migrating and
 * seeding are all synchronous and take a few ms, so the first screen can render
 * real data immediately with no loading spinner.
 */
import { drizzle } from 'drizzle-orm/expo-sqlite';
import { getRandomValues } from 'expo-crypto';
import { openDatabaseAsync, openDatabaseSync } from 'expo-sqlite';
import { Platform } from 'react-native';
import { todayIso } from '../lib/dates';
import { setRandomSource } from '../lib/id';
import { runMigrations } from './migrate';
import * as schema from './schema';
import { subscribeChanges } from './events';
import { runStartupJobs } from './jobs';
import { getSelfPersonId } from './repo/common';
import { seed } from './seed';
import type { AppDB } from './types';
import { checkpoint } from '../lib/logger';

setRandomSource((bytes) => getRandomValues(bytes));

const DB_NAME = 'hisaab.db';
let instance: { db: AppDB; me: string } | null = null;

/**
 * Native: the sync API is ready immediately. Web: SQLite runs as WASM in a
 * worker, and the sync API only works once that worker has loaded, so await
 * one async open first. Call before rendering any screen.
 */
export async function initDb(): Promise<void> {
  if (Platform.OS === 'web' && !instance) await openDatabaseAsync(DB_NAME);
  getDb();
}

export const isDbReady = () => instance !== null;

export function getDb(): { db: AppDB; me: string } {
  if (instance) return instance;
  checkpoint('opening database');
  const sqlite = openDatabaseSync(DB_NAME);
  sqlite.execSync('PRAGMA journal_mode = WAL;');
  const db = drizzle(sqlite, { schema }) as unknown as AppDB;
  const migrated = runMigrations(db);
  checkpoint(`migrations ${migrated.from} -> ${migrated.to}`);
  const { selfPersonId } = seed(db);
  const opened = { db, me: selfPersonId };
  instance = opened;
  // Joining from an invite, a second phone or deleting the account changes who "me" is while the app
  // runs. Follow it, or every balance on screen would still be computed for the old identity.
  // Subscribed before any screen, so it runs first.
  subscribeChanges((tables) => {
    if (tables.includes('people') || tables.includes('settings')) opened.me = getSelfPersonId(db);
  });
  checkpoint('seeded, running startup jobs');
  runStartupJobs(db, todayIso());
  checkpoint('startup jobs done');
  return instance;
}
