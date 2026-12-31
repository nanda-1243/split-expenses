/**
 * Captured payment notifications → Bills inbox drafts. Pure TypeScript + SQLite (no native
 * imports), so it runs in tests and in the background task alike.
 *
 * Dedupe, in order:
 *  1. Exact: a UPI reference gives the same key as the bank SMS (`ref:…`), so a transaction
 *     already pasted or captured from SMS is never imported twice. Without a reference the key is
 *     per notification (`n:<pkg>:<postedAt>:<hash>`): two identical "You paid ₹20 to Tea Stall"
 *     notifications are two real payments.
 *  2. Cross-app twin: Google Pay AND the bank's SMS usually announce the same payment, often
 *     without a shared reference. A draft from a DIFFERENT app/source with the same direction and
 *     amount, posted within 15 minutes (or, for pasted SMS without a post time, dated the same
 *     day) and not already paired, is treated as the same transaction, unless both have a UPI number
 *     and the two differ. Each draft pairs at most once, so two separate ₹20 payments still produce
 *     two drafts, and it remembers the key it was paired with, so that notification stays known too.
 */
import { and, eq, gte, sql } from 'drizzle-orm';
import { otherPayment, stableHash, parseSmsDetailed, textNotes, type ParsedTxn, type TextNotes } from '../../domain/sms';
import { suggestFor } from '../../domain/rules';
import { emitChange } from '../../db/events';
import { suggestCategory } from '../../db/queries/merchantLearning';
import { listRules } from '../../db/repo/rules';
import { categories, drafts } from '../../db/schema';
import type { AppDB } from '../../db/types';
import { uuidv7 } from '../../lib/id';
import { appFor } from './apps';

export interface CapturedNotification {
  package: string;
  title: string;
  text: string;
  bigText: string;
  postedAt: number;
}

/** Anything with the native module's drainQueue (a fake in tests). */
export interface CaptureSource {
  drainQueue(): unknown[];
}

export interface CaptureIngestResult {
  drained: number;
  added: number;
  /** Same reference/key already in the inbox. */
  duplicates: number;
  /** Same payment announced by another app (bank SMS + UPI app). */
  paired: number;
  /** Not a completed payment (promo, request, failed, OTP…): discarded, never stored. */
  rejected: number;
  /** Entries with a broken shape. */
  malformed: number;
  ids: string[];
}

/** What we store in drafts.payload_json for notification-sourced drafts. */
export interface CapturePayload extends TextNotes {
  via: 'notification';
  pkg: string;
  app: string;
  postedAt: number;
  pairedWith?: string[];
}

export const TWIN_WINDOW_MS = 15 * 60 * 1000;
const LOOKBACK_MS = 3 * 24 * 60 * 60 * 1000;
const MESSAGING = new Set(['com.google.android.apps.messaging', 'com.samsung.android.messaging']);

const INCOME_HINTS: [RegExp, string][] = [
  [/\bsalary\b|\bsal\b|payroll/i, 'inc_salary'],
  [/refund|reversal|reversed|cashback/i, 'inc_refund'],
  [/interest|dividend/i, 'inc_interest'],
];

const str = (v: unknown) => (typeof v === 'string' ? v : '');

export function coerceCaptured(x: unknown): CapturedNotification | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const pkg = str(o.package);
  const postedAt = typeof o.postedAt === 'number' ? o.postedAt : Number.NaN;
  if (!pkg || !Number.isFinite(postedAt) || postedAt <= 0) return null;
  const n = { package: pkg, title: str(o.title), text: str(o.text), bigText: str(o.bigText), postedAt };
  return notificationText(n) ? n : null;
}

/**
 * The text the SMS parser sees. Messaging apps: the SMS body (the title is just the sender).
 * Payment apps: title + body, because GPay puts "₹250 paid to Swiggy" in the title.
 */
export function notificationText(n: CapturedNotification): string {
  const body = (n.bigText || n.text).trim();
  const title = n.title.trim();
  const joined = MESSAGING.has(n.package) || !title || body.includes(title) ? body : body ? `${title}. ${body}` : title;
  return joined.replace(/\s+/g, ' ').trim();
}

/** Local calendar date (YYYY-MM-DD) of an epoch-ms instant. */
export function localDate(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function parsePayload(json: string | null): Partial<CapturePayload> & { pairedWith?: string[] } {
  if (!json) return {};
  try {
    const v = JSON.parse(json) as unknown;
    return v && typeof v === 'object' ? (v as Partial<CapturePayload>) : {};
  } catch {
    return {};
  }
}

function suggestion(db: AppDB, txn: ParsedTxn, rulesList: ReturnType<typeof listRules>): { categoryId: string | null; groupId: string | null } {
  // Same policy as the paste flow (src/db/repo/drafts.ts).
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

/** Turn already-drained entries into drafts. Never throws on bad input. */
export function ingestCaptured(db: AppDB, items: readonly unknown[]): CaptureIngestResult {
  const result: CaptureIngestResult = { drained: items.length, added: 0, duplicates: 0, paired: 0, rejected: 0, malformed: 0, ids: [] };
  if (items.length === 0) return result;
  const rulesList = listRules(db);
  let changed = false;

  db.transaction((tx) => {
    for (const raw of items) {
      const n = coerceCaptured(raw);
      if (!n) {
        result.malformed++;
        continue;
      }
      const text = notificationText(n);
      const parsed = parseSmsDetailed(text);
      if (!parsed.ok) {
        result.rejected++;
        continue;
      }
      const txn = parsed.txn;
      const postDate = localDate(n.postedAt);
      const occurredOn = txn.occurredOn && txn.occurredOn <= postDate ? txn.occurredOn : postDate;
      const dedupeKey = txn.reference ? `ref:${txn.reference}` : `n:${n.package}:${Math.round(n.postedAt)}:${stableHash(text)}`;

      if (tx.select({ id: drafts.id }).from(drafts).where(eq(drafts.dedupeKey, dedupeKey)).get()) {
        result.duplicates++;
        continue;
      }

      // Cross-app twin (see the header comment).
      const since = new Date(n.postedAt - LOOKBACK_MS).toISOString();
      const candidates = tx
        .select()
        .from(drafts)
        .where(and(eq(drafts.direction, txn.direction), eq(drafts.amountMinor, txn.amountMinor), gte(drafts.createdAt, since)))
        .all();
      if (candidates.some((d) => parsePayload(d.payloadJson).pairedWith?.includes(dedupeKey))) {
        result.duplicates++;
        continue;
      }
      const distance = (d: (typeof candidates)[number]) => {
        const t = parsePayload(d.payloadJson).postedAt;
        return typeof t === 'number' ? Math.abs(t - n.postedAt) : Number.MAX_SAFE_INTEGER;
      };
      const twin = [...candidates].sort((a, b) => distance(a) - distance(b)).find((d) => {
        const p = parsePayload(d.payloadJson);
        if (p.pairedWith?.length || otherPayment(d.reference, txn.reference)) return false;
        const channel = p.via === 'notification' ? `n:${p.pkg}` : `src:${d.source}`;
        if (channel === `n:${n.package}`) return false;
        if (typeof p.postedAt === 'number') return Math.abs(p.postedAt - n.postedAt) <= TWIN_WINDOW_MS;
        return d.occurredOn === occurredOn;
      });
      if (twin) {
        const p = parsePayload(twin.payloadJson);
        tx.update(drafts)
          .set({
            payloadJson: JSON.stringify({ ...p, pairedWith: [...(p.pairedWith ?? []), dedupeKey] }),
            // Fill gaps from the twin: GPay names the payee, the bank SMS has the reference.
            merchant: twin.merchant ?? txn.merchant,
            reference: twin.reference ?? txn.reference,
          })
          .where(eq(drafts.id, twin.id))
          .run();
        result.paired++;
        changed = true;
        continue;
      }

      const id = uuidv7();
      const sug = suggestion(db, txn, rulesList);
      const payload: CapturePayload = { via: 'notification', pkg: n.package, app: appFor(n.package)?.name ?? n.package, postedAt: n.postedAt, ...textNotes(txn.rawText, txn.direction) };
      tx.insert(drafts)
        .values({
          id,
          // DRAFT_SOURCES has no 'notification'; the payload records where it really came from.
          source: 'sms',
          direction: txn.direction,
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
          createdAt: new Date(n.postedAt).toISOString(),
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

/** Drain the native queue (or a fake) and ingest. A failing drain counts as nothing captured. */
export function ingestCapturedNotifications(db: AppDB, source: CaptureSource | null): CaptureIngestResult {
  if (!source) return ingestCaptured(db, []);
  let items: unknown[] = [];
  try {
    const drained = source.drainQueue();
    items = Array.isArray(drained) ? drained : [];
  } catch (e) {
    console.warn('[autocapture] drain failed', e);
  }
  return ingestCaptured(db, items);
}

/** Drafts that came from captured notifications (for the settings screen). */
export function capturedDraftCount(db: AppDB): number {
  return db.get<{ n: number }>(sql`SELECT COUNT(*) AS n FROM drafts WHERE instr(payload_json, '"via":"notification"') > 0`)?.n ?? 0;
}
