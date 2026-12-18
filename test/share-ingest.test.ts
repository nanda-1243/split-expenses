import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { ingestSmsText, listDrafts, markDraftResolved } from '../src/db/repo/drafts';
import { drafts } from '../src/db/schema';
import { ingestCaptured } from '../src/features/autocapture/ingest';
import { ingestShared } from '../src/features/share/ingest';
import { makeDb } from './helpers';

const TODAY = '2026-12-18';
const SWIGGY = { text: 'Your order from Meghana Foods\nOrder ID: 178234567890\nOrdered on 16 Dec 2026\nItem Total ₹638\nGrand Total ₹588.90', subject: 'Your Swiggy order' };

describe('ingestShared', () => {
  it('adds an order as a share draft with merchant, date and a food category', () => {
    const { db } = makeDb();
    const r = ingestShared(db, SWIGGY, TODAY);
    expect(r.status).toBe('added');
    const d = db.select().from(drafts).where(eq(drafts.id, r.draftId!)).get()!;
    expect(d).toMatchObject({ source: 'share', direction: 'debit', amountMinor: 58890, merchant: 'Swiggy', occurredOn: '2026-12-16', reference: '178234567890', suggestedCategoryId: 'cat_food', dedupeKey: 'share:swiggy:178234567890' });
    expect(JSON.parse(d.payloadJson!)).toMatchObject({ via: 'share', kind: 'order' });
  });

  it('sharing the same order again is a duplicate', () => {
    const { db } = makeDb();
    const a = ingestShared(db, SWIGGY, TODAY);
    const b = ingestShared(db, { ...SWIGGY, text: `${SWIGGY.text}\n\nForwarded` }, TODAY);
    expect(b).toMatchObject({ status: 'duplicate', draftId: a.draftId });
    expect(listDrafts(db)).toHaveLength(1);
  });

  it('a shared bank SMS dedupes against the same SMS already pasted (shared ref: key)', () => {
    const { db } = makeDb();
    const sms = 'Rs.480.00 debited from A/c XX1234 on 16-12-26 to VPA zomato@hdfcbank. UPI Ref 434598761234';
    ingestSmsText(db, sms, TODAY);
    expect(ingestShared(db, { text: sms }, TODAY).status).toBe('duplicate');
    expect(listDrafts(db)).toHaveLength(1);
  });

  it('enriches the bank SMS twin (same amount + day) with the brand and order id', () => {
    const { db } = makeDb();
    ingestSmsText(db, 'Rs 588.90 debited from A/c XX1234 on 16-12-26 to VPA swiggy.stores@axisbank. UPI Ref 434500001111', TODAY);
    const r = ingestShared(db, SWIGGY, TODAY);
    expect(r.status).toBe('enriched');
    const all = listDrafts(db);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ merchant: 'Swiggy', reference: '434500001111', suggestedCategoryId: 'cat_food' });
    expect(JSON.parse(all[0].payloadJson!).pairedWith).toEqual(['share:swiggy:178234567890']);
    // The twin is used up: a second, different order of the same amount that day is new.
    expect(ingestShared(db, { ...SWIGGY, text: SWIGGY.text.replace('178234567890', '178234567899') }, TODAY).status).toBe('added');
  });

  it('enriches a payment-app notification twin too', () => {
    const { db } = makeDb();
    const T = new Date(2026, 11, 16, 20, 45).getTime();
    ingestCaptured(db, [{ package: 'com.google.android.apps.nbu.paisa.user', title: '₹588.90 paid to Swiggy', text: 'Paid via HDFC Bank', bigText: '', postedAt: T }]);
    expect(ingestShared(db, SWIGGY, TODAY).status).toBe('enriched');
    expect(listDrafts(db)).toHaveLength(1);
  });

  it('an already-added twin means the purchase is recorded: duplicate, nothing changes', () => {
    const { db } = makeDb();
    const s = ingestSmsText(db, 'Rs 588.90 debited from A/c XX1234 on 16-12-26 to VPA swiggy@axisbank. UPI Ref 434500002222', TODAY);
    markDraftResolved(db, s.ids[0], 'added');
    expect(ingestShared(db, SWIGGY, TODAY)).toMatchObject({ status: 'duplicate', draftId: s.ids[0] });
    expect(listDrafts(db)).toHaveLength(0);
  });

  it('does not pair across direction, amount or day', () => {
    const { db } = makeDb();
    ingestSmsText(db, 'Rs 588.00 debited from A/c XX1234 on 16-12-26 to VPA swiggy@axisbank. UPI Ref 434500003333', TODAY);
    ingestSmsText(db, 'Rs 588.90 debited from A/c XX1234 on 15-12-26 to VPA swiggy@axisbank. UPI Ref 434500004444', TODAY);
    expect(ingestShared(db, SWIGGY, TODAY).status).toBe('added');
    expect(listDrafts(db)).toHaveLength(3);
  });

  it('refunds become credit drafts categorised as refunds', () => {
    const { db } = makeDb();
    const r = ingestShared(db, { text: 'Refund of ₹349.00 has been initiated for order 178234567890.', subject: 'Swiggy refund' }, TODAY);
    expect(r.status).toBe('added');
    expect(db.select().from(drafts).where(eq(drafts.id, r.draftId!)).get()).toMatchObject({ direction: 'credit', amountMinor: 34900, suggestedCategoryId: 'inc_refund' });
  });

  it('unrecognized text creates nothing', () => {
    const { db } = makeDb();
    expect(ingestShared(db, { text: 'Flat ₹150 OFF on orders above ₹499! Use code FEAST150.' }, TODAY)).toEqual({ status: 'unrecognized' });
    expect(ingestShared(db, { text: '' }, TODAY).status).toBe('unrecognized');
    expect(listDrafts(db)).toHaveLength(0);
  });

  it('a user rule beats the keyword guess', async () => {
    const { db } = makeDb();
    const { saveRule } = await import('../src/db/repo/rules');
    saveRule(db, { pattern: 'swiggy', categoryId: 'cat_entertainment', groupId: null, enabled: true });
    const r = ingestShared(db, SWIGGY, TODAY);
    expect(db.select().from(drafts).where(eq(drafts.id, r.draftId!)).get()?.suggestedCategoryId).toBe('cat_entertainment');
  });
});

describe('pasting the bank SMS after sharing the order', () => {
  it('enriches the shared draft instead of adding a second one', () => {
    const { db } = makeDb();
    const r = ingestShared(db, { text: 'Your Swiggy order #12345 is confirmed. Grand Total: ₹480.00', subject: null, receivedAt: Date.UTC(2026, 11, 18, 6) }, '2026-12-18');
    expect(r.status).toBe('added');
    const sms = ingestSmsText(db, 'Rs 480.00 debited from A/c XX1234 on 18-12-26 to VPA swiggy@icici. UPI Ref 434598761111', '2026-12-18');
    expect(sms).toMatchObject({ added: 0, duplicates: 1 });
    const pending = listDrafts(db);
    expect(pending).toHaveLength(1);
    expect(pending[0].reference).toBeTruthy();
  });
});
