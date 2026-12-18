import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { ingestSmsText, listDrafts } from '../src/db/repo/drafts';
import { drafts } from '../src/db/schema';
import {
  capturedDraftCount,
  ingestCaptured,
  ingestCapturedNotifications,
  localDate,
  notificationText,
  TWIN_WINDOW_MS,
  type CapturedNotification,
} from '../src/features/autocapture/ingest';
import { makeDb } from './helpers';

const GPAY = 'com.google.android.apps.nbu.paisa.user';
const PHONEPE = 'com.phonepe.app';
const MESSAGES = 'com.google.android.apps.messaging';
const T0 = new Date(2026, 11, 18, 10, 0, 0).getTime(); // local time, so localDate(T0) is 2026-12-18
const MIN = 60_000;

const gpay = (amount: number, to: string, at: number): CapturedNotification => ({
  package: GPAY, title: `₹${amount} paid to ${to}`, text: 'Paid via HDFC Bank ••1234', bigText: '', postedAt: at,
});
const bankSms = (body: string, at: number): CapturedNotification => ({ package: MESSAGES, title: 'HDFC Bank', text: body, bigText: '', postedAt: at });
const payloadOf = (json: string | null) => (json ? (JSON.parse(json) as Record<string, unknown>) : {});

describe('notificationText', () => {
  it('payment apps: title + body; messaging apps: the SMS body only', () => {
    expect(notificationText(gpay(250, 'Swiggy', T0))).toBe('₹250 paid to Swiggy. Paid via HDFC Bank ••1234');
    expect(notificationText(bankSms('Rs 250.00 debited\nfrom A/c XX1234', T0))).toBe('Rs 250.00 debited from A/c XX1234');
  });
  it('prefers bigText and does not repeat a title already in the body', () => {
    expect(notificationText({ package: PHONEPE, title: 'Paid ₹349', text: 'short', bigText: 'Paid ₹349 to Zomato Ltd', postedAt: T0 })).toBe('Paid ₹349 to Zomato Ltd');
  });
  it('localDate uses the phone’s calendar day', () => {
    expect(localDate(T0)).toBe('2026-12-18');
  });
});

describe('ingestCaptured', () => {
  it('turns a Google Pay notification into an inbox draft dated by its post time', () => {
    const { db } = makeDb();
    const r = ingestCaptured(db, [gpay(250, 'Swiggy', T0)]);
    expect(r).toMatchObject({ drained: 1, added: 1, duplicates: 0, paired: 0, rejected: 0, malformed: 0 });
    const [d] = listDrafts(db);
    expect(d).toMatchObject({ source: 'sms', direction: 'debit', amountMinor: 25000, merchant: 'Swiggy', occurredOn: '2026-12-18', status: 'pending' });
    expect(payloadOf(d.payloadJson)).toMatchObject({ via: 'notification', pkg: GPAY, app: 'Google Pay', postedAt: T0 });
    expect(d.suggestedCategoryId).toBe('cat_food');
    expect(capturedDraftCount(db)).toBe(1);
  });

  it('the same notification drained twice is imported once', () => {
    const { db } = makeDb();
    ingestCaptured(db, [gpay(250, 'Swiggy', T0)]);
    expect(ingestCaptured(db, [gpay(250, 'Swiggy', T0)])).toMatchObject({ added: 0, duplicates: 1 });
    expect(listDrafts(db)).toHaveLength(1);
  });

  it('two identical payments at different times are two drafts (₹20 tea, twice)', () => {
    const { db } = makeDb();
    const r = ingestCaptured(db, [gpay(20, 'Tea Stall', T0), gpay(20, 'Tea Stall', T0 + 3 * 60 * MIN)]);
    expect(r.added).toBe(2);
  });

  it('a UPI reference already pasted from SMS is a duplicate', () => {
    const { db } = makeDb();
    ingestSmsText(db, 'Sent Rs.1000.00 From HDFC Bank A/C *4321 To RAVI On 18/12/26 Ref 434512345699', '2026-12-18');
    const r = ingestCaptured(db, [{ package: PHONEPE, title: 'Sent ₹1,000 to Ravi', text: 'UPI Ref No 434512345699', bigText: '', postedAt: T0 }]);
    expect(r).toMatchObject({ added: 0, duplicates: 1 });
    expect(listDrafts(db)).toHaveLength(1);
  });

  it('bank SMS + Google Pay for one payment become one draft, enriched with the payee', () => {
    const { db } = makeDb();
    const r = ingestCaptured(db, [
      bankSms('Rs 250.00 debited from A/c XX1234 on 18-12-26. UPI Ref 434599990000', T0),
      gpay(250, 'Swiggy', T0 + 2 * MIN),
    ]);
    expect(r).toMatchObject({ added: 1, paired: 1 });
    const [d] = listDrafts(db);
    expect(d).toMatchObject({ amountMinor: 25000, reference: '434599990000', merchant: 'Swiggy' });
    expect(payloadOf(d.payloadJson).pairedWith).toHaveLength(1);
  });

  it('pairs each draft at most once: a second same-amount payment is its own draft', () => {
    const { db } = makeDb();
    const r = ingestCaptured(db, [
      bankSms('Rs 250.00 debited from A/c XX1234 on 18-12-26. UPI Ref 434599990000', T0),
      gpay(250, 'Swiggy', T0 + 1 * MIN),
      gpay(250, 'Swiggy', T0 + 5 * MIN), // a second order
    ]);
    expect(r).toMatchObject({ added: 2, paired: 1 });
  });

  it('pairs with a pasted SMS (no post time) on the same day', () => {
    const { db } = makeDb();
    ingestSmsText(db, 'Rs 480.00 debited from A/c XX1234 on 18-12-26 to VPA zomato@hdfcbank', '2026-12-18');
    expect(ingestCaptured(db, [gpay(480, 'Zomato', T0)])).toMatchObject({ added: 0, paired: 1 });
  });

  it('does not pair outside the time window, across directions, or within one app', () => {
    const { db } = makeDb();
    const r = ingestCaptured(db, [
      bankSms('Rs 250.00 debited from A/c XX1234 on 18-12-26', T0),
      gpay(250, 'Swiggy', T0 + TWIN_WINDOW_MS + MIN), // too late
      { package: GPAY, title: 'Asha paid you ₹250', text: '', bigText: '', postedAt: T0 + MIN }, // credit
    ]);
    expect(r).toMatchObject({ added: 3, paired: 0 });
    const r2 = ingestCaptured(db, [gpay(99, 'A', T0), gpay(99, 'A', T0 + MIN)]); // same app twice = two payments
    expect(r2).toMatchObject({ added: 2, paired: 0 });
  });

  it('discards non-payments without storing their text', () => {
    const { db } = makeDb();
    const r = ingestCaptured(db, [
      { package: GPAY, title: 'Asha requested ₹300', text: 'Tap to pay', bigText: '', postedAt: T0 },
      { package: PHONEPE, title: 'Payment failed', text: 'Payment of ₹500 to Swiggy failed', bigText: '', postedAt: T0 },
      bankSms('482913 is the OTP for trxn of INR 2,499.00 at FLIPKART. Do not share.', T0),
      { package: GPAY, title: 'Get ₹100 cashback', text: 'on your first bill payment!', bigText: '', postedAt: T0 },
    ]);
    expect(r).toMatchObject({ added: 0, rejected: 4 });
    expect(db.select().from(drafts).all()).toHaveLength(0);
  });

  it('counts malformed entries and still ingests the good ones', () => {
    const { db } = makeDb();
    const r = ingestCaptured(db, [
      null,
      'not an object',
      {},
      { package: GPAY, title: '₹10 paid to X' }, // no postedAt
      { package: GPAY, title: '₹10 paid to X', text: '', bigText: '', postedAt: -5 },
      { package: GPAY, title: '', text: '', bigText: '', postedAt: T0 }, // no text
      { package: 42, title: '₹10 paid to X', postedAt: T0 },
      gpay(10, 'X', T0),
    ]);
    expect(r).toMatchObject({ drained: 8, malformed: 7, added: 1 });
  });

  it('a full native queue (200) plus stragglers is processed in one pass', () => {
    const { db } = makeDb();
    const items = Array.from({ length: 250 }, (_, i) => gpay(100 + i, `Shop ${i}`, T0 + i * 1000));
    expect(ingestCaptured(db, items)).toMatchObject({ drained: 250, added: 250 });
    expect(capturedDraftCount(db)).toBe(250);
  });

  it('a credit gets an income category hint', () => {
    const { db } = makeDb();
    ingestCaptured(db, [{ package: MESSAGES, title: 'SBI', text: 'Your A/C XXXXX123 Credited INR 85,000.00 on 18/12/26 -Salary from ACME TECHNOLOGIES PVT LTD', bigText: '', postedAt: T0 }]);
    const [d] = listDrafts(db);
    expect(d).toMatchObject({ direction: 'credit', amountMinor: 8500000, suggestedCategoryId: 'inc_salary' });
  });

  it('never dates a draft after the notification arrived', () => {
    const { db } = makeDb();
    ingestCaptured(db, [bankSms('Rs 70.00 debited from A/c XX1234 on 25-12-26 to VPA shop@okaxis', T0)]);
    expect(db.select().from(drafts).where(eq(drafts.amountMinor, 7000)).get()?.occurredOn).toBe('2026-12-18');
  });
});

describe('ingestCapturedNotifications (drain + ingest)', () => {
  it('drains the source once and ingests what it returned', () => {
    const { db } = makeDb();
    let calls = 0;
    const source = { drainQueue: () => (calls++ === 0 ? [gpay(250, 'Swiggy', T0)] : []) };
    expect(ingestCapturedNotifications(db, source)).toMatchObject({ drained: 1, added: 1 });
    expect(ingestCapturedNotifications(db, source)).toMatchObject({ drained: 0, added: 0 });
  });
  it('is a no-op without a native module, and survives a failing or odd drain', () => {
    const { db } = makeDb();
    expect(ingestCapturedNotifications(db, null)).toMatchObject({ drained: 0, added: 0 });
    expect(
      ingestCapturedNotifications(db, {
        drainQueue: () => {
          throw new Error('binder died');
        },
      }),
    ).toMatchObject({ drained: 0 });
    expect(ingestCapturedNotifications(db, { drainQueue: () => 'nope' as unknown as unknown[] })).toMatchObject({ drained: 0 });
  });
});

describe('pasting a bank SMS after its payment-app notification was captured', () => {
  it('enriches the captured draft instead of adding a duplicate, once', () => {
    const { db } = makeDb();
    ingestCaptured(db, [gpay(480, 'Zomato', T0)]);
    const r = ingestSmsText(db, 'Rs 480.00 debited from A/c XX1234 on 18-12-26 to VPA zomato@hdfcbank. UPI Ref 434598761234', '2026-12-18');
    expect(r).toMatchObject({ added: 0, duplicates: 1 });
    const pending = listDrafts(db);
    expect(pending).toHaveLength(1);
    expect(pending[0].reference).toBe('434598761234'); // the bank SMS's reference fills the gap
    expect(payloadOf(pending[0].payloadJson).pairedWith).toHaveLength(1);

    // A second, genuinely separate ₹480 SMS the same day is a new payment: the twin is used up.
    const r2 = ingestSmsText(db, 'Rs 480.00 debited from A/c XX1234 on 18-12-26 to VPA zomato@hdfcbank. UPI Ref 434598769999', '2026-12-18');
    expect(r2).toMatchObject({ added: 1 });
    expect(listDrafts(db)).toHaveLength(2);
  });

  it('does not pair across directions or amounts', () => {
    const { db } = makeDb();
    ingestCaptured(db, [gpay(480, 'Zomato', T0)]);
    expect(ingestSmsText(db, 'Rs 481.00 debited from A/c XX1234 on 18-12-26 to VPA zomato@hdfcbank', '2026-12-18').added).toBe(1);
    expect(ingestSmsText(db, 'Your A/C XXXXX123 Credited INR 480.00 on 18/12/26 -Deposit by transfer from ASHA', '2026-12-18').added).toBe(1);
  });
});
