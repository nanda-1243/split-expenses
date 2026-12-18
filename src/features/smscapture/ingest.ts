/**
 * Bank/UPI SMS (live capture and inbox backfill) → Bills inbox drafts. Pure TypeScript + SQLite
 * (no native imports), so it runs in tests and in the background task alike.
 *
 * Dedupe, so one payment never shows up twice whichever way it arrives (this SMS, the payment
 * app's notification, the same SMS pasted by hand, or an order shared into Hisaab):
 *  1. Exact key, shared with the paste flow: `ref:<UPI ref>` when the SMS has a reference, else
 *     the parser's `h:<hash>` key when it has a date (identical to pasting the same text), else
 *     `s:<sender>:<day>:<hash of body>`. Re-reading the same SMS (live + backfill, or a second
 *     backfill) therefore adds nothing.
 *  2. Cross-source twin (mirrors src/features/autocapture/ingest.ts): an unpaired draft from a
 *     DIFFERENT channel (another sender, a payment-app notification, a paste or a share) with
 *     the same direction and amount, received within 15 minutes (or dated the same day when it
 *     has no receive time) is the same payment: it is enriched (merchant/ref/account) instead of
 *     adding a second draft. Each draft pairs at most once.
 */
import { and, eq, gte, sql } from 'drizzle-orm';
import { suggestFor } from '../../domain/rules';
import { parseSmsDetailed, stableHash, type ParsedTxn } from '../../domain/sms';
import { emitChange } from '../../db/events';
import { suggestCategory } from '../../db/queries/merchantLearning';
import { getSetting, setSetting } from '../../db/repo/common';
import { listRules } from '../../db/repo/rules';
import { categories, drafts } from '../../db/schema';
import type { AppDB } from '../../db/types';
import { uuidv7 } from '../../lib/id';
import { keepSms } from './filter';

export interface CapturedSms {
  sender: string;
  body: string;
  receivedAt: number;
}

export interface SmsIngestResult {
  received: number;
  added: number;
  /** Same key already in the inbox (pasted, captured or imported before). */
  duplicates: number;
  /** Same payment already captured from another channel: that draft was enriched instead. */
  paired: number;
  /** Bank-looking SMS that isn't a completed transaction (OTP, promo, request, failed…). */
  rejected: number;
  /** Not from a bank sender or no amount: ignored, never stored. */
  filtered: number;
  malformed: number;
  ids: string[];
}

/** What drafts.payload_json holds for SMS-captured drafts. */
export interface SmsPayload {
  via: 'sms';
  sender: string;
  /** Receive time, ms (named like the notification payload so twin matching treats both alike). */
  postedAt: number;
  pairedWith?: string[];
}

export const SMS_TWIN_WINDOW_MS = 15 * 60 * 1000;
const LOOKBACK_MS = 3 * 24 * 60 * 60 * 1000;

const INCOME_HINTS: [RegExp, string][] = [
  [/\bsalary\b|\bsal\b|payroll/i, 'inc_salary'],
  [/refund|reversal|reversed|cashback/i, 'inc_refund'],
  [/interest|dividend/i, 'inc_interest'],
];

export function coerceSms(x: unknown): CapturedSms | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const sender = typeof o.sender === 'string' ? o.sender.trim() : '';
  const body = typeof o.body === 'string' ? o.body.trim() : '';
  const receivedAt = typeof o.receivedAt === 'number' ? o.receivedAt : Number.NaN;
  if (!sender || !body || !Number.isFinite(receivedAt) || receivedAt <= 0) return null;
  return { sender, body, receivedAt };
}

/** Local calendar date (YYYY-MM-DD) of an epoch-ms instant. */
export function localDay(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function smsDedupeKey(txn: ParsedTxn, sms: CapturedSms): string {
  if (txn.reference) return `ref:${txn.reference}`;
  if (txn.occurredOn) return txn.dedupeKey; // same as pasting this exact text
  return `s:${sms.sender.toUpperCase()}:${localDay(sms.receivedAt)}:${stableHash(sms.body.replace(/\s+/g, ' ').trim().toLowerCase())}`;
}

interface AnyPayload {
  via?: string;
  pkg?: string;
  sender?: string;
  postedAt?: number;
  pairedWith?: string[];
}

function parsePayload(json: string | null): AnyPayload {
  if (!json) return {};
  try {
    const v = JSON.parse(json) as unknown;
    return v && typeof v === 'object' ? (v as AnyPayload) : {};
  } catch {
    return {};
  }
}

/** Where a draft came from, for "different channel" checks. */
function channelOf(d: { source: string; payloadJson: string | null }): string {
  const p = parsePayload(d.payloadJson);
  if (p.via === 'notification') return `n:${p.pkg ?? ''}`;
  if (p.via === 'sms') return `sms:${(p.sender ?? '').toUpperCase()}`;
  if (p.via === 'share') return 'share';
  return `src:${d.source}`;
}

function suggestion(db: AppDB, txn: ParsedTxn, rulesList: ReturnType<typeof listRules>): { categoryId: string | null; groupId: string | null } {
  // Same policy as the paste flow (src/db/repo/drafts.ts) and notification capture.
  if (txn.direction === 'credit') {
    const s = suggestFor(rulesList, txn.merchant, txn.rawText);
    const kind = s.categoryId ? db.select({ kind: categories.kind }).from(categories).where(eq(categories.id, s.categoryId)).get()?.kind : undefined;
    if (s.ruleId && kind === 'income') return { categoryId: s.categoryId, groupId: null };
    for (const [re, id] of INCOME_HINTS) if (re.test(txn.rawText)) return { categoryId: id, groupId: null };
    return { categoryId: null, groupId: null };
  }
  const s = suggestCategory(db, rulesList, txn.merchant, txn.rawText);
  return { categoryId: s.categoryId, groupId: s.groupId };
}

/** Turn SMS items (drained or read from the inbox) into drafts. Never throws on bad input. */
export function ingestSmsItems(db: AppDB, items: readonly unknown[]): SmsIngestResult {
  const result: SmsIngestResult = { received: items.length, added: 0, duplicates: 0, paired: 0, rejected: 0, filtered: 0, malformed: 0, ids: [] };
  if (items.length === 0) return result;
  const rulesList = listRules(db);
  let changed = false;

  db.transaction((tx) => {
    for (const raw of items) {
      const sms = coerceSms(raw);
      if (!sms) {
        result.malformed++;
        continue;
      }
      if (!keepSms(sms.sender, sms.body)) {
        result.filtered++;
        continue;
      }
      const parsed = parseSmsDetailed(sms.body);
      if (!parsed.ok) {
        result.rejected++;
        continue;
      }
      const txn = parsed.txn;
      const receivedDay = localDay(sms.receivedAt);
      const occurredOn = txn.occurredOn && txn.occurredOn <= receivedDay ? txn.occurredOn : receivedDay;
      const dedupeKey = smsDedupeKey(txn, sms);
      const myChannel = `sms:${sms.sender.toUpperCase()}`;

      if (tx.select({ id: drafts.id }).from(drafts).where(eq(drafts.dedupeKey, dedupeKey)).get()) {
        result.duplicates++;
        continue;
      }

      const since = new Date(sms.receivedAt - LOOKBACK_MS).toISOString();
      const candidates = tx
        .select()
        .from(drafts)
        .where(and(eq(drafts.direction, txn.direction), eq(drafts.amountMinor, txn.amountMinor), gte(drafts.createdAt, since)))
        .all();
      const distance = (d: (typeof candidates)[number]) => {
        const t = parsePayload(d.payloadJson).postedAt;
        return typeof t === 'number' ? Math.abs(t - sms.receivedAt) : Number.MAX_SAFE_INTEGER;
      };
      const twin = [...candidates].sort((a, b) => distance(a) - distance(b)).find((d) => {
        const p = parsePayload(d.payloadJson);
        if (p.pairedWith?.length) return false;
        if (channelOf(d) === myChannel) return false;
        if (typeof p.postedAt === 'number') return Math.abs(p.postedAt - sms.receivedAt) <= SMS_TWIN_WINDOW_MS;
        return d.occurredOn === occurredOn;
      });
      if (twin) {
        const p = parsePayload(twin.payloadJson);
        tx.update(drafts)
          .set({
            payloadJson: JSON.stringify({ ...p, pairedWith: [...(p.pairedWith ?? []), dedupeKey] }),
            merchant: twin.merchant ?? txn.merchant,
            reference: twin.reference ?? txn.reference,
            account: twin.account ?? txn.account,
          })
          .where(eq(drafts.id, twin.id))
          .run();
        result.paired++;
        changed = true;
        continue;
      }

      const id = uuidv7();
      const sug = suggestion(db, txn, rulesList);
      const payload: SmsPayload = { via: 'sms', sender: sms.sender, postedAt: sms.receivedAt };
      tx.insert(drafts)
        .values({
          id,
          source: 'sms',
          direction: txn.direction,
          rawText: txn.rawText,
          amountMinor: txn.amountMinor,
          currency: txn.currency,
          merchant: txn.merchant,
          occurredOn,
          reference: txn.reference,
          account: txn.account,
          suggestedCategoryId: sug.categoryId,
          suggestedGroupId: sug.groupId,
          payloadJson: JSON.stringify(payload),
          dedupeKey,
          createdAt: new Date(sms.receivedAt).toISOString(),
        })
        .run();
      result.added++;
      result.ids.push(id);
      changed = true;
    }
  });
  if (changed) emitChange('drafts');
  return result;
}

/** Anything with the native module's drainQueue (a fake in tests). */
export interface SmsQueueSource {
  drainQueue(): unknown[];
}

/** Drain the live-capture queue and ingest. A failing drain counts as nothing received. */
export function drainAndIngestSms(db: AppDB, source: SmsQueueSource | null): SmsIngestResult {
  let items: unknown[] = [];
  try {
    const drained = source?.drainQueue();
    items = Array.isArray(drained) ? drained : [];
  } catch (e) {
    console.warn('[sms-capture] drain failed', e);
  }
  return ingestSmsItems(db, items);
}

// ---- one-time inbox backfill ------------------------------------------------------------------

export interface InboxReader {
  readInbox(sinceMs: number, limit: number): Promise<unknown[]>;
}

export interface BackfillResult {
  /** Transaction SMS found in the inbox. */
  found: number;
  /** Of those, new drafts added to the Bills inbox. */
  added: number;
  /** Of those, already in Hisaab (same SMS, or the same payment from another source). */
  alreadyInHisaab: number;
  /** Bank-looking messages that weren't completed transactions (offers, OTPs, failed…). */
  skipped: number;
  finishedAt: string;
  days: number;
}

const BACKFILL_KEY = 'sms_backfill';

export function lastBackfill(db: AppDB): BackfillResult | null {
  const raw = getSetting(db, BACKFILL_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as BackfillResult;
  } catch {
    return null;
  }
}

/**
 * Read the last `days` of transaction SMS from the phone's inbox and add them to the Bills inbox.
 * Idempotent: running it again (or after live capture) adds nothing already there.
 */
export async function runBackfill(
  db: AppDB,
  reader: InboxReader,
  opts: { days?: number; now?: number; pageSize?: number; maxPages?: number; onProgress?: (scanned: number) => void } = {},
): Promise<BackfillResult> {
  const days = opts.days ?? 90;
  const now = opts.now ?? Date.now();
  const pageSize = opts.pageSize ?? 500;
  const maxPages = opts.maxPages ?? 20;
  let since = now - days * 24 * 60 * 60 * 1000;
  const total = { found: 0, added: 0, alreadyInHisaab: 0, skipped: 0 };
  let scanned = 0;
  for (let page = 0; page < maxPages; page++) {
    const raw = await reader.readInbox(since, pageSize);
    const items = Array.isArray(raw) ? raw : [];
    if (items.length === 0) break;
    const r = ingestSmsItems(db, items);
    total.added += r.added;
    total.alreadyInHisaab += r.duplicates + r.paired;
    total.found += r.added + r.duplicates + r.paired;
    total.skipped += r.rejected;
    scanned += items.length;
    opts.onProgress?.(scanned);
    const last = coerceSms(items[items.length - 1]);
    if (items.length < pageSize || !last) break;
    since = last.receivedAt + 1;
  }
  const result: BackfillResult = { ...total, finishedAt: new Date(now).toISOString(), days };
  setSetting(db, BACKFILL_KEY, JSON.stringify(result));
  return result;
}

/** Drafts that came from captured bank SMS (for the settings screen). */
export function smsCapturedCount(db: AppDB): number {
  return db.get<{ n: number }>(sql`SELECT COUNT(*) AS n FROM drafts WHERE instr(payload_json, '"via":"sms"') > 0`)?.n ?? 0;
}
