import { describe, expect, it } from 'vitest';
import { ingestSmsText, listDrafts } from '../src/db/repo/drafts';
import { ingestCaptured } from '../src/features/autocapture/ingest';
import { isBankSender, keepSms, looksLikeTransaction } from '../src/features/smscapture/filter';
import { drainAndIngestSms, ingestSmsItems, lastBackfill, runBackfill, smsCapturedCount, type CapturedSms } from '../src/features/smscapture/ingest';
import { makeDb } from './helpers';

const T0 = new Date(2026, 11, 18, 10, 0, 0).getTime(); // local time → day 2026-12-18
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const sms = (body: string, at = T0, sender = 'AX-HDFCBK'): CapturedSms => ({ sender, body, receivedAt: at });

const WITH_REF = 'Rs.250.00 debited from A/c XX1234 to swiggy@icici on 18-12-26. UPI Ref 434512345678. Not you? Call 1800';
const WITH_DATE_NO_REF = 'INR 1,499.00 spent on HDFC Bank Card x9876 at AMAZON PAY INDIA on 2026-12-18:19:22:05. Avl Lmt: Rs 1,23,000.00';
const NO_DATE_NO_REF = 'Rs 480.00 debited from A/c XX1234 to VPA zomato@hdfcbank. Avl bal Rs 9,520.00';

describe('filter (mirrors SmsFilter.kt)', () => {
  it('accepts DLT bank headers, never phone numbers or short codes', () => {
    for (const s of ['AX-HDFCBK', 'VM-SBIUPI', 'JD-ICICIT-S', 'BZ-KOTAKB', 'HDFCBK', 'vm-axisbk']) expect(isBankSender(s)).toBe(true);
    for (const s of ['+919876543210', '9876543210', '56767', 'Mom', '', 'AX-HD']) expect(isBankSender(s)).toBe(false);
  });
  it('needs a rupee amount and debit/credit wording; drops OTPs and chats', () => {
    expect(looksLikeTransaction(WITH_REF)).toBe(true);
    expect(looksLikeTransaction('₹500 sent to Asha via UPI')).toBe(true);
    expect(looksLikeTransaction('482913 is the OTP for trxn of INR 2,499.00 at FLIPKART')).toBe(false);
    expect(looksLikeTransaction('Your one time password for Rs 500 payment is 1234')).toBe(false);
    expect(looksLikeTransaction('Hi, are we meeting today?')).toBe(false);
    expect(looksLikeTransaction('Get flat Rs 100 off on your next order')).toBe(false);
    expect(keepSms('+919876543210', WITH_REF)).toBe(false);
  });
});

describe('ingestSmsItems', () => {
  it('adds a draft dated by the SMS, with sender and receive time in the payload', () => {
    const { db } = makeDb();
    const r = ingestSmsItems(db, [sms(WITH_REF)]);
    expect(r).toMatchObject({ added: 1, duplicates: 0, filtered: 0, rejected: 0 });
    const [d] = listDrafts(db);
    expect(d).toMatchObject({ source: 'sms', amountMinor: 25000, direction: 'debit', occurredOn: '2026-12-18', dedupeKey: 'ref:434512345678' });
    expect(JSON.parse(d.payloadJson!)).toMatchObject({ via: 'sms', sender: 'AX-HDFCBK', postedAt: T0 });
    expect(smsCapturedCount(db)).toBe(1);
  });

  it('uses the receive day when the body has no date', () => {
    const { db } = makeDb();
    ingestSmsItems(db, [sms(NO_DATE_NO_REF, T0 - 2 * DAY)]);
    expect(listDrafts(db)[0].occurredOn).toBe('2026-12-16');
  });

  it('filters personal messages, rejects OTP/promos, counts malformed items, never throws', () => {
    const { db } = makeDb();
    const r = ingestSmsItems(db, [
      sms(WITH_REF, T0, '+919812345678'), // a person
      sms('Get FLAT Rs.500 cashback on your next UPI payment of Rs 2000! Offer valid till 31 Dec', T0, 'VM-PAYTMB'), // promo → parser rejects
      sms('Rs 649.00 will be debited from your A/c XX1111 on 15-12-26 towards NETFLIX e-mandate', T0, 'VM-HDFCBK'),
      null,
      { sender: 'AX-HDFCBK' },
      { sender: 'AX-HDFCBK', body: WITH_REF, receivedAt: 'yesterday' },
      42,
    ]);
    expect(r).toMatchObject({ added: 0, filtered: 2, rejected: 1, malformed: 4 });
    expect(listDrafts(db)).toHaveLength(0);
  });

  it('a multipart SMS joined by the native receiver parses as one message', () => {
    const { db } = makeDb();
    const parts = ['Rs.2,340.50 debited from A/c XX3030 on 18/12/2026 towards ', 'DMART AVENUE SUPERMARTS. Ref no 434122223333 - Federal Bank'];
    expect(ingestSmsItems(db, [sms(parts.join(''))]).added).toBe(1);
    expect(listDrafts(db)[0]).toMatchObject({ amountMinor: 234050, reference: '434122223333' });
  });

  it('is idempotent: the same SMS from live capture and backfill is one draft', () => {
    const { db } = makeDb();
    for (const body of [WITH_REF, WITH_DATE_NO_REF, NO_DATE_NO_REF]) {
      expect(ingestSmsItems(db, [sms(body)]).added).toBe(1);
      expect(ingestSmsItems(db, [sms(body, T0 + 3000)])).toMatchObject({ added: 0, duplicates: 1 });
    }
    expect(listDrafts(db)).toHaveLength(3);
  });
});

describe('cross-source dedupe', () => {
  it('pasting the same SMS after capture (or before) adds nothing when it has a ref or a date', () => {
    const { db } = makeDb();
    ingestSmsItems(db, [sms(WITH_REF), sms(WITH_DATE_NO_REF)]);
    expect(ingestSmsText(db, `${WITH_REF}\n\n${WITH_DATE_NO_REF}`, '2026-12-18')).toMatchObject({ added: 0, duplicates: 2 });

    const other = makeDb().db;
    ingestSmsText(other, WITH_REF, '2026-12-18');
    expect(ingestSmsItems(other, [sms(WITH_REF)])).toMatchObject({ added: 0, duplicates: 1 });
  });

  it('pairs with the payment app notification for the same payment (no shared ref), either order', () => {
    const { db } = makeDb();
    ingestCaptured(db, [{ package: 'com.google.android.apps.nbu.paisa.user', title: '₹480 paid to Zomato', text: 'Paid via HDFC Bank ••1234', bigText: '', postedAt: T0 }]);
    expect(ingestSmsItems(db, [sms(NO_DATE_NO_REF, T0 + 2 * MIN)])).toMatchObject({ added: 0, paired: 1 });
    expect(listDrafts(db)).toHaveLength(1);

    const db2 = makeDb().db;
    ingestSmsItems(db2, [sms(NO_DATE_NO_REF, T0)]);
    const r = ingestCaptured(db2, [{ package: 'com.google.android.apps.nbu.paisa.user', title: '₹480 paid to Zomato', text: '', bigText: '', postedAt: T0 + MIN }]);
    expect(r.paired).toBe(1);
    expect(listDrafts(db2)).toHaveLength(1);
  });

  it('matches the same SMS seen by notification capture (messaging app) by UPI ref', () => {
    const { db } = makeDb();
    ingestCaptured(db, [{ package: 'com.google.android.apps.messaging', title: 'HDFC Bank', text: WITH_REF, bigText: '', postedAt: T0 }]);
    expect(ingestSmsItems(db, [sms(WITH_REF, T0 + 1000)])).toMatchObject({ added: 0, duplicates: 1 });
  });

  it('two separate ₹480 payments 2 hours apart stay two drafts', () => {
    const { db } = makeDb();
    ingestCaptured(db, [{ package: 'com.google.android.apps.nbu.paisa.user', title: '₹480 paid to Zomato', text: '', bigText: '', postedAt: T0 }]);
    ingestSmsItems(db, [sms(NO_DATE_NO_REF, T0 + 2 * MIN), sms('Rs 480.00 debited from A/c XX1234 to VPA zomato@hdfcbank. Avl bal Rs 9,040.00', T0 + 120 * MIN)]);
    expect(listDrafts(db)).toHaveLength(2);
  });
});

describe('live queue + backfill', () => {
  it('drains the native queue; a throwing drain counts as nothing', () => {
    const { db } = makeDb();
    expect(drainAndIngestSms(db, { drainQueue: () => [sms(WITH_REF)] }).added).toBe(1);
    expect(drainAndIngestSms(db, { drainQueue: () => { throw new Error('boom'); } })).toMatchObject({ received: 0, added: 0 });
    expect(drainAndIngestSms(db, null).received).toBe(0);
  });

  it('pages through the inbox, is idempotent, and remembers the result', async () => {
    const { db } = makeDb();
    const now = T0;
    const inbox: CapturedSms[] = Array.from({ length: 23 }, (_, i) =>
      sms(`Rs ${100 + i}.00 debited from A/c XX1234 to VPA shop${i}@ybl on ${String(1 + (i % 17)).padStart(2, '0')}-12-26. UPI Ref 4345000000${String(i).padStart(2, '0')}`, now - (30 - i) * DAY),
    );
    inbox.push(sms('Hi, call me', now - DAY, '+919812345678')); // never returned by native, filtered anyway
    const reader = {
      calls: 0,
      async readInbox(since: number, limit: number) {
        this.calls++;
        return inbox.filter((m) => m.receivedAt >= since).sort((a, b) => a.receivedAt - b.receivedAt).slice(0, limit);
      },
    };
    let progress = 0;
    const first = await runBackfill(db, reader, { now, days: 90, pageSize: 10, onProgress: (n) => (progress = n) });
    expect(first).toMatchObject({ found: 23, added: 23, alreadyInHisaab: 0, days: 90 });
    expect(reader.calls).toBe(3);
    expect(progress).toBe(24);
    expect(lastBackfill(db)).toMatchObject({ found: 23, added: 23 });

    const again = await runBackfill(db, reader, { now, days: 90, pageSize: 10 });
    expect(again).toMatchObject({ found: 23, added: 0, alreadyInHisaab: 23 });
    expect(listDrafts(db)).toHaveLength(23);
  });

  it('only looks back the requested number of days', async () => {
    const { db } = makeDb();
    const reader = { readInbox: async (since: number) => [sms(WITH_REF, T0 - 100 * DAY), sms(WITH_DATE_NO_REF, T0 - DAY)].filter((m) => m.receivedAt >= since) };
    const r = await runBackfill(db, reader, { now: T0, days: 90 });
    expect(r.found).toBe(1);
  });
});
