/**
 * Made-up messages in the wording of many Indian banks, through the same gate and parser that the phone's inbox
 * goes through. [sender, body, direction, rupees, day, payee it should find (null: none)]
 */
import { describe, expect, it } from 'vitest';
import { linkDrafts, matchDrafts } from '../src/db/repo/draftMatch';
import { listDrafts } from '../src/db/repo/drafts';
import { saveExpense } from '../src/db/repo/expenses';
import { keepSms } from '../src/features/smscapture/filter';
import { ingestSmsItems } from '../src/features/smscapture/ingest';
import { makeDb } from './helpers';

type Case = [sender: string, body: string, direction: 'debit' | 'credit', rupees: number, payee: string | null];
const PAYMENTS: Record<string, Case> = {
  hdfcUpi: ['AX-HDFCBK-S', 'Sent Rs.250.00\nFrom HDFC Bank A/C *4321\nTo SWIGGY\nOn 12/12/26\nRef 634600000001\nNot You?\nCall 18002586161/SMS BLOCK UPI to 7308080808', 'debit', 250, 'Swiggy'],
  hdfcVpa: ['VM-HDFCBK', 'Rs.480.00 debited from a/c **4321 on 12-12-26 to VPA zomato@hdfcbank (UPI Ref No 634600000002). Not you? Call on 18002586161 to report', 'debit', 480, 'Zomato'],
  hdfcCredit: ['VM-HDFCBK', 'Rs.1500.00 credited to a/c **4321 on 12-12-26 by a/c linked to VPA asha.menon@okaxis (UPI Ref No 634600000003).', 'credit', 1500, 'Asha Menon'],
  hdfcCard: ['AD-HDFCBK-S', 'Rs.1,499.00 spent on HDFC Bank Card x9876 at AMAZON PAY INDIA on 2026-12-12:19:22:05. Avl Lmt: Rs 1,23,000.00. Not you? Call 18002586161', 'debit', 1499, 'Amazon Pay India'],
  sbiUpi: ['JD-SBIUPI-S', 'Dear UPI user A/C X5678 debited by 150.0 on date 12Dec26 trf to ZOMATO LTD Refno 634600000004. If not u? call 1800111109. -SBI', 'debit', 150, 'Zomato Ltd'],
  sbiCredit: ['VM-SBIUPI', 'Dear SBI User, your A/c X5678-credited by Rs.700 on 12Dec26 transfer from ASHA MENON Ref No 634600000005 -SBI', 'credit', 700, 'Asha Menon'],
  sbiCard: ['VK-SBICRD', 'Rs.1,250.00 spent on your SBI Credit Card ending 1234 at BIGBASKET on 12/12/26. Trxn. not done by you? Report at https://sbicard.com/Dispute', 'debit', 1250, 'Bigbasket'],
  icici: ['JD-ICICIT-S', 'ICICI Bank Acct XX123 debited for Rs 520.00 on 12-Dec-26; RAHUL SHARMA credited. UPI:634600000006. Call 18002662 for dispute. SMS BLOCK 123 to 9215676766.', 'debit', 520, 'Rahul Sharma'],
  iciciCredit: ['VM-ICICIB', 'Dear Customer, Acct XX123 is credited with Rs 900.00 on 12-Dec-26 from ASHA MENON. UPI:634600000007-ICICI Bank.', 'credit', 900, 'Asha Menon'],
  axis: ['AX-AXISBK-S', 'INR 320.00 debited\nA/c no. XX2468\n12-12-26, 13:45:10\nUPI/P2M/634600000008/UBER INDIA SYSTEMS\nNot you? SMS BLOCKUPI Cust ID to 919951860002\nAxis Bank', 'debit', 320, 'Uber India Systems'],
  kotak: ['BZ-KOTAKB', 'Sent Rs.799.00 from Kotak Bank AC X7777 to netflix.upi@hdfcbank on 12-12-26.UPI Ref 634600000009. Not you, https://kotak.com/KBANKT/Fraud', 'debit', 799, 'Netflix'],
  kotakCredit: ['BZ-KOTAKB-S', 'Received Rs.500.00 in your Kotak Bank AC X7777 from asha.menon@okaxis on 12-12-26.UPI Ref:634600000010.', 'credit', 500, 'Asha Menon'],
  pnb: ['VM-PNBSMS', 'A/c XX1234 debited INR 640.00 Dt 12-12-26 10:11 thru UPI:634600000011.Bal INR 1234.00 Not u?Fwd this SMS to 9264092640 to block UPI.-PNB', 'debit', 640, null],
  canara: ['AD-CANBNK', 'An amount of INR 810.00 has been DEBITED to your account XXX123 on 12/12/2026. Total Avail.bal INR 5,000.00.- Canara Bank', 'debit', 810, null],
  bob: ['VM-BOBSMS', 'Rs.560.00 Dr. from A/C XXXXXX1234 and Cr. to asha.menon@okaxis. Ref:634600000012. AvlBal:Rs1234.00(2026:12:12 10:11:12). Not you? Call 18005700-BOB', 'debit', 560, 'Asha Menon'],
  bobCredit: ['VM-BOBTXN', 'Rs.2500.00 Cr. to A/C XXXXXX1234 from asha.menon@okaxis. Ref:634600000013. AvlBal:Rs4234.00(2026:12:12 10:11:12)-BOB', 'credit', 2500, 'Asha Menon'],
  union: ['VM-UNIONB', 'A/c *1234 Debited for Rs:430.00 on 12-12-2026 10:11:12 by Mob Bk ref no 634600000014 Avl Bal Rs:1234.00.If not you, Call 1800222243 -Union Bank of India', 'debit', 430, null],
  idfc: ['AX-IDFCFB', 'Your A/C XXXXXXX1234 has been debited by INR 370.00 on 12/12/26 10:11. New bal :INR 9000.00. UPI ref 634600000015. Team IDFC FIRST Bank', 'debit', 370, null],
  indusind: ['VM-INDUSB', 'A/C *XX1234 debited by Rs 290.00 towards bigbasket@icici. RRN:634600000016. Avl Bal:1234.00. Not you? Call 18602677777 - IndusInd Bank', 'debit', 290, null],
  federal: ['AD-FEDBNK', 'Rs 940.00 debited via UPI on 12-12-2026 10:11:12 to VPA asha.menon@okaxis.Ref No 634600000017.Small txns?Use UPI Lite!-Federal Bank', 'debit', 940, 'Asha Menon'],
  indian: ['VM-INDBNK', 'A/c *1234 debited Rs. 230.00 on 12-12-26 to RAVI KUMAR. UPI:634600000018. Not you? SMS BLOCK to 9289592895 -Indian Bank', 'debit', 230, 'Ravi Kumar'],
  iob: ['VM-IOBCHN', 'Your a/c no. XXXXX123 debited for Rs.660.00 on 12-12-2026 and credited to a/c no. XXXXX567 (UPI Ref no 634600000019) -IOB', 'debit', 660, null],
  salary: ['VM-HDFCBK', 'Update! INR 85,000.00 deposited in HDFC Bank A/c XX4321 on 12-DEC-26 for NEFT Cr-ACME TECHNOLOGIES-SALARY DEC. Avl bal INR 1,23,456.00', 'credit', 85000, null],
  atm: ['VM-SBIINB', 'Rs.2,000.00 withdrawn at ATM S1AW000123 from A/c XX5678 on 12-12-26. Avl bal: Rs.10,234.56 -SBI', 'debit', 2000, 'ATM Cash'],
  refund: ['AX-AXISBK', 'Rs 449.00 has been credited to your A/c XX9012 on 12-12-26 as refund from FLIPKART INTERNET. Ref 634600000020 - Axis Bank', 'credit', 449, 'Flipkart Internet'],
};
/** Never an entry, and never stored. */
const NOT_PAYMENTS: Record<string, [string, string]> = {
  otp: ['AX-HDFCBK', '482913 is the OTP for trxn of INR 2,499.00 at FLIPKART with your HDFC Bank Card ending 9876. OTP valid for 5 mins. Do not share.'],
  friend: ['+919812345678', 'Paid Rs 500 to the driver, you owe me Rs 250. Credited from my side!'],
  friendWithDrCr: ['+919812345678', 'Dr. Rao took Rs.500 as fees'],
  doctor: ['VM-APOLLO', 'Your appointment with Dr. Rao is on 12-12-26 at 10:30. Consultation fee Rs.500, pay at the clinic.'],
  mandate: ['VM-HDFCBK', 'Rs 649.00 will be debited from your A/c XX1111 on 15-12-26 towards NETFLIX e-mandate. To cancel, visit app. -HDFC Bank'],
  promo: ['VM-PAYTMB', 'Get FLAT Rs.500 cashback on your next UPI payment of Rs 2000! Offer valid till 31 Dec. T&C apply. -Paytm'],
  due: ['VM-ICICIT', 'Your ICICI Bank Credit Card XX4455 statement: Total amt due Rs 12,450.00, Min amt due Rs 620.00, due date 20-Dec-26.'],
  balance: ['VM-KOTAKB', 'Available balance in A/c XX1234 is Rs 12,345.67 as on 12-Dec-26 10:00. -Kotak Bank'],
  failed: ['AX-HDFCBK', 'Your UPI transaction of Rs 300.00 to asha@okaxis on 12-12-26 has failed. If debited, it will be reversed. -HDFC Bank'],
  delivery: ['VM-DELHVY', 'Your parcel of 2 items will arrive on 12-12-26. Keep Rs 499 ready for cash on delivery.'],
};

describe('bank messages', () => {
  const at = new Date(2026, 11, 12, 13, 45).getTime();
  it.each(Object.entries(PAYMENTS))('%s', (_name, [sender, body, direction, rupees, payee]) => {
    const { db } = makeDb();
    expect(keepSms(sender, body), 'let through the gate').toBe(true);
    ingestSmsItems(db, [{ sender, body, receivedAt: at }]);
    expect(listDrafts(db)).toMatchObject([{ direction, amountMinor: rupees * 100, occurredOn: '2026-12-12', merchant: payee }]);
  });
  it.each(Object.entries(NOT_PAYMENTS))('%s is not a payment', (_name, [sender, body]) => {
    const { db } = makeDb();
    ingestSmsItems(db, [{ sender, body, receivedAt: at }]);
    expect(listDrafts(db)).toEqual([]);
  });
});

/** Their lunch, as each bank would have put it: ₹850 at 1:45 pm, ₹40 six minutes later, one bill of ₹890 in Hisaab. */
describe('a bill paid in two goes', () => {
  const at = new Date(2026, 11, 12, 13, 45).getTime();
  const paid = Object.entries(PAYMENTS).filter(([name, c]) => c[2] === 'debit' && name !== 'atm');
  it.each(paid)('%s: both wait, and are offered together for the bill', (_name, [sender, body]) => {
    const { db, me } = makeDb();
    const say = (rupees: string, ref: string) => body.replace(/((?:Rs|INR)[.:]? ?|by )[\d,]+\.\d+/, `$1${rupees}`).replace('6346000000', ref);
    ingestSmsItems(db, [{ sender, body: say('850.00', '6346000000'), receivedAt: at }, { sender, body: say('40.00', '6346000001'), receivedAt: at + 6 * 60_000 }]);
    const list = listDrafts(db);
    expect(list.map((d) => d.amountMinor)).toEqual([4000, 85000]);
    const lunch = saveExpense(db, { groupId: null, description: 'Lunch', categoryId: 'cat_food', currency: 'INR', amountMinor: 89000, spentOn: '2026-12-12', payers: [{ personId: me, amountMinor: 89000 }], splitType: 'equal', splitInputs: [{ personId: me }] });
    if (!lunch.ok) throw new Error('not saved');
    const m = matchDrafts(db, me, list);
    expect(list.map((d) => m.get(d.id)?.entry.id)).toEqual([lunch.value.id, lunch.value.id]);
    expect(m.get(list[0].id)?.payments).toEqual([list[1].id, list[0].id]);
    // Only the ₹850 linked, as before: the ₹40 stays, and is offered for the rest.
    linkDrafts(db, [{ draftId: list[1].id, entryId: lunch.value.id }]);
    expect(matchDrafts(db, me, listDrafts(db)).get(list[0].id)).toMatchObject({ rest: true, entry: { id: lunch.value.id } });
  });
});
