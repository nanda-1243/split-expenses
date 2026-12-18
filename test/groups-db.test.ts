import { describe, expect, it } from 'vitest';
import { listExpenses, saveExpense } from '../src/db/repo/expenses';
import {
  archiveGroup,
  createGroup,
  deleteGroup,
  getGroup,
  getOrCreateDirectGroup,
  getTripChecklist,
  listGroupMembers,
  listGroups,
  removeMember,
  setSimplifyDebts,
  setTripChecklistItem,
  unarchiveGroup,
  updateGroup,
} from '../src/db/repo/groups';
import { friendBalances, groupListPreview, pickSettleTarget, recentActivity } from '../src/db/repo/ledger';
import { createPerson } from '../src/db/repo/people';
import { listSettlements, recordSettlement } from '../src/db/repo/settlements';
import { makeDbWithUsdRate } from './helpers';

function setup() {
  const { db, me } = makeDbWithUsdRate();
  const groupId = createGroup(db, { name: 'Goa Trip', type: 'trip', newMembers: [{ displayName: 'Asha' }, { displayName: 'Ravi' }] });
  const m = listGroupMembers(db, groupId);
  const id = (n: string) => m.find((p) => p.displayName === n)!.id;
  return { db, me, groupId, asha: id('Asha'), ravi: id('Ravi') };
}

const dinner = (groupId: string, payer: string, sharers: string[], amountMinor = 90000, currency = 'INR') => ({
  groupId, description: 'Dinner', categoryId: 'cat_food', currency, amountMinor, spentOn: '2026-12-20',
  payers: [{ personId: payer, amountMinor }], splitType: 'equal' as const, splitInputs: sharers.map((personId) => ({ personId })),
});

describe('createGroup with trip dates', () => {
  it('stores valid dates and rejects invalid ones', () => {
    const { db } = makeDbWithUsdRate();
    const id = createGroup(db, { name: 'Manali', type: 'trip', newMembers: [], startOn: '2026-12-24', endOn: '2026-12-28' });
    expect(getGroup(db, id)).toMatchObject({ startOn: '2026-12-24', endOn: '2026-12-28' });
    expect(() => createGroup(db, { name: 'Bad', type: 'trip', newMembers: [], startOn: '2026-12-28', endOn: '2026-12-24' })).toThrow(/END_BEFORE_START/);
  });
});

describe('updateGroup', () => {
  it('renames, retypes (emoji follows the default), sets dates and audits', () => {
    const { db, groupId } = setup();
    const res = updateGroup(db, groupId, { name: '  Goa 2026 ', type: 'event', startOn: '2026-12-20', endOn: '2026-12-23' });
    expect(res.ok).toBe(true);
    const g = getGroup(db, groupId)!;
    expect(g).toMatchObject({ name: 'Goa 2026', type: 'event', emoji: '🎉', startOn: '2026-12-20', endOn: '2026-12-23', rev: 2 });
    const log = recentActivity(db, { groupId }).find((a) => a.action === 'update')!;
    expect(log.summary).toBe('Renamed “Goa Trip” to “Goa 2026”');
    expect(JSON.parse(log.beforeJson!).name).toBe('Goa Trip');

    // Clearing only the end date keeps the start.
    expect(updateGroup(db, groupId, { endOn: null }).ok).toBe(true);
    expect(getGroup(db, groupId)).toMatchObject({ startOn: '2026-12-20', endOn: null });
  });

  it('rejects bad input and is a no-op when nothing changes', () => {
    const { db, groupId, asha } = setup();
    expect(updateGroup(db, groupId, { name: '   ' })).toEqual({ ok: false, error: { code: 'EMPTY_NAME' } });
    expect(updateGroup(db, groupId, { startOn: '2026-12-24', endOn: '2026-12-01' })).toEqual({ ok: false, error: { code: 'BAD_DATES', reason: 'END_BEFORE_START' } });
    expect(updateGroup(db, groupId, { defaultCurrency: 'rupees' })).toEqual({ ok: false, error: { code: 'BAD_CURRENCY' } });
    expect(updateGroup(db, 'missing', { name: 'x' })).toEqual({ ok: false, error: { code: 'NOT_FOUND' } });
    const direct = getOrCreateDirectGroup(db, asha);
    expect(updateGroup(db, direct, { type: 'trip' })).toEqual({ ok: false, error: { code: 'DIRECT_TYPE' } });
    expect(updateGroup(db, groupId, { name: 'Goa Trip' }).ok).toBe(true);
    expect(getGroup(db, groupId)!.rev).toBe(1);
  });

  it('keeps a custom emoji when the type changes', () => {
    const { db } = makeDbWithUsdRate();
    const id = createGroup(db, { name: 'Flat', type: 'home', emoji: '🏢', newMembers: [] });
    updateGroup(db, id, { type: 'other' });
    expect(getGroup(db, id)!.emoji).toBe('🏢');
  });
});

describe('removeMember', () => {
  it('refuses while the member has an open balance, then allows it once settled', () => {
    const { db, me, groupId, asha, ravi } = setup();
    saveExpense(db, dinner(groupId, me, [me, asha, ravi]));
    const blocked = removeMember(db, groupId, ravi);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.error.code).toBe('NONZERO_BALANCE');
      if (blocked.error.code === 'NONZERO_BALANCE') expect([...blocked.error.balances]).toEqual([['INR', -30000]]);
    }
    recordSettlement(db, { groupId, fromPersonId: ravi, toPersonId: me, amountMinor: 30000, currency: 'INR', method: 'cash' });
    expect(removeMember(db, groupId, ravi)).toEqual({ ok: true, value: undefined });
    expect(listGroupMembers(db, groupId).map((p) => p.displayName).sort()).toEqual(['Asha', 'Me']);
    // History still references Ravi.
    expect(listExpenses(db, me, { groupId })).toHaveLength(1);
    expect(recentActivity(db, { groupId })[0].summary).toBe('Removed Ravi from “Goa Trip”');
    expect(removeMember(db, groupId, ravi)).toEqual({ ok: false, error: { code: 'NOT_A_MEMBER' } });
  });

  it('never removes yourself or someone from a 1:1 group', () => {
    const { db, me, groupId, asha } = setup();
    expect(removeMember(db, groupId, me)).toEqual({ ok: false, error: { code: 'IS_SELF' } });
    const direct = getOrCreateDirectGroup(db, asha);
    expect(removeMember(db, direct, asha)).toEqual({ ok: false, error: { code: 'DIRECT_GROUP' } });
  });
});

describe('deleteGroup', () => {
  it('refuses while unsettled; once settled soft-deletes group, expenses and settlements', () => {
    const { db, me, groupId, asha } = setup();
    saveExpense(db, dinner(groupId, me, [me, asha], 50000));
    expect(deleteGroup(db, groupId)).toEqual({ ok: false, error: { code: 'NOT_SETTLED', openCount: 2 } });
    recordSettlement(db, { groupId, fromPersonId: asha, toPersonId: me, amountMinor: 25000, currency: 'INR', method: 'cash' });
    expect(deleteGroup(db, groupId).ok).toBe(true);
    expect(getGroup(db, groupId)!.deletedAt).not.toBeNull();
    expect(listGroups(db, { includeArchived: true }).find((g) => g.id === groupId)).toBeUndefined();
    expect(listExpenses(db, me, { groupId })).toHaveLength(0);
    expect(listSettlements(db, groupId)).toHaveLength(0);
    expect(recentActivity(db, { groupId })[0]).toMatchObject({ action: 'delete', summary: 'Deleted group “Goa Trip”' });
    expect(deleteGroup(db, groupId)).toEqual({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('counts open balances in every currency', () => {
    const { db, me, groupId, asha } = setup();
    saveExpense(db, dinner(groupId, me, [me, asha], 2000, 'USD'));
    expect(deleteGroup(db, groupId)).toEqual({ ok: false, error: { code: 'NOT_SETTLED', openCount: 2 } });
  });
});

describe('archive / unarchive', () => {
  it('round-trips', () => {
    const { db, groupId } = setup();
    archiveGroup(db, groupId, true);
    expect(listGroups(db).some((g) => g.id === groupId)).toBe(false);
    unarchiveGroup(db, groupId);
    expect(listGroups(db).some((g) => g.id === groupId)).toBe(true);
  });
});

describe('trip checklist', () => {
  it('persists ticks per group', () => {
    const { db, groupId } = setup();
    setTripChecklistItem(db, groupId, 'tickets', true);
    setTripChecklistItem(db, groupId, 'stay', true);
    setTripChecklistItem(db, groupId, 'tickets', false);
    expect([...getTripChecklist(db, groupId)]).toEqual(['stay']);
    expect(getTripChecklist(db, 'other').size).toBe(0);
  });
});

describe('groupListPreview', () => {
  it('shows my debts first, then others, with a "+N more" count', () => {
    const { db, me, groupId, asha, ravi } = setup();
    setSimplifyDebts(db, groupId, false);
    saveExpense(db, dinner(groupId, me, [me, asha], 20000)); // Asha owes me 100
    saveExpense(db, dinner(groupId, ravi, [ravi, me], 60000)); // I owe Ravi 300
    saveExpense(db, dinner(groupId, asha, [asha, ravi], 100000)); // Ravi owes Asha 500
    const p = groupListPreview(db, me).get(groupId)!;
    expect(p.settled).toBe(false);
    expect(p.myNet.get('INR')).toBe(10000 - 30000);
    expect(p.lines.map((l) => [l.direction, l.amountMinor])).toEqual([['out', 30000], ['in', 10000]]);
    expect(p.more).toBe(1);
    const empty = createGroup(db, { name: 'Empty', type: 'home', newMembers: [] });
    expect(groupListPreview(db, me).get(empty)).toMatchObject({ settled: true, lines: [], more: 0 });
  });
});

describe('friendBalances', () => {
  it('nets across groups, classifies status and picks the settle target', () => {
    const { db, me, groupId, asha, ravi } = setup();
    const flat = createGroup(db, { name: 'Flat', type: 'home', newMembers: [], existingMemberIds: [asha] });
    saveExpense(db, dinner(groupId, asha, [asha, me], 20000)); // I owe Asha 100 (trip)
    saveExpense(db, dinner(flat, me, [me, asha], 60000)); // Asha owes me 300 (flat)
    saveExpense(db, dinner(groupId, ravi, [ravi, me], 40000)); // I owe Ravi 200
    const lone = createPerson(db, { displayName: 'Zed' });
    getOrCreateDirectGroup(db, lone);

    const list = friendBalances(db, me);
    const a = list.find((f) => f.personId === asha)!;
    const r = list.find((f) => f.personId === ravi)!;
    const z = list.find((f) => f.personId === lone)!;
    expect(a).toMatchObject({ status: 'will_get', name: 'Asha' });
    expect(a.net.get('INR')).toBe(20000);
    expect(a.sharedGroupIds.sort()).toEqual([groupId, flat].sort());
    // Overall Asha owes me, so Settle opens the Flat group where she owes 300.
    expect(pickSettleTarget(a, me)).toMatchObject({ groupId: flat, from: asha, to: me, amountMinor: 30000 });
    expect(r.status).toBe('will_pay');
    expect(pickSettleTarget(r, me)).toMatchObject({ groupId, from: me, to: ravi, amountMinor: 20000 });
    expect(z).toMatchObject({ status: 'settled', debts: [] });
    expect(pickSettleTarget(z, me)).toBeNull();
    // Open balances sorted first, largest first.
    expect(list.map((f) => f.name)).toEqual(['Asha', 'Ravi', 'Zed']);
  });

  it('marks opposite-sign multi-currency balances as mixed', () => {
    const { db, me, groupId, asha } = setup();
    saveExpense(db, dinner(groupId, me, [me, asha], 20000, 'INR'));
    saveExpense(db, dinner(groupId, asha, [me, asha], 2000, 'USD'));
    expect(friendBalances(db, me).find((f) => f.personId === asha)!.status).toBe('mixed');
  });
});
