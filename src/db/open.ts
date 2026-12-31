/** Opening the database: bring it up to date, and once, after an update, clean the file itself. Without expo-sqlite, so that tests can do the same. */
import { runMigrations } from './migrate';
import type { AppDB } from './types';

/** The part of expo-sqlite's database that opening needs. */
export interface RawDb {
  execSync(source: string): void;
  getFirstSync<T>(source: string): T | null;
  closeSync(): void;
}

/** Set by migration 12. The words of messages were in the file before it. */
const TO_CLEAN = 'clean_file';

/**
 * Rows that were changed or deleted stay readable in the file (and in the log beside it, "-wal") until
 * SQLite needs their place, and Android's backup copies the file as it is. VACUUM writes the file anew
 * with only what is still there, and the checkpoint puts that in place and empties the log.
 */
function cleanFile(raw: RawDb): void {
  raw.execSync('VACUUM;');
  const log = raw.getFirstSync<{ busy: number }>('PRAGMA wal_checkpoint(TRUNCATE);');
  if (log?.busy) throw new Error('the log is in use');
  raw.execSync(`DELETE FROM settings WHERE key = '${TO_CLEAN}';`);
}

/** `open` opens the file, `wrap` puts Drizzle on it. A browser has no such backup, and can't close the file and open it again on the spot: `clean` is false there. */
export function openAndMigrate<R extends RawDb>(open: () => R, wrap: (raw: R) => AppDB, clean = true): { db: AppDB; migrated: { from: number; to: number } } {
  const wal = 'PRAGMA journal_mode = WAL;';
  let raw = open();
  raw.execSync(wal);
  let db = wrap(raw);
  const migrated = runMigrations(db);
  if (!clean || !raw.getFirstSync(`SELECT value FROM settings WHERE key = '${TO_CLEAN}';`)) return { db, migrated };
  const later = (e: unknown) => console.warn('[db] the file could not be cleaned; the next start tries again', e);
  try {
    // Drizzle leaves statements unfinished on the phone, and SQLite won't VACUUM beside one. Closing ends them.
    raw.closeSync();
  } catch (e) {
    later(e);
    return { db, migrated };
  }
  raw = open();
  raw.execSync(wal);
  try {
    cleanFile(raw);
  } catch (e) {
    later(e);
  }
  db = wrap(raw);
  return { db, migrated };
}
