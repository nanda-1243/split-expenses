/** Bank messages in the Bills inbox beside what is already in Hisaab: what is suggested, and what linking does. */
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { friendsToSettleWith, linkDrafts, matchDrafts, pickList, sayNotSame, settleFromDraft, settleHints } from '../src/db/repo/draftMatch';
import { markExpenseAsDeposit } from '../src/db/repo/deposits';
import { countPendingDrafts, dismissDrafts, getDraft, ingestSmsText, listDrafts, markDraftResolved, restoreDrafts } from '../src/db/repo/drafts';
import { deleteExpense, getExpense, saveExpense, type ExpenseDraft } from '../src/db/repo/expenses';
import { cacheRates } from '../src/db/repo/fx';
import { createGroup, listGroupMembers } from '../src/db/repo/groups';
import { saveIncome } from '../src/db/repo/incomes';
import { updatePerson } from '../src/db/repo/people';
import { deleteSettlement, getSettlement, recordSettlement } from '../src/db/repo/settlements';
import { friendBalances } from '../src/db/repo/ledger';
import { people } from '../src/db/schema';
import type { AppDB } from '../src/db/types';
import { ingestSmsItems } from '../src/features/smscapture/ingest';
import { makeDb } from './helpers';

let db: AppDB;
let me: string;
let goa: string;
let asha: string;
let ravi: string;

beforeEach(() => {
  ({ db, me } = makeDb());
  goa = createGroup(db, { name: 'Goa trip', type: 'trip', newMembers: [{ displayName: 'Asha' }, { displayName: 'Ravi' }] });
  const by = (n: string) => listGroupMembers(db, goa).find((m) => m.displayName === n)!.id;
  asha = by('Asha');
  ravi = by('Ravi');
});

let ref = 434500000000;
/** A bank message for a payment (or money in), read from the phone's inbox. Returns its draft id. */
const bank = (rupees: string, day: string, who = 'shop@ybl', credit = false): string => {
  const [y, m, d] = day.split('-').map(Number);
  const on = `${String(d).padStart(2, '0')}-${String(m).padStart(2, '0')}-${y}`;
  const body = credit
    ? `Rs.${rupees} credited to A/c XX1234 from ${who} on ${on}. UPI Ref ${ref++}`
    : `Rs.${rupees} debited from A/c XX1234 to ${who} on ${on}. UPI Ref ${ref++}`;
  const r = ingestSmsItems(db, [{ sender: 'AX-HDFCBK', body, receivedAt: new Date(y, m - 1, d, 21, 15).getTime() }]);
  expect(r.added).toBe(1);
  return r.ids[0];
};
const bill = (o: Partial<ExpenseDraft> & { amountMinor: number }): string => {
  const groupId = o.groupId === undefined ? goa : o.groupId;
  const r = saveExpense(db, {
    description: 'Dinner',
    categoryId: 'cat_food',
    currency: 'INR',
    spentOn: '2026-12-12',
    payers: [{ personId: me, amountMinor: o.amountMinor }],
    splitType: 'equal',
    splitInputs: (groupId ? [me, asha, ravi] : [me]).map((personId) => ({ personId })),
    ...o,
    groupId,
  });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value.id;
};
const suggested = () => matchDrafts(db, me, listDrafts(db));
const about = (draft: string) => suggested().get(draft);
const idFor = (draft: string) => about(draft)?.entry.id;

describe('what a bank message is compared with', () => {
  it('a group bill I paid: the whole bill left the bank, not my share', () => {
    const e = bill({ amountMinor: 240000 });
    const d = bank('2,400.00', '2026-12-12');
    expect(suggested().get(d)?.entry).toMatchObject({ id: e, kind: 'expense', title: 'Dinner', groupName: 'Goa trip', amountMinor: 240000, on: '2026-12-12' });
    const share = bank('800.00', '2026-12-12');
    expect(idFor(share)).toBeUndefined();
  });

  it('my part of a bill several people paid', () => {
    const e = bill({ amountMinor: 240000, payers: [{ personId: me, amountMinor: 90000 }, { personId: asha, amountMinor: 150000 }] });
    expect(idFor(bank('900.00', '2026-12-12'))).toBe(e);
    expect(idFor(bank('2,400.00', '2026-12-12'))).toBeUndefined();
  });

  it('never a bill someone else paid, nor a deleted one', () => {
    bill({ amountMinor: 240000, payers: [{ personId: asha, amountMinor: 240000 }] });
    const d = bank('2,400.00', '2026-12-12');
    expect(idFor(d)).toBeUndefined();
    const mine = bill({ amountMinor: 240000 });
    expect(idFor(d)).toBe(mine);
    deleteExpense(db, mine);
    expect(idFor(d)).toBeUndefined();
  });

  it('a personal expense, rounded and added the next day', () => {
    const e = bill({ groupId: null, amountMinor: 50000, spentOn: '2026-12-13', description: 'Lunch' });
    expect(about(bank('498.50', '2026-12-12'))?.entry).toMatchObject({ id: e, groupName: null });
  });

  it('payments between friends, in the right direction, deposits too', () => {
    const paid = recordSettlement(db, { groupId: goa, fromPersonId: me, toPersonId: ravi, amountMinor: 123400, currency: 'INR', method: 'cash', settledOn: '2026-12-12' });
    const got = recordSettlement(db, { groupId: goa, fromPersonId: asha, toPersonId: me, amountMinor: 77700, currency: 'INR', method: 'upi', settledOn: '2026-12-12' });
    recordSettlement(db, { groupId: goa, fromPersonId: asha, toPersonId: ravi, amountMinor: 55500, currency: 'INR', method: 'upi', settledOn: '2026-12-12' });
    const kitty = recordSettlement(db, { groupId: goa, fromPersonId: me, toPersonId: asha, amountMinor: 300000, currency: 'INR', method: 'upi', settledOn: '2026-12-12', kind: 'deposit' });
    expect(about(bank('1,234.00', '2026-12-12'))?.entry).toMatchObject({ id: paid, kind: 'payment', title: 'You paid Ravi' });
    expect(about(bank('777.00', '2026-12-12', 'asha@ybl', true))?.entry).toMatchObject({ id: got, title: 'Asha paid you' });
    expect(about(bank('3,000.00', '2026-12-12'))?.entry).toMatchObject({ id: kitty, kind: 'deposit', title: 'You gave Asha a deposit' });
    expect(idFor(bank('777.00', '2026-12-12'))).toBeUndefined(); // money out is not money in
    expect(idFor(bank('555.00', '2026-12-12'))).toBeUndefined(); // between the two of them
    deleteSettlement(db, paid);
    expect(idFor(listDrafts(db).find((d) => d.amountMinor === 123400)!.id)).toBeUndefined();
  });

  it('income and money back on a bill, for money that came in', () => {
    const salary = saveIncome(db, { description: 'December salary', categoryId: 'inc_salary', amountMinor: 8500000, currency: 'INR', receivedOn: '2026-12-01' });
    const back = bill({ amountMinor: 44900, discount: true, description: 'Flipkart refund' });
    expect(about(bank('85,000.00', '2026-12-01', 'acme@icici', true))?.entry).toMatchObject({ id: salary, kind: 'income' });
    expect(about(bank('449.00', '2026-12-12', 'flipkart@axis', true))?.entry).toMatchObject({ id: back, kind: 'discount', amountMinor: 44900 });
  });

  it('a bill in dollars, by what it came to in rupees', () => {
    cacheRates(db, 'USD', '2026-12-12', { INR: 83 });
    const e = bill({ groupId: null, amountMinor: 2000, currency: 'USD', description: 'Hotel wifi' });
    const m = about(bank('1,712.00', '2026-12-12')); // the card adds its fee
    expect(m).toMatchObject({ sure: false, entry: { id: e, amountMinor: 166000, shownMinor: 2000, currency: 'USD' } });
  });

  it('works on messages that were already waiting, pasted ones included', () => {
    ingestSmsText(db, 'Rs.250.00 debited from A/c XX1234 to swiggy@icici on 12-12-26. UPI Ref 434512345678', '2026-12-31');
    const e = bill({ amountMinor: 25000 });
    expect([...suggested().values()].map((m) => m.entry.id)).toEqual([e]);
  });

  it('an entry that was added from another message is spoken for, also as a deposit later', () => {
    const e = bill({ amountMinor: 240000, payers: [{ personId: me, amountMinor: 240000 }], splitInputs: [{ personId: asha }] });
    markDraftResolved(db, bank('2,400.00', '2026-12-12'), 'added', e);
    const second = bank('2,400.00', '2026-12-12');
    expect(idFor(second)).toBeUndefined();
    markExpenseAsDeposit(db, e);
    expect(idFor(second)).toBeUndefined();
  });
});

describe('linking, saying no, and undo', () => {
  it('linking takes it off the inbox and changes nothing in the bill', () => {
    const e = bill({ amountMinor: 240000 });
    const before = getExpense(db, e);
    const d = bank('2,400.00', '2026-12-12');
    linkDrafts(db, [{ draftId: d, entryId: e }]);
    expect(countPendingDrafts(db)).toBe(0);
    expect(getDraft(db, d)).toMatchObject({ status: 'added', resultId: e });
    expect(getExpense(db, e)).toEqual(before);
    // The same message again adds nothing.
    const again = getDraft(db, d)!;
    expect(ingestSmsText(db, `Rs.2,400.00 debited from A/c XX1234 to shop@ybl on 12-12-2026. UPI Ref ${again.reference}`, '2026-12-31')).toMatchObject({ added: 0, duplicates: 1 });
  });

  it('undo brings the message and its suggestion back, one or many', () => {
    const e1 = bill({ amountMinor: 240000 });
    const e2 = bill({ amountMinor: 111100 });
    const d1 = bank('2,400.00', '2026-12-12');
    const d2 = bank('1,111.00', '2026-12-12');
    linkDrafts(db, [{ draftId: d1, entryId: e1 }, { draftId: d2, entryId: e2 }]);
    restoreDrafts(db, [d1, d2]);
    expect([idFor(d1), idFor(d2)]).toEqual([e1, e2]);
    dismissDrafts(db, [d1, d2]);
    expect(countPendingDrafts(db)).toBe(0);
    expect(getDraft(db, d1)).toMatchObject({ status: 'dismissed', resultId: null });
    restoreDrafts(db, [d1, d2]);
    expect(countPendingDrafts(db)).toBe(2);
  });

  it('"it’s new" is remembered, keeps what else is known about the message, and frees the bill', () => {
    const e = bill({ amountMinor: 240000 });
    const d1 = bank('2,400.00', '2026-12-12');
    sayNotSame(db, d1, e);
    expect(idFor(d1)).toBeUndefined();
    expect(JSON.parse(getDraft(db, d1)!.payloadJson!)).toMatchObject({ via: 'sms', sender: 'AX-HDFCBK', notSame: [e] });
    const d2 = bank('2,400.00', '2026-12-12');
    expect(idFor(d2)).toBe(e);
    ingestSmsText(db, 'Rs.250.00 debited from A/c XX1234 to swiggy@icici on 12-12-26. UPI Ref 434512345678', '2026-12-31');
    const pasted = listDrafts(db).find((d) => d.amountMinor === 25000)!.id; // has no other notes yet
    sayNotSame(db, pasted, e);
    expect(JSON.parse(getDraft(db, pasted)!.payloadJson!)).toEqual({ notSame: [e] });
  });

  it('the text of a message is wiped once it is dealt with', () => {
    const d = bank('2,400.00', '2026-12-12');
    expect(getDraft(db, d)!.rawText).toContain('2,400');
    dismissDrafts(db, [d]);
    expect(getDraft(db, d)!.rawText).toBeNull();
    const other = bank('99.00', '2026-12-12');
    linkDrafts(db, [{ draftId: other, entryId: bill({ amountMinor: 9900 }) }]);
    expect(getDraft(db, other)!.rawText).toBeNull();
  });
});

describe('picking another entry', () => {
  it('lists what I paid around that day, the likeliest first, and says which are linked', () => {
    const linked = bill({ amountMinor: 240000, description: 'Linked' });
    markDraftResolved(db, bank('2,400.00', '2026-12-12'), 'added', linked);
    const near = bill({ amountMinor: 250000, description: 'Near' });
    const old = bill({ amountMinor: 240000, description: 'Years ago', spentOn: '2024-12-12' });
    bill({ amountMinor: 240000, description: 'Asha paid', payers: [{ personId: asha, amountMinor: 240000 }] });
    const d = getDraft(db, bank('2,400.00', '2026-12-12'))!;
    expect(pickList(db, me, d).map((e) => [e.title, !!e.linked])).toEqual([['Linked', true], ['Near', false]]);
    expect(pickList(db, me, d, 'years').map((e) => e.id)).toEqual([old]); // a search looks at all of them
    expect(pickList(db, me, d, '2500').map((e) => e.id)).toEqual([near]);
    expect(pickList(db, me, d, 'goa').map((e) => e.id).sort()).toEqual([linked, near, old].sort());
  });
});

describe('settling up from a bank message', () => {
  const owe = (amountMinor: number, payer = ravi) => bill({ amountMinor, payers: [{ personId: payer, amountMinor }], splitInputs: [{ personId: me }] });

  it('offers it when the payee is a friend I owe', () => {
    owe(150000);
    const d = bank('1,000.00', '2026-12-20', 'ravi.kumar@okicici');
    expect(settleHints(db, me, listDrafts(db)).get(d)).toMatchObject({ personId: ravi, name: 'Ravi', groupId: goa, from: me, to: ravi, debtMinor: 150000 });
  });

  it('offers it for the exact amount I owe, whatever name the bank gives', () => {
    owe(123400);
    expect(settleHints(db, me, listDrafts(db)).size).toBe(0);
    const d = bank('1,234.00', '2026-12-20', '9876543210@ybl');
    const other = bank('1,235.00', '2026-12-20', '9876543210@ybl');
    const hints = settleHints(db, me, listDrafts(db));
    expect(hints.get(d)).toMatchObject({ personId: ravi });
    expect(hints.has(other)).toBe(false);
  });

  it('goes by the friend’s UPI ID when the message has it', () => {
    updatePerson(db, asha, { displayName: 'Asha', upiVpa: '9876543210@ybl' });
    owe(150000, asha);
    owe(100000, ravi);
    const d = bank('1,000.00', '2026-12-20', '9876543210@ybl');
    expect(settleHints(db, me, listDrafts(db)).get(d)).toMatchObject({ personId: asha });
  });

  it('money in is a friend paying me back, only if they owe me', () => {
    bill({ amountMinor: 90000, splitInputs: [{ personId: asha }] });
    const d = bank('500.00', '2026-12-20', 'asha.menon@okaxis', true);
    const out = bank('500.00', '2026-12-20', 'asha.menon@okaxis');
    const hints = settleHints(db, me, listDrafts(db));
    expect(hints.get(d)).toMatchObject({ personId: asha, from: asha, to: me, debtMinor: 90000 });
    expect(hints.has(out)).toBe(false);
  });

  it('records it on the day and time of the message, and links the two', () => {
    owe(150000);
    const d = bank('1,000.00', '2026-10-20', 'ravi.kumar@okicici');
    const { reference } = getDraft(db, d)!;
    const id = settleFromDraft(db, d, { groupId: goa, from: me, to: ravi, amountMinor: 100000 });
    expect(getSettlement(db, id)).toMatchObject({ groupId: goa, fromPersonId: me, toPersonId: ravi, amountMinor: 100000, currency: 'INR', settledOn: '2026-10-20', settledTime: '21:15', method: 'upi', externalRef: reference, kind: 'settle_up' });
    expect(getDraft(db, d)).toMatchObject({ status: 'added', resultId: id });
    expect(friendBalances(db, me).find((f) => f.personId === ravi)!.net.get('INR')).toBe(-50000);
    expect(() => settleFromDraft(db, d, { groupId: goa, from: me, to: ravi, amountMinor: 100000 })).toThrow(); // once
  });

  it('a bank transfer is not called UPI, and pasted text has no time', () => {
    ingestSmsText(db, 'Rs.900.00 debited from A/c XX1234 by NEFT to RAVI KUMAR on 12-12-26. Ref N346243423423', '2026-12-31');
    const [d] = listDrafts(db);
    expect(getSettlement(db, settleFromDraft(db, d.id, { groupId: goa, from: me, to: ravi, amountMinor: 90000 }))).toMatchObject({ method: 'bank', settledOn: '2026-12-12', settledTime: null });
  });

  it('two friends with that name, or that exact debt: no guess', () => {
    createGroup(db, { name: 'Flat', type: 'home', newMembers: [{ displayName: 'Neha' }] });
    owe(123400, ravi);
    owe(123400, asha);
    expect(settleHints(db, me, [getDraft(db, bank('1,234.00', '2026-12-20', '9876543210@ybl'))!]).size).toBe(0);
  });

  it('the full list has everyone I share a group with, those with an open balance that way first', () => {
    owe(150000);
    expect(friendsToSettleWith(db, me, 'debit').map((f) => [f.name, f.debtMinor, f.from === me])).toEqual([['Ravi', 150000, true], ['Asha', 0, true]]);
    expect(friendsToSettleWith(db, me, 'credit').map((f) => [f.name, f.debtMinor, f.to === me])).toEqual([['Asha', 0, true], ['Ravi', 0, true]]);
    expect(db.select().from(people).where(eq(people.id, ravi)).get()?.displayName).toBe('Ravi');
  });
});
