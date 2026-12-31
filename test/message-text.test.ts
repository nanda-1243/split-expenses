/** The words of a bank message, a payment notification or a shared mail: read once, never kept, and nothing of them in what Android backs up. */
import Database from 'better-sqlite3';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../app.json';
import { migrations } from '../src/db/migrations';
import { openAndMigrate, type RawDb } from '../src/db/open';
import { exportBackup } from '../src/db/repo/backup';
import { draftNotes, ingestSmsText, listDrafts } from '../src/db/repo/drafts';
import * as schema from '../src/db/schema';
import { seed } from '../src/db/seed';
import type { AppDB } from '../src/db/types';
import { ingestCaptured } from '../src/features/autocapture/ingest';
import { ingestShared } from '../src/features/share/ingest';
import { ingestSmsItems } from '../src/features/smscapture/ingest';

let dir: string;
let file: string;
/** What was done to the database file, in order. */
let log: string[];
let failVacuum: boolean;

class Phone implements RawDb {
  readonly sqlite = new Database(file);
  execSync(source: string) {
    log.push(source);
    if (failVacuum && /vacuum/i.test(source)) throw new Error('cannot VACUUM');
    this.sqlite.exec(source);
  }
  getFirstSync<T>(source: string): T | null {
    log.push(source);
    return (this.sqlite.prepare(source).get() as T | undefined) ?? null;
  }
  closeSync() {
    log.push('close');
    this.sqlite.close();
  }
}
let phones: Phone[];
const start = () =>
  openAndMigrate(
    () => {
      log.push('open');
      phones.push(new Phone());
      return phones.at(-1)!;
    },
    (raw) => {
      log.push('use');
      return drizzle(raw.sqlite, { schema }) as unknown as AppDB;
    },
  );
const stop = () => phones.at(-1)!.sqlite.close();
/** Everything Android would copy: the database, and what is still beside it. */
const onDisk = () => ['', '-wal', '-shm', '-journal'].map((end) => file + end).filter(existsSync).map((f) => readFileSync(f).toString('latin1')).join('');

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hisaab-'));
  file = join(dir, 'hisaab.db');
  log = [];
  phones = [];
  failVacuum = false;
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const DAY = '2026-12-16';
const AT = new Date(2026, 11, 16, 21, 15).getTime();
/** Each has words that nothing else in the app has. */
const SMS = 'Rs.850.00 debited from A/c XX1234 to 9876543210@ybl on 16-12-26. UPI Ref 434500001111. Zebrawords? Call 18002586161';
const PASTED = 'Rs.120.00 spent on Card XX4321 at TEA STALL on 16-12-26. Quaggawords? SMS BLOCK';
const WORDS = ['Zebrawords', 'Quaggawords', 'Okapiwords', 'Tapirwords', 'Numbatwords'];
const wordsIn = (s: string) => WORDS.filter((w) => s.toLowerCase().includes(w.toLowerCase()));

describe('a message that comes in', () => {
  it('leaves none of its words behind, whichever way it came', () => {
    const { db } = start();
    seed(db, { selfName: 'Me' });
    expect(ingestSmsItems(db, [{ sender: 'AX-HDFCBK', body: SMS, receivedAt: AT }]).added).toBe(1);
    expect(ingestSmsText(db, PASTED, DAY).added).toBe(1);
    expect(ingestCaptured(db, [{ package: 'com.google.android.apps.nbu.paisa.user', title: '₹250 paid to Ravi Kumar', text: 'Okapiwords in the note. Tap to see', bigText: '', postedAt: AT }]).added).toBe(1);
    expect(ingestShared(db, { text: 'Tapirwords from the kitchen\nOrder ID: 178234567890\nOrdered on 16 Dec 2026\nGrand Total ₹588.90', subject: 'Your Swiggy order, Numbatwords' }, DAY).status).toBe('added');
    expect(listDrafts(db).map((d) => [d.amountMinor, d.merchant]).sort()).toEqual([[12000, 'Tea Stall'], [25000, 'Ravi Kumar'], [58890, 'Swiggy'], [85000, null]]);
    expect(wordsIn(JSON.stringify(exportBackup(db)))).toEqual([]);
    // Neither while the app runs nor after it was closed.
    expect(wordsIn(onDisk())).toEqual([]);
    stop();
    expect(wordsIn(onDisk())).toEqual([]);
  });

  it('leaves what was read from it: also who was paid when there is only a UPI ID', () => {
    const { db } = start();
    seed(db, { selfName: 'Me' });
    ingestSmsItems(db, [{ sender: 'AX-HDFCBK', body: SMS, receivedAt: AT }]);
    ingestSmsText(db, PASTED, DAY);
    const [card, upi] = listDrafts(db).sort((a, b) => a.amountMinor - b.amountMinor);
    expect(upi).toMatchObject({ amountMinor: 85000, occurredOn: DAY, reference: '434500001111', account: '1234' });
    expect(draftNotes(upi)).toEqual({ via: 'sms', sender: 'AX-HDFCBK', postedAt: AT, upi: true, payee: '9876543210@ybl' });
    expect(card.payloadJson).toBeNull();
  });
});

describe('the first start after an update', () => {
  const OLD = 11;
  /** The database of version 33, with its messages: one still waiting, and many that were dealt with, whose words were wiped from the table only. */
  function oldPhone(extra?: (run: (q: string, ...p: unknown[]) => void) => void) {
    const old = new Database(file);
    old.pragma('journal_mode = WAL');
    for (const m of migrations.filter((x) => x.version <= OLD)) for (const s of m.statements) old.exec(s);
    old.pragma(`user_version = ${OLD}`);
    seed(drizzle(old, { schema }) as unknown as AppDB, { selfName: 'Me' });
    const run = (q: string, ...p: unknown[]) => void old.prepare(q).run(...p);
    const add = (id: string, text: string | null, payload: object | null, more: { source?: string; direction?: string; status?: string } = {}) =>
      run(
        `INSERT INTO drafts (id, source, direction, raw_text, amount_minor, merchant, occurred_on, payload_json, status, dedupe_key, created_at) VALUES (?, ?, ?, ?, 85000, NULL, ?, ?, ?, ?, ?)`,
        id, more.source ?? 'sms', more.direction ?? 'debit', text, DAY, payload && JSON.stringify(payload), more.status ?? 'pending', `k:${id}`, `${DAY}T10:00:00Z`,
      );
    add('waiting', SMS, { via: 'sms', sender: 'AX-HDFCBK', postedAt: AT });
    add('pasted', PASTED, null, { source: 'paste' });
    add('got', 'Rs.500 credited. Okapiwords. Info UPI/P2A/4345/RAVI/ravi.k@okaxis/HDFC', { via: 'sms', sender: 'AX-HDFCBK', postedAt: AT, apart: ['x'] }, { direction: 'credit' });
    add('shared', 'Tapirwords from the kitchen, write to help@swiggy.in', { via: 'share', kind: 'order', subject: 'Your order, Numbatwords' }, { source: 'share' });
    add('rent', null, { ruleId: 'r1', template: { draft: { description: 'Rent' } } }, { source: 'recurring' });
    for (let i = 0; i < 200; i++) add(`old${i}`, `${SMS} ${'x'.repeat(200)}`, { via: 'sms' }, { status: 'added' });
    run(`UPDATE drafts SET raw_text = NULL WHERE status = 'added'`);
    extra?.(run);
    old.close();
  }

  it('there really are words in the old file, in the table and in what SQLite no longer uses', () => {
    oldPhone((run) => run(`DELETE FROM drafts WHERE status = 'pending'`));
    expect(wordsIn(onDisk())).toContain('Zebrawords');
  });

  it('takes the words out of the file, and keeps what they said', () => {
    oldPhone();
    const { db, migrated } = start();
    expect(migrated).toMatchObject({ from: OLD, to: migrations.length });
    expect(wordsIn(onDisk())).toEqual([]);
    expect(db.all(sql`PRAGMA table_info(drafts)`).map((c) => (c as { name: string }).name)).not.toContain('raw_text');

    const notes = new Map(db.select().from(schema.drafts).all().map((d) => [d.id, d.payloadJson && draftNotes(d)]));
    expect(notes.get('waiting')).toEqual({ via: 'sms', sender: 'AX-HDFCBK', postedAt: AT, upi: true, payee: '9876543210@ybl' });
    expect(notes.get('pasted')).toBeNull();
    // No "from" in front of it, so it could be anyone's: kept as one that was named.
    expect(notes.get('got')).toEqual({ via: 'sms', sender: 'AX-HDFCBK', postedAt: AT, apart: ['x'], upi: true, ids: ['ravi.k@okaxis'] });
    // An address to write to is no UPI ID.
    expect(notes.get('shared')).toEqual({ via: 'share', kind: 'order' });
    expect(notes.get('rent')).toEqual({ ruleId: 'r1', template: { draft: { description: 'Rent' } } });
    expect(db.get<{ n: number }>(sql`SELECT COUNT(*) AS n FROM drafts`)).toEqual({ n: 205 });
    expect(db.get<{ n: number }>(sql`SELECT COUNT(*) AS n FROM people`)!.n).toBe(1);
    stop();
    expect(wordsIn(onDisk())).toEqual([]);
  });

  it('cleans the file before anything else has it open, since SQLite won’t beside a statement that isn’t finished', () => {
    oldPhone();
    start();
    const vacuum = log.findIndex((s) => /vacuum/i.test(s));
    expect(vacuum).toBeGreaterThan(0);
    const before = log.slice(0, vacuum);
    expect(before.lastIndexOf('open')).toBeGreaterThan(before.lastIndexOf('use'));
    expect(before.filter((s) => s === 'close')).toHaveLength(1);
    expect(log.at(-1)).toBe('use');
  });

  it('does it once', () => {
    oldPhone();
    start();
    stop();
    log = [];
    start();
    expect(log.filter((s) => /vacuum/i.test(s) || s === 'close')).toEqual([]);
  });

  it('opens the app all the same when that fails, and tries again at the next start', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    oldPhone();
    failVacuum = true;
    const { db } = start();
    expect(db.get<{ n: number }>(sql`SELECT COUNT(*) AS n FROM drafts`)).toEqual({ n: 205 });
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    stop();
    failVacuum = false;
    start();
    expect(wordsIn(onDisk())).toEqual([]);
  });
});

describe('Android’s own backup, and a move to a new phone', () => {
  const plugin = readFileSync('plugins/withBackupRules.js', 'utf8');
  const kotlin = (f: string) => readFileSync(`modules/${f}`, 'utf8');

  it('leaves out the messages that wait for the app to open, by the names their files have', () => {
    expect(app.expo.plugins).toContain('./plugins/withBackupRules');
    for (const f of ['sms-capture/android/src/main/java/expo/modules/smscapture/SmsStore.kt', 'notification-capture/android/src/main/java/expo/modules/notificationcapture/CaptureStore.kt']) {
      const name = /PREFS = "(\w+)"/.exec(kotlin(f))![1];
      expect(plugin).toContain(`<exclude domain="sharedpref" path="${name}.xml" />`);
    }
  });

  it('leaves out the log', () => {
    expect(kotlin('crash-log/android/src/main/java/expo/modules/crashlog/CrashLog.kt')).toContain('File(context.filesDir, "logs")');
    expect(plugin).toContain('<exclude domain="file" path="logs/" />');
  });

  it('says so for the cloud, for a move, and for phones before Android 12, and leaves the rest in', async () => {
    const { default: plug } = (await import('../plugins/withBackupRules.js')) as unknown as { default: { RULES: Record<string, string>; LEAVE_OUT: string[] } };
    const all = (xml: string) => [...xml.matchAll(/<exclude [^>]+>/g)].map((m) => m[0]);
    expect(plug.LEAVE_OUT).toHaveLength(4);
    const [now, before] = [plug.RULES.backup_rules, plug.RULES.backup_rules_old];
    expect(all(/<cloud-backup>([\s\S]*)<\/cloud-backup>/.exec(now)![1])).toEqual(plug.LEAVE_OUT);
    expect(all(/<device-transfer>([\s\S]*)<\/device-transfer>/.exec(now)![1])).toEqual(plug.LEAVE_OUT);
    expect(all(before)).toEqual(plug.LEAVE_OUT);
    for (const xml of [now, before]) {
      expect(xml).not.toContain('<include');
      expect(xml).not.toMatch(/database|SQLite/);
    }
  });
});
