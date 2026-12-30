import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { getSetting, setSetting } from '../src/db/repo/common';
import { deleteExpense, saveExpense } from '../src/db/repo/expenses';
import { createGroup, deleteGroup, listGroupMembers, updateGroup } from '../src/db/repo/groups';
import { deleteSettlement, recordSettlement, updateSettlement } from '../src/db/repo/settlements';
import { activityLog } from '../src/db/schema';
import { CHANGES_MARK_KEY, collectChangeNotices } from '../src/features/notifications/changes';
import { DEFAULT_PREFS, parsePrefs } from '../src/features/notifications/planner';
import { makeDb } from './helpers';

const at = (hhmm: string) => new Date(`2026-12-20T${hhmm}:00`);
const prefs = DEFAULT_PREFS;

function setup() {
  const { db, me } = makeDb();
  const groupId = createGroup(db, { name: 'Goa Trip', type: 'trip', newMembers: [{ displayName: 'Asha' }, { displayName: 'Ravi' }] });
  const id = (n: string) => listGroupMembers(db, groupId).find((m) => m.displayName === n)!.id;
  let seq = 0;
  /** Everything logged since the last call arrives from `actor`'s phone, as a sync would deliver it. */
  const arriveFrom = (actor: string, createdAt = '2026-12-20T10:00:00.000Z') => {
    for (const r of db.select().from(activityLog).where(eq(activityLog.dirty, 1)).orderBy(activityLog.createdAt, activityLog.id).all()) {
      db.update(activityLog).set({ actorPersonId: actor, dirty: 0, serverSeq: ++seq, createdAt }).where(eq(activityLog.id, r.id)).run();
    }
  };
  arriveFrom(me);
  collectChangeNotices(db, prefs, at('09:00'), null); // first run: sets the watermark
  const add = (payer: string, splits: string[], amountMinor: number, description: string, extra: { id?: string; discount?: boolean } = {}) => {
    const r = saveExpense(db, {
      groupId, description, categoryId: 'cat_food', currency: 'INR', amountMinor, spentOn: '2026-12-20', ...extra,
      payers: [{ personId: payer, amountMinor }], splitType: 'equal', splitInputs: splits.map((personId) => ({ personId })),
    });
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    return r.value.id;
  };
  const collect = (hhmm = '12:00', active: string | null = null) => collectChangeNotices(db, prefs, at(hhmm), active);
  return { db, me, groupId, asha: id('Asha'), ravi: id('Ravi'), arriveFrom, add, collect };
}

describe('change notices', () => {
  it('says who added what and my share, once', () => {
    const { groupId, me, asha, ravi, add, arriveFrom, collect } = setup();
    add(asha, [me, asha, ravi], 264000, 'Dinner');
    arriveFrom(asha);
    const [n, ...rest] = collect();
    expect(rest).toEqual([]);
    expect(n).toMatchObject({ groupId, title: 'Goa Trip', body: 'Asha added “Dinner” · ₹2,640.00. Your share ₹880.00.', url: `/group/${groupId}` });
    expect(collect('12:05')).toEqual([]);
  });

  it('describes edits, deletions, discounts, payments and bills I am not part of', () => {
    const { db, me, groupId, asha, ravi, add, arriveFrom, collect } = setup();
    const id = add(me, [me, asha], 100000, 'Cab');
    arriveFrom(me);
    expect(collect()).toEqual([]); // my own, e.g. from my other phone
    add(me, [me, asha], 120000, 'Cab', { id });
    arriveFrom(asha);
    expect(collect()[0].body).toBe('Asha changed “Cab” from ₹1,000.00 to ₹1,200.00. Your share ₹600.00.');
    add(me, [me, asha], 120000, 'Cab to airport', { id });
    arriveFrom(asha);
    expect(collect()[0].body).toBe('Asha edited “Cab to airport” · ₹1,200.00. Your share ₹600.00.');
    deleteExpense(db, id);
    arriveFrom(ravi);
    expect(collect()[0].body).toBe('Ravi deleted “Cab to airport” · ₹1,200.00');
    add(asha, [asha, ravi], 50000, 'Paragliding');
    arriveFrom(asha);
    expect(collect()[0].body).toBe('Asha added “Paragliding” · ₹500.00. You’re not in it.');
    add(asha, [me, asha], 20000, 'Hotel refund', { discount: true });
    arriveFrom(asha);
    expect(collect()[0].body).toBe('Asha added discount “Hotel refund” · ₹200.00. Your share ₹100.00.');
    recordSettlement(db, { groupId, fromPersonId: asha, toPersonId: me, amountMinor: 90000, currency: 'INR', method: 'upi' });
    arriveFrom(asha);
    expect(collect()[0].body).toBe('Asha paid you ₹900.00');
    recordSettlement(db, { groupId, fromPersonId: me, toPersonId: ravi, amountMinor: 1000, currency: 'INR', method: 'cash', kind: 'deposit' });
    arriveFrom(ravi);
    expect(collect()[0].body).toBe('You paid Ravi ₹10.00 as a deposit, noted by Ravi');
    updateGroup(db, groupId, { name: 'Goa 2026' });
    arriveFrom(asha);
    expect(collect()[0]).toMatchObject({ title: 'Goa 2026', body: 'Asha renamed “Goa Trip” to “Goa 2026”' });
  });

  it('a corrected payment says what changed, and never sounds like a second one', () => {
    const { db, me, groupId, asha, ravi, arriveFrom, collect } = setup();
    const day = '2026-12-19';
    const id = recordSettlement(db, { groupId, fromPersonId: me, toPersonId: ravi, amountMinor: 31790, currency: 'INR', method: 'cash', settledOn: day });
    const dep = recordSettlement(db, { groupId, fromPersonId: asha, toPersonId: me, amountMinor: 50000, currency: 'INR', method: 'other', settledOn: day, kind: 'deposit' });
    arriveFrom(me);
    updateSettlement(db, id, { amountMinor: 30000, settledOn: day });
    arriveFrom(asha);
    expect(collect()[0].body).toBe('Asha changed “You paid Ravi” from ₹317.90 to ₹300.00');
    updateSettlement(db, id, { amountMinor: 30000, settledOn: '2026-12-18' });
    arriveFrom(ravi);
    expect(collect()[0].body).toBe('Ravi changed “You paid Ravi” · ₹300.00, on 18 Dec');
    updateSettlement(db, dep, { amountMinor: 60000, settledOn: day });
    arriveFrom(asha);
    expect(collect()[0].body).toBe('Asha changed “Asha gave you a deposit” from ₹500.00 to ₹600.00');
    // Recorded and corrected before I heard of it: just the payment, as it is now.
    const fresh = recordSettlement(db, { groupId, fromPersonId: asha, toPersonId: me, amountMinor: 1000, currency: 'INR', method: 'cash', settledOn: day });
    updateSettlement(db, fresh, { amountMinor: 2000, settledOn: day });
    arriveFrom(asha);
    expect(collect()[0].body).toBe('Asha paid you ₹20.00');
    deleteSettlement(db, fresh);
    arriveFrom(asha);
    expect(collect()[0].body).toBe('Asha deleted payment of ₹20.00');
  });

  it('puts several changes in one notification, newest first, and drops what was added and removed again', () => {
    const { db, me, asha, add, arriveFrom, collect } = setup();
    for (let i = 1; i <= 6; i++) add(asha, [me, asha], i * 1000, `Bill ${i}`);
    const oops = add(asha, [me, asha], 5000, 'Oops');
    deleteExpense(db, oops);
    arriveFrom(asha);
    const [n] = collect();
    expect(n.title).toBe('6 changes in Goa Trip');
    expect(n.body.split('\n')).toHaveLength(4);
    expect(n.body.split('\n')[0]).toContain('Bill 6');
    expect(n.body).not.toContain('Oops');
  });

  it('is silent for the group on screen, in quiet hours, when turned off, and for old news', () => {
    const { db, me, groupId, asha, add, arriveFrom, collect } = setup();
    add(asha, [me, asha], 1000, 'On screen');
    arriveFrom(asha);
    expect(collect('12:00', groupId)).toEqual([]);
    expect(collect()).toEqual([]);
    add(asha, [me, asha], 1000, 'Late night');
    arriveFrom(asha);
    expect(collect('23:00')).toEqual([]);
    expect(collect('08:30')).toHaveLength(1); // told after quiet hours
    add(asha, [me, asha], 1000, 'Muted');
    arriveFrom(asha);
    expect(collectChangeNotices(db, { ...prefs, changes: false }, at('12:00'), null)).toEqual([]);
    expect(collect()).toEqual([]);
    add(asha, [me, asha], 1000, 'Offline for a week');
    arriveFrom(asha, '2026-12-12T10:00:00.000Z');
    expect(collect()).toEqual([]);
  });

  it('joining a group (a new identity) does not announce its history', () => {
    const { db, me, asha, add, arriveFrom, collect } = setup();
    const mark = getSetting(db, CHANGES_MARK_KEY)!;
    add(asha, [me, asha], 1000, 'History');
    arriveFrom(asha);
    setSetting(db, CHANGES_MARK_KEY, mark.replace(me, 'someone-i-was-before'));
    expect(collect()).toEqual([]);
    add(asha, [me, asha], 1000, 'News');
    arriveFrom(asha);
    expect(collect()).toHaveLength(1);
  });

  it('a deleted group is one piece of news', () => {
    const { db, me, groupId, asha, add, arriveFrom, collect } = setup();
    const id = add(asha, [me, asha], 1000, 'Tea');
    arriveFrom(me);
    collect();
    deleteExpense(db, id);
    expect(deleteGroup(db, groupId).ok).toBe(true);
    arriveFrom(asha);
    expect(collect()).toMatchObject([{ title: 'Goa Trip', body: 'Asha deleted group “Goa Trip”', url: '/groups' }]);
  });

  it('is on by default, also for people who saved their settings before it existed', () => {
    expect(parsePrefs('{"budgets":false}').changes).toBe(true);
    expect(parsePrefs('{"changes":false}').changes).toBe(false);
  });
});

