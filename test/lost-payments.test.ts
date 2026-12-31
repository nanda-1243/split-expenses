/** Small payments that look alike: each one waits in the Bills inbox, and none waits there twice. */
import { beforeEach, describe, expect, it } from 'vitest';
import { ingestSmsText, listDrafts } from '../src/db/repo/drafts';
import type { AppDB } from '../src/db/types';
import { ingestCaptured } from '../src/features/autocapture/ingest';
import { ingestShared } from '../src/features/share/ingest';
import { ingestSmsItems, runBackfill, type CapturedSms } from '../src/features/smscapture/ingest';
import { makeDb } from './helpers';

const T0 = new Date(2026, 11, 18, 13, 0, 0).getTime();
const MIN = 60_000;
const DAY = '2026-12-18';
let db: AppDB;
beforeEach(() => ({ db } = makeDb()));

const paid = (rupees: number, ref: string, who = 'cafemocha@ybl') => `Rs.${rupees}.00 debited from A/c XX1234 to ${who} on 18-12-26. UPI Ref ${ref}`;
const sms = (body: string, at = T0, sender = 'AX-HDFCBK'): CapturedSms => ({ sender, body, receivedAt: at });
const gpay = (rupees: number, to: string, at: number) => ({ package: 'com.google.android.apps.nbu.paisa.user', title: `₹${rupees} paid to ${to}`, text: '', bigText: '', postedAt: at });
const waiting = () => listDrafts(db).map((d) => d.amountMinor / 100);

describe('two payments of the same amount', () => {
  it('minutes apart, from one bank whose texts come by two routes: the numbers differ, so both wait', () => {
    const r = ingestSmsItems(db, [sms(paid(40, '434512340001'), T0, 'AX-HDFCBK'), sms(paid(40, '434512340002'), T0 + 5 * MIN, 'VM-HDFCBK-S')]);
    expect(r).toMatchObject({ added: 2, paired: 0 });
    expect(waiting()).toEqual([40, 40]);
  });

  it('the same without a number in the text: one bank says each payment once', () => {
    const body = (left: string) => `Rs.40.00 debited from A/c XX1234 to cafemocha@ybl. Avl bal Rs ${left}`;
    expect(ingestSmsItems(db, [sms(body('9,960.00')), sms(body('9,920.00'), T0 + 5 * MIN, 'VM-HDFCBK')])).toMatchObject({ added: 2, paired: 0 });
  });

  it('one pasted while the other is waiting', () => {
    ingestSmsItems(db, [sms(paid(40, '434512340001'))]);
    expect(ingestSmsText(db, paid(40, '434512340002'), DAY)).toMatchObject({ added: 1, duplicates: 0 });
    expect(waiting()).toEqual([40, 40]);
  });

  it('one shared from the payment app while the other is waiting', () => {
    ingestSmsItems(db, [sms(paid(40, '434512340001'))]);
    expect(ingestShared(db, { text: paid(40, '434512340002') }, DAY)).toMatchObject({ status: 'added' });
    expect(waiting()).toEqual([40, 40]);
  });

  it('one by text and one from a payment app’s notification that has another number', () => {
    ingestSmsItems(db, [sms(paid(40, '434512340001'))]);
    const n = { ...gpay(40, 'Cafe Mocha', T0 + 2 * MIN), text: 'UPI Ref 434512340002' };
    expect(ingestCaptured(db, [n])).toMatchObject({ added: 1, paired: 0 });
    expect(ingestCaptured(db, [gpay(40, 'Cafe Mocha', T0 + 3 * MIN)])).toMatchObject({ added: 0, paired: 1 }); // no number: it can be the text's
  });

  it('a second bank’s text about the same payment is still one', () => {
    expect(ingestSmsItems(db, [sms(paid(40, '434512340001')), sms('Rs.40.00 paid from Paytm wallet to Cafe Mocha', T0 + MIN, 'VM-PAYTMB')])).toMatchObject({ added: 1, paired: 1 });
  });
});

describe('two texts with exactly the same words (no number, no balance)', () => {
  const SAME = 'Rs.40.00 debited from A/c XX1234 to CAFE MOCHA on 18-12-26';
  const NO_DAY = 'Rs.40.00 debited from A/c XX1234 to CAFE MOCHA';
  const phone = (...m: CapturedSms[]) => ({ readInbox: async (since: number, n: number) => m.filter((x) => x.receivedAt >= since).slice(0, n) });
  const older = (...m: CapturedSms[]) => runBackfill(db, phone(...m), { days: 90, now: T0 + 600 * MIN });

  it.each([SAME, NO_DAY])('hours apart are two payments, however often they are read again: %s', async (body) => {
    const both = [sms(body, T0), sms(body, T0 + 180 * MIN, 'VM-HDFCBK')];
    ingestSmsItems(db, [both[0]]); // as it arrived
    await older(...both);
    expect(waiting()).toEqual([40, 40]);
    await older(...both);
    ingestSmsItems(db, both);
    expect(waiting()).toEqual([40, 40]);
  });

  it.each([SAME, NO_DAY])('one text delivered twice is one payment: %s', async (body) => {
    ingestSmsItems(db, [sms(body, T0), sms(body, T0 + 20_000, 'VM-HDFCBK')]);
    expect(waiting()).toEqual([40]);
    // The phone's own list may have another time for it, when it was off as the text was sent.
    await older(sms(body, T0 - 120 * MIN));
    expect(waiting()).toEqual([40]);
  });
});

describe('a payment that was told twice, by text and by a payment app', () => {
  it('doesn’t come back as new when older messages are read, or the text is pasted', async () => {
    const text = sms(paid(850, '434512340001'), T0 + MIN);
    ingestCaptured(db, [gpay(850, 'Cafe Mocha', T0)]);
    expect(ingestSmsItems(db, [text])).toMatchObject({ added: 0, paired: 1 });
    expect(ingestSmsItems(db, [text])).toMatchObject({ added: 0, duplicates: 1 });
    expect(ingestSmsText(db, text.body, DAY)).toMatchObject({ added: 0, duplicates: 1 });
    expect(ingestShared(db, { text: text.body }, DAY)).toMatchObject({ status: 'duplicate' });
    expect(waiting()).toEqual([850]);
  });

  it('nor when the payment app’s notification comes after the text, and again', () => {
    ingestSmsItems(db, [sms(paid(850, '434512340001'), T0)]);
    const n = gpay(850, 'Cafe Mocha', T0 + MIN);
    expect(ingestCaptured(db, [n])).toMatchObject({ paired: 1 });
    expect(ingestCaptured(db, [n])).toMatchObject({ added: 0, duplicates: 1 });
    expect(waiting()).toEqual([850]);
  });
});
