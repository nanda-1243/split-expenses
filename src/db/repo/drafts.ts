/**
 * Bills inbox: detected-but-unconfirmed transactions (pasted/auto-read SMS,
 * "remind me" recurring bills). Device-local by design: raw SMS text never
 * syncs. The unique dedupe_key makes every import idempotent.
 */
import { format } from 'date-fns';
import { and, desc, eq, inArray, lt, ne, sql } from 'drizzle-orm';
import { suggestFor } from '../../domain/rules';
import { suggestCategory } from '../queries/merchantLearning';
import { clockAt } from '../../domain/clock';
import { otherPayment, parseSmsBatch, type ParsedTxn } from '../../domain/sms';
import { nowIso } from '../../lib/dates';
import { uuidv7 } from '../../lib/id';
import { emitChange } from '../events';
import { categories, drafts, type Draft } from '../schema';
import type { AppDB } from '../types';
import { listRules } from './rules';

/**
 * Contract shared by the Bills inbox and the expense/income editors: after a
 * draft is turned into a real expense/income (or dismissed), resolve it.
 */
export function markDraftResolved(db: AppDB, id: string, status: 'added' | 'dismissed', resultId?: string) {
  resolveDrafts(db, [{ id, resultId }], status);
}

/** Many at once (a whole month, "link all"): one write, one redraw. The text of a message goes with it. */
export function resolveDrafts(db: AppDB, items: readonly { id: string; resultId?: string }[], status: 'added' | 'dismissed') {
  if (items.length === 0) return;
  db.transaction((tx) => {
    for (const { id, resultId } of items) tx.update(drafts).set({ status, resultId: resultId ?? null }).where(eq(drafts.id, id)).run();
    // Also catches the ones dealt with before this wiped them.
    tx.update(drafts).set({ rawText: null }).where(and(ne(drafts.status, 'pending'), sql`${drafts.rawText} IS NOT NULL`)).run();
  });
  emitChange('drafts');
}

/** What payload_json holds about a message, whichever way it came in. */
export interface DraftNotes {
  via?: string;
  /** Who sent the text. */
  sender?: string;
  /** The app that posted the notification, and its name. */
  pkg?: string;
  app?: string;
  /** The instant it arrived (ms). */
  postedAt?: number;
  /** Keys of other messages about this same payment. */
  pairedWith?: string[];
  /** Entries it is not, the person said. */
  notSame?: string[];
  /** Messages it has nothing to do with, the person said. */
  apart?: string[];
  /** It's linked to an entry, and the person said that nothing else belongs to that. */
  whole?: boolean;
}

export function draftNotes(d: Pick<Draft, 'payloadJson'>): DraftNotes {
  try {
    const v = JSON.parse(d.payloadJson ?? 'null') as unknown;
    return v && typeof v === 'object' ? (v as DraftNotes) : {};
  } catch {
    return {}; // old or hand-edited
  }
}

/** Write something down about a message, beside what is already known about it. */
export function noteOnDraft(db: Pick<AppDB, 'select' | 'update'>, id: string, more: Partial<DraftNotes>): void {
  const d = db.select({ payloadJson: drafts.payloadJson }).from(drafts).where(eq(drafts.id, id)).get();
  if (!d) return;
  const next = JSON.stringify({ ...draftNotes(d), ...more });
  if (next !== (d.payloadJson ?? '{}')) db.update(drafts).set({ payloadJson: next }).where(eq(drafts.id, id)).run();
}

export interface IngestResult {
  added: number;
  duplicates: number;
  rejected: number;
  ids: string[];
}

const INCOME_HINTS: [RegExp, string][] = [
  [/\bsalary\b|\bsal\b|payroll/i, 'inc_salary'],
  [/refund|reversal|reversed|cashback/i, 'inc_refund'],
  [/interest|dividend/i, 'inc_interest'],
];

function suggestedCategory(db: AppDB, txn: ParsedTxn, rulesList: ReturnType<typeof listRules>): { categoryId: string | null; groupId: string | null } {
  if (txn.direction === 'credit') {
    // User rules only apply to credits when they point at an income category.
    const s = suggestFor(rulesList, txn.merchant, txn.rawText);
    const kind = s.categoryId ? db.select({ kind: categories.kind }).from(categories).where(eq(categories.id, s.categoryId)).get()?.kind : undefined;
    if (s.ruleId && kind === 'income') return { categoryId: s.categoryId, groupId: null };
    for (const [re, id] of INCOME_HINTS) if (re.test(txn.rawText)) return { categoryId: id, groupId: null };
    return { categoryId: null, groupId: null };
  }
  // Rule > learned history for this merchant > keyword guess.
  const s = suggestCategory(db, rulesList, txn.merchant, txn.rawText);
  return { categoryId: s.categoryId, groupId: s.groupId };
}

/**
 * Parse pasted SMS text and add each new transaction to the inbox.
 * Dates in the future (mis-parsed) or missing fall back to `today`.
 */
export function ingestSmsText(db: AppDB, text: string, today: string, source: 'paste' | 'sms' = 'paste'): IngestResult {
  const { txns, rejected } = parseSmsBatch(text);
  const result: IngestResult = { added: 0, duplicates: 0, rejected: rejected.length, ids: [] };
  if (txns.length === 0) return result;
  const rulesList = listRules(db);
  const existing = new Set(
    db
      .select({ k: drafts.dedupeKey })
      .from(drafts)
      .where(inArray(drafts.dedupeKey, txns.map((t) => t.dedupeKey)))
      .all()
      .map((r) => r.k),
  );
  db.transaction((tx) => {
    for (const t of txns) {
      if (existing.has(t.dedupeKey)) {
        result.duplicates++;
        continue;
      }
      existing.add(t.dedupeKey);
      const occurredOn = t.occurredOn && t.occurredOn <= today ? t.occurredOn : today;
      // Cross-app twin, mirroring features/autocapture/ingest.ts: the payment app's notification
      // was captured first and this is the bank's SMS for the same payment (often no shared
      // reference). Same direction + amount + day, not yet paired → enrich that draft instead.
      // Two UPI numbers that differ are two payments.
      const alike = tx
        .select()
        .from(drafts)
        .where(and(eq(drafts.direction, t.direction), eq(drafts.amountMinor, t.amountMinor), eq(drafts.occurredOn, occurredOn)))
        .all();
      if (alike.some((d) => draftNotes(d).pairedWith?.includes(t.dedupeKey))) {
        result.duplicates++;
        continue;
      }
      const twin = alike.find((d) => {
        const p = draftNotes(d);
        // Captured automatically (payment-app notification or bank SMS) or shared into Hisaab.
        return (p.via === 'notification' || p.via === 'sms' || p.via === 'share') && !p.pairedWith?.length && !otherPayment(d.reference, t.reference);
      });
      if (twin) {
        const p = draftNotes(twin);
        tx.update(drafts)
          .set({
            payloadJson: JSON.stringify({ ...p, pairedWith: [t.dedupeKey] }),
            merchant: twin.merchant ?? t.merchant,
            reference: twin.reference ?? t.reference,
            account: twin.account ?? t.account,
          })
          .where(eq(drafts.id, twin.id))
          .run();
        result.duplicates++;
        continue;
      }
      const id = uuidv7();
      const sug = suggestedCategory(db, t, rulesList);
      tx.insert(drafts)
        .values({
          id,
          source,
          direction: t.direction,
          rawText: t.rawText,
          amountMinor: t.amountMinor,
          currency: t.currency,
          merchant: t.merchant,
          occurredOn,
          reference: t.reference,
          account: t.account,
          suggestedCategoryId: sug.categoryId,
          suggestedGroupId: sug.groupId,
          dedupeKey: t.dedupeKey,
          createdAt: nowIso(),
        })
        .run();
      result.added++;
      result.ids.push(id);
    }
  });
  if (result.added) emitChange('drafts');
  return result;
}

export interface DraftListItem extends Draft {
  categoryName: string | null;
  categoryIcon: string | null;
}

export function listDrafts(db: AppDB, status: Draft['status'] = 'pending'): DraftListItem[] {
  return db
    .select({ d: drafts, categoryName: categories.name, categoryIcon: categories.icon })
    .from(drafts)
    .leftJoin(categories, eq(categories.id, drafts.suggestedCategoryId))
    .where(eq(drafts.status, status))
    .orderBy(desc(drafts.occurredOn), desc(drafts.createdAt))
    .all()
    .map((r) => ({ ...r.d, categoryName: r.categoryName, categoryIcon: r.categoryIcon }));
}

export function countPendingDrafts(db: AppDB): number {
  return db.get<{ n: number }>(sql`SELECT COUNT(*) AS n FROM drafts WHERE status = 'pending'`)?.n ?? 0;
}

export function getDraft(db: AppDB, id: string): Draft | undefined {
  return db.select().from(drafts).where(eq(drafts.id, id)).get();
}

/**
 * When the payment happened, if the phone knows: a captured bank SMS or payment-app notification arrives
 * with the payment. null for pasted, shared and recurring drafts, and when the text names another day.
 */
export function draftTime(d: Pick<Draft, 'occurredOn' | 'payloadJson'>): string | null {
  const at = draftInstant(d);
  return at === null ? null : clockAt(at);
}

/** The same moment in milliseconds, to see how far apart two payments were. */
export function draftInstant(d: Pick<Draft, 'occurredOn' | 'payloadJson'>): number | null {
  const { via, postedAt } = draftNotes(d);
  if ((via !== 'sms' && via !== 'notification') || typeof postedAt !== 'number') return null;
  return format(postedAt, 'yyyy-MM-dd') === d.occurredOn ? postedAt : null;
}

export function dismissDrafts(db: AppDB, ids: readonly string[]) {
  resolveDrafts(db, ids.map((id) => ({ id })), 'dismissed');
}

export const dismissDraft = (db: AppDB, id: string) => dismissDrafts(db, [id]);

/** Undo a dismissal or a link. */
export function restoreDrafts(db: AppDB, ids: readonly string[]) {
  db.transaction((tx) => {
    for (const id of ids) {
      tx.update(drafts).set({ status: 'pending', resultId: null }).where(eq(drafts.id, id)).run();
      noteOnDraft(tx, id, { whole: undefined }); // that was about the entry it was linked to
    }
  });
  emitChange('drafts');
}

export const restoreDraft = (db: AppDB, id: string) => restoreDrafts(db, [id]);

/**
 * Housekeeping for resolved drafts: scrub raw SMS text (privacy) but keep the
 * row so its dedupe key still blocks re-imports; rows older than
 * `retainDays` are removed entirely. That has to stay longer than the furthest
 * an import reaches back (a year), or a dismissed message comes back as new.
 */
export function clearResolved(db: AppDB, today: string, retainDays = 800): { scrubbed: number; deleted: number } {
  const cutoff = new Date(Date.parse(`${today}T00:00:00Z`) - retainDays * 86_400_000).toISOString().slice(0, 10);
  const resolved = ne(drafts.status, 'pending');
  const deleted = db.delete(drafts).where(and(resolved, lt(drafts.occurredOn, cutoff))).run();
  const scrubbed = db.update(drafts).set({ rawText: null }).where(and(resolved, sql`${drafts.rawText} IS NOT NULL`)).run();
  emitChange('drafts');
  return { scrubbed: changes(scrubbed), deleted: changes(deleted) };
}

/** Row count from a run() result across drivers (better-sqlite3: changes; expo-sqlite: changes). */
function changes(r: unknown): number {
  const o = r as { changes?: number; rowsAffected?: number } | undefined;
  return o?.changes ?? o?.rowsAffected ?? 0;
}
