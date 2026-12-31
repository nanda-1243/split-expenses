/**
 * Text shared to Hisaab → a Bills inbox draft (pure TypeScript + SQLite, no native imports).
 *
 * Dedupe, in order:
 *  1. Exact key: an order id gives "share:<merchant>:<orderId>"; a bank/UPI text keeps the SMS
 *     inbox's "ref:<UPI ref>" key, so a shared SMS and a pasted/captured one never duplicate.
 *  2. Cross-source twin: the same payment is often already in the inbox from the bank SMS, a
 *     payment-app notification or a bank statement (same direction, amount and day). Then the
 *     shared text only enriches that draft (brand name, category, order id) instead of adding a
 *     second one. An already-added twin means the purchase is recorded: reported as duplicate.
 *     Two UPI numbers that differ are two payments, never twins (an order has its own number, so it can be).
 */
import { and, eq } from 'drizzle-orm';
import { parseSharedText, type SharedTxn } from '../../domain/orderText';
import { otherPayment, textNotes, type TextNotes } from '../../domain/sms';
import { emitChange } from '../../db/events';
import { suggestCategory } from '../../db/queries/merchantLearning';
import { listRules } from '../../db/repo/rules';
import { drafts } from '../../db/schema';
import type { AppDB } from '../../db/types';
import { uuidv7 } from '../../lib/id';

export interface SharedPayload {
  text: string;
  subject?: string | null;
  receivedAt?: number;
}

export type ShareStatus = 'added' | 'duplicate' | 'enriched' | 'unrecognized';

export interface ShareIngestResult {
  status: ShareStatus;
  draftId?: string;
  txn?: SharedTxn;
}

interface SharePayloadJson extends TextNotes {
  via: 'share';
  kind: SharedTxn['kind'];
}

function parsePayload(json: string | null): Record<string, unknown> & { pairedWith?: string[] } {
  if (!json) return {};
  try {
    const v = JSON.parse(json) as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const INCOME_REFUND = 'inc_refund';

export function ingestShared(db: AppDB, payload: SharedPayload, today: string): ShareIngestResult {
  const txn = parseSharedText(payload.text ?? '', payload.subject ?? null, today);
  if (!txn) return { status: 'unrecognized' };

  const rulesList = listRules(db);
  const sug =
    txn.direction === 'credit'
      ? { categoryId: /refund|refunded/i.test(txn.rawText) ? INCOME_REFUND : null, groupId: null }
      : suggestCategory(db, rulesList, txn.merchant, txn.rawText);

  let result: ShareIngestResult = { status: 'unrecognized' };
  db.transaction((tx) => {
    const existing = tx.select().from(drafts).where(eq(drafts.dedupeKey, txn.dedupeKey)).get();
    if (existing) {
      result = { status: 'duplicate', draftId: existing.id, txn };
      return;
    }

    const alike = tx
      .select()
      .from(drafts)
      .where(and(eq(drafts.direction, txn.direction), eq(drafts.amountMinor, txn.amountMinor), eq(drafts.occurredOn, txn.occurredOn)))
      .all();
    const told = alike.find((d) => parsePayload(d.payloadJson).pairedWith?.includes(txn.dedupeKey));
    if (told) {
      result = { status: 'duplicate', draftId: told.id, txn };
      return;
    }
    const twin = alike.find(
      (d) => d.source !== 'share' && d.status !== 'dismissed' && !parsePayload(d.payloadJson).pairedWith?.length && !(txn.kind !== 'order' && otherPayment(d.reference, txn.reference)),
    );
    if (twin) {
      if (twin.status === 'added') {
        result = { status: 'duplicate', draftId: twin.id, txn };
        return;
      }
      const p = parsePayload(twin.payloadJson);
      tx.update(drafts)
        .set({
          payloadJson: JSON.stringify({ ...p, pairedWith: [txn.dedupeKey], shared: { kind: txn.kind, merchant: txn.merchant, reference: txn.reference } }),
          // An order's brand ("Swiggy") reads better than a bank narration ("SWIGGY LIMITED").
          merchant: txn.kind === 'order' && txn.merchant ? txn.merchant : (twin.merchant ?? txn.merchant),
          reference: twin.reference ?? txn.reference,
          suggestedCategoryId: twin.suggestedCategoryId ?? sug.categoryId,
          suggestedGroupId: twin.suggestedGroupId ?? sug.groupId,
        })
        .where(eq(drafts.id, twin.id))
        .run();
      result = { status: 'enriched', draftId: twin.id, txn };
      return;
    }

    const id = uuidv7();
    const json: SharePayloadJson = { via: 'share', kind: txn.kind, ...(txn.kind === 'payment' ? textNotes(txn.rawText, txn.direction) : {}) };
    tx.insert(drafts)
      .values({
        id,
        source: 'share',
        direction: txn.direction,
        amountMinor: txn.amountMinor,
        currency: txn.currency,
        merchant: txn.merchant,
        occurredOn: txn.occurredOn,
        reference: txn.reference,
        account: txn.account,
        suggestedCategoryId: sug.categoryId,
        suggestedGroupId: sug.groupId,
        payloadJson: JSON.stringify(json),
        dedupeKey: txn.dedupeKey,
        createdAt: new Date(payload.receivedAt ?? Date.now()).toISOString(),
      })
      .run();
    result = { status: 'added', draftId: id, txn };
  });
  if (result.status === 'added' || result.status === 'enriched') emitChange('drafts');
  return result;
}
