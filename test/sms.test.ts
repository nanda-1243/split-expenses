import { describe, expect, it } from 'vitest';
import { parseSms, parseSmsBatch, parseSmsDetailed, splitMessages, stableHash } from '../src/domain/sms';
import { SAMPLES as S } from './sms-samples';

const p = (k: keyof typeof S) => {
  const t = parseSms(S[k]);
  if (!t) throw new Error(`${k} did not parse`);
  return t;
};

describe('parseSms: debits', () => {
  it('HDFC UPI "Sent" multi-line', () => {
    expect(p('hdfcUpiSent')).toMatchObject({ direction: 'debit', amountMinor: 25000, merchant: 'Swiggy', occurredOn: '2024-12-12', reference: '434512345678', account: '4321', bank: 'HDFC', dedupeKey: 'ref:434512345678' });
  });
  it('HDFC card spend ignores the available-limit amount', () => {
    expect(p('hdfcCard')).toMatchObject({ direction: 'debit', amountMinor: 149900, merchant: 'Amazon Pay India', occurredOn: '2024-12-10', account: '9876', reference: null });
  });
  it('SBI UPI without a currency symbol ("debited by 150.0", ddMonyy)', () => {
    expect(p('sbiUpi')).toMatchObject({ direction: 'debit', amountMinor: 15000, merchant: 'Zomato Ltd', occurredOn: '2024-12-12', reference: '434712345678', account: '5678', bank: 'SBI' });
  });
  it('ICICI "debited …; NAME credited" is a debit to NAME', () => {
    expect(p('iciciUpi')).toMatchObject({ direction: 'debit', amountMinor: 52000, merchant: 'Rahul Sharma', occurredOn: '2024-12-11', reference: '434598765432' });
  });
  it('Axis UPI/P2M path gives ref and merchant', () => {
    expect(p('axisUpi')).toMatchObject({ direction: 'debit', amountMinor: 32000, merchant: 'Uber India Systems', occurredOn: '2024-12-09', reference: '434311112222', account: '2468', bank: 'Axis' });
  });
  it('Kotak sent to a merchant VPA strips gateway noise', () => {
    expect(p('kotakSent')).toMatchObject({ direction: 'debit', amountMinor: 79900, merchant: 'Netflix', occurredOn: '2024-12-08', reference: '434200001111', account: '7777' });
  });
  it('GPay to a phone-number VPA leaves merchant empty rather than guessing', () => {
    expect(p('gpayDebit')).toMatchObject({ direction: 'debit', amountMinor: 6000, merchant: null, occurredOn: '2024-12-06', reference: '434155556666', account: '1111' });
  });
  it('PhonePe merchant payment with decimals and commas', () => {
    expect(p('phonepeShop')).toMatchObject({ amountMinor: 234050, merchant: 'Dmart Avenue Supermarts', occurredOn: '2024-12-05' });
  });
  it('credit card "thank you for using" spend', () => {
    expect(p('ccSpend')).toMatchObject({ direction: 'debit', amountMinor: 325000, merchant: 'Makemytrip', occurredOn: '2024-12-04', account: '4455' });
  });
  it('ATM withdrawal', () => {
    expect(p('atm')).toMatchObject({ direction: 'debit', amountMinor: 200000, merchant: 'ATM Cash', occurredOn: '2024-12-02' });
  });
});

describe('parseSms: credits', () => {
  it('SBI salary credit with employer', () => {
    expect(p('sbiSalary')).toMatchObject({ direction: 'credit', amountMinor: 8500000, merchant: 'Acme Technologies Pvt Ltd', occurredOn: '2024-12-01', account: '123' });
  });
  it('Paytm received from a VPA ("07 Dec 2024")', () => {
    expect(p('paytmReceived')).toMatchObject({ direction: 'credit', amountMinor: 120000, merchant: 'Priya K', occurredOn: '2024-12-07', reference: '434199998888' });
  });
  it('refund credit', () => {
    expect(p('refund')).toMatchObject({ direction: 'credit', amountMinor: 44900, merchant: 'Flipkart Internet', occurredOn: '2024-12-03' });
  });
});

describe('parseSms: rejects', () => {
  it.each([
    ['otp', 'otp'],
    ['promo', 'promo_or_reminder'],
    ['mandate', 'promo_or_reminder'],
    ['ccDue', 'promo_or_reminder'],
    ['collect', 'promo_or_reminder'],
    ['balance', 'no_direction'],
  ] as const)('%s → %s', (k, reason) => {
    const r = parseSmsDetailed(S[k]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe(reason);
  });
  it('a completed debit that mentions OTP is still a debit', () => {
    expect(parseSms('Rs 300.00 debited from A/c XX1111 on 01-12-24. Never share your OTP with anyone. -HDFC')).toMatchObject({ direction: 'debit', amountMinor: 30000 });
  });
  it('no amount', () => {
    expect(parseSmsDetailed('Your account has been debited. -Bank')).toMatchObject({ ok: false, reason: 'no_amount' });
    expect(parseSms('hello there')).toBeNull();
    expect(parseSms('')).toBeNull();
  });
  it('rejects impossible dates instead of inventing one', () => {
    expect(parseSms('Rs 100 debited from A/c XX1111 on 31-02-24')?.occurredOn).toBeNull();
  });
});

describe('dedupe keys', () => {
  it('uses the bank reference when present', () => {
    expect(p('axisUpi').dedupeKey).toBe('ref:434311112222');
  });
  it('hash is stable and whitespace-insensitive', () => {
    const a = parseSms(S.hdfcCard)!;
    const b = parseSms(S.hdfcCard.replace(/ /g, '  '))!;
    expect(a.dedupeKey).toMatch(/^h:[0-9a-f]{16}$/);
    expect(a.dedupeKey).toBe(b.dedupeKey);
    expect(stableHash('a')).not.toBe(stableHash('b'));
  });
});

describe('batches', () => {
  it('splits on blank lines and counts rejects', () => {
    const { txns, rejected } = parseSmsBatch([S.hdfcUpiSent, S.otp, S.axisUpi, S.promo, S.sbiSalary].join('\n\n'));
    expect(txns.map((t) => t.amountMinor)).toEqual([25000, 32000, 8500000]);
    expect(rejected.map((r) => r.reason)).toEqual(['otp', 'promo_or_reminder']);
  });
  it('splits one-SMS-per-line pastes but keeps multi-line SMS together', () => {
    expect(splitMessages(`${S.sbiUpi}\n${S.iciciUpi}\n${S.refund}`)).toHaveLength(3);
    expect(splitMessages(S.hdfcUpiSent)).toHaveLength(1);
    expect(splitMessages(S.axisUpi)).toHaveLength(1);
  });
  it('splits on sender headers', () => {
    const text = `VM-HDFCBK: Rs 100.00 debited from A/c XX1111 on 01-12-24\nto VPA shop@okaxis\nAX-ICICIT: Rs 200.00 debited from Acct XX2222 on 02-12-24\nUPI Ref 434100009999`;
    const { txns } = parseSmsBatch(text);
    expect(txns.map((t) => [t.amountMinor, t.occurredOn])).toEqual([
      [10000, '2024-12-01'],
      [20000, '2024-12-02'],
    ]);
    expect(txns[0].merchant).toBe('Shop');
  });
});

describe('parseSms: UPI app notification phrasings (auto-capture)', () => {
  const ok = (text: string) => {
    const r = parseSmsDetailed(text);
    if (!r.ok) throw new Error(`rejected (${r.reason}): ${text}`);
    return r.txn;
  };
  const no = (text: string) => {
    const r = parseSmsDetailed(text);
    expect(r.ok, text).toBe(false);
    return r.ok ? null : r.reason;
  };

  it('Google Pay: "₹250 paid to Swiggy" title + body', () => {
    expect(ok('₹250 paid to Swiggy. Paid via HDFC Bank ••1234')).toMatchObject({ direction: 'debit', amountMinor: 25000, merchant: 'Swiggy' });
  });
  it('Google Pay: "You paid ₹1,200.00 to Asha Sharma"', () => {
    expect(ok('You paid ₹1,200.00 to Asha Sharma')).toMatchObject({ direction: 'debit', amountMinor: 120000, merchant: 'Asha Sharma' });
  });
  it('Google Pay: "Ravi Kumar paid you ₹500" is a CREDIT from Ravi Kumar', () => {
    expect(ok('Ravi Kumar paid you ₹500')).toMatchObject({ direction: 'credit', amountMinor: 50000, merchant: 'Ravi Kumar' });
    expect(ok('Payment received. Asha sent you ₹200')).toMatchObject({ direction: 'credit', amountMinor: 20000, merchant: 'Asha' });
  });
  it('PhonePe: received / sent / paid', () => {
    expect(ok('Received ₹500 from Asha Sharma. Money credited to your HDFC Bank account')).toMatchObject({ direction: 'credit', amountMinor: 50000, merchant: 'Asha Sharma' });
    expect(ok('Sent ₹1,000 to Ravi. UPI Ref No 434512345699')).toMatchObject({ direction: 'debit', amountMinor: 100000, merchant: 'Ravi', reference: '434512345699', dedupeKey: 'ref:434512345699' });
    expect(ok('Paid ₹349 to Zomato Ltd')).toMatchObject({ direction: 'debit', amountMinor: 34900, merchant: 'Zomato Ltd' });
  });
  it('Paytm and BHIM', () => {
    expect(ok('Paid Rs.120 to Chai Point from Paytm UPI')).toMatchObject({ direction: 'debit', amountMinor: 12000, merchant: 'Chai Point' });
    expect(ok('Money sent: ₹75 to Metro Card Recharge')).toMatchObject({ direction: 'debit', amountMinor: 7500, merchant: 'Metro Card Recharge' });
  });
  it('CRED "Payment of ₹… to … successful": debit, status word not part of the name', () => {
    expect(ok('Payment of ₹12,450 to HDFC Credit Card successful')).toMatchObject({ direction: 'debit', amountMinor: 1245000, merchant: 'Hdfc Credit Card' });
  });
  it('"Payment of ₹2,000 received from Neha" stays a credit', () => {
    expect(ok('Payment of ₹2,000 received from Neha')).toMatchObject({ direction: 'credit', amountMinor: 200000, merchant: 'Neha' });
  });
  it('rejects failed, declined and pending payments', () => {
    expect(no('Payment of ₹500 to Swiggy failed. Any amount debited will be refunded in 3-5 days')).toBe('promo_or_reminder');
    expect(no('Your payment of ₹250 was declined by the bank')).toBe('promo_or_reminder');
    expect(no('Payment of ₹800 to IRCTC is pending. We will update you shortly')).toBe('promo_or_reminder');
  });
  it('rejects payment requests, including "received a payment request"', () => {
    no('Asha requested ₹300 from you');
    no('Ravi is requesting ₹150 for Dinner');
    expect(no('You have received a payment request of ₹300 from Asha')).toBe('promo_or_reminder');
  });
  it('rejects offers, cashback teasers and bill reminders', () => {
    no('Get ₹100 cashback on your first electricity bill payment!');
    no('You have won ₹25 cashback! Scratch now');
    no('Your Airtel bill of ₹599 is due. Pay now on Google Pay');
    no('Reminder: pay ₹1,500 to Asha');
  });
});
