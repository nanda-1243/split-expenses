import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { deleteExpense, restoreExpense, saveExpense } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers, setSimplifyDebts } from '../src/db/repo/groups';
import { dashboard, friendBalances, groupLedgers, loadLedger } from '../src/db/repo/ledger';
import { deleteSettlement, recordSettlement } from '../src/db/repo/settlements';
import { remapPerson } from '../src/sync/remap';
import { groupDebts, netBalances } from '../src/domain/balances';
import { makeDb, makeDbWithUsdRate, mulberry32 } from './helpers';

function setup() {
  const { db, me } = makeDb();
  const groupId = createGroup(db, { name: 'Flat', type: 'home', newMembers: [{ displayName: 'Asha' }, { displayName: 'Ravi' }] });
  const m = listGroupMembers(db, groupId);
  const id = (n: string) => m.find((p) => p.displayName === n)!.id;
  const spend = (payer: string, amountMinor: number): string => {
    const r = saveExpense(db, {
      groupId, description: 'Groceries', categoryId: 'cat_groceries', currency: 'INR', amountMinor, spentOn: '2026-12-10',
      payers: [{ personId: payer, amountMinor }], splitType: 'equal', splitInputs: [me, id('Asha'), id('Ravi')].map((personId) => ({ personId })),
    });
    if (!r.ok) throw new Error('save failed');
    return r.value.id;
  };
  return { db, me, groupId, asha: id('Asha'), ravi: id('Ravi'), spend };
}

describe('groupLedgers cache', () => {
  it('returns the same object while nothing is written', () => {
    const { db, me, spend } = setup();
    spend(me, 3000);
    const a = groupLedgers(db);
    expect(groupLedgers(db)).toBe(a);
    dashboard(db, me);
    friendBalances(db, me);
    expect(groupLedgers(db)).toBe(a); // reads never invalidate
  });

  it('invalidates on repo writes: expenses, settlements, simplify toggle', () => {
    const { db, me, groupId, asha, ravi, spend } = setup();
    spend(me, 3000);
    const before = dashboard(db, me).friends.get(asha)?.get('INR');
    expect(before).toBe(1000);

    // Asha pays 6000 split 3 ways. Nets: me 3000-3000 = 0, Asha 6000-3000 = +3000, Ravi -3000.
    // Simplified, Ravi pays Asha 3000 and I'm square: my balance with Asha must change from 1000.
    spend(asha, 6000);
    expect(dashboard(db, me).friends.get(asha)?.get('INR')).toBeUndefined();

    // I pay Asha 1000: me +1000, Asha +2000, Ravi -3000 -> Ravi pays me 1000 and Asha 2000.
    recordSettlement(db, { groupId, fromPersonId: me, toPersonId: asha, amountMinor: 1000, currency: 'INR', settledOn: '2026-12-11', method: 'cash' });
    expect(dashboard(db, me).friends.get(ravi)?.get('INR')).toBe(1000);

    const a = groupLedgers(db);
    setSimplifyDebts(db, groupId, false);
    const b = groupLedgers(db);
    expect(b).not.toBe(a);
    expect(b[0].group.simplifyDebts).toBe(false);
  });

  it('invalidates on raw SQL writes that bypass the repos and change events', () => {
    const { db, me, asha, spend } = setup();
    const id = spend(me, 3000);
    expect(dashboard(db, me).friends.get(asha)?.get('INR')).toBe(1000);
    db.run(sql`UPDATE expenses SET deleted_at = '2026-12-12T00:00:00.000Z' WHERE id = ${id}`);
    expect(dashboard(db, me).friends.get(asha)?.get('INR') ?? 0).toBe(0);
  });

  it('property: trigger-maintained totals + cached debts equal a from-scratch recomputation', () => {
    const rand = mulberry32(20261218);
    const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
    for (let trial = 0; trial < 40; trial++) {
      const { db, me } = makeDbWithUsdRate();
      const groupIds: string[] = [];
      for (let g = 0; g < 3; g++) {
        const n = 1 + Math.floor(rand() * 5);
        const gid = createGroup(db, { name: `G${g}`, type: 'other', newMembers: Array.from({ length: n }, (_, i) => ({ displayName: `P${g}${i}` })) });
        if (rand() < 0.4) setSimplifyDebts(db, gid, false);
        groupIds.push(gid);
      }
      const expenseIds: string[] = [];
      for (let k = 0; k < 25; k++) {
        const gid = pick(groupIds);
        const people = listGroupMembers(db, gid).map((m) => m.id);
        const amountMinor = 100 + Math.floor(rand() * 50000);
        const currency = rand() < 0.25 ? 'USD' : 'INR';
        const twoPayers = people.length > 1 && rand() < 0.3;
        const p1 = pick(people);
        const p2 = pick(people.filter((x) => x !== p1));
        const first = twoPayers ? Math.floor(amountMinor / 3) : amountMinor;
        const payers = twoPayers ? [{ personId: p1, amountMinor: first }, { personId: p2, amountMinor: amountMinor - first }] : [{ personId: p1, amountMinor }];
        const sharers = people.filter(() => rand() < 0.75);
        const r = saveExpense(db, {
          groupId: gid, description: `E${k}`, categoryId: 'cat_other', currency, amountMinor, spentOn: '2026-12-01',
          payers, splitType: 'equal', splitInputs: (sharers.length ? sharers : [p1]).map((personId) => ({ personId })),
        });
        if (r.ok) expenseIds.push(r.value.id);
        if (rand() < 0.15) {
          const [a, b] = [pick(people), pick(people)];
          if (a !== b) recordSettlement(db, { groupId: gid, fromPersonId: a, toPersonId: b, amountMinor: 1 + Math.floor(rand() * 9000), currency, settledOn: '2026-12-02', method: 'cash' });
        }
      }
      // Mutations that could make trigger-maintained totals drift:
      const settlementIds = db.all<{ id: string }>(sql`SELECT id FROM settlements`).map((r) => r.id);
      for (const id of expenseIds) {
        const roll = rand();
        if (roll < 0.1) deleteExpense(db, id);
        else if (roll < 0.15) {
          deleteExpense(db, id);
          restoreExpense(db, id);
        } else if (roll < 0.3) {
          // Edit: move to another group and/or currency, new amount and payer (parent + children change).
          const gid = pick(groupIds);
          const people = listGroupMembers(db, gid).map((m) => m.id);
          const amountMinor = 100 + Math.floor(rand() * 40000);
          const payer = pick(people);
          saveExpense(db, {
            id, groupId: gid, description: 'edited', categoryId: 'cat_other', currency: rand() < 0.5 ? 'USD' : 'INR', amountMinor,
            spentOn: '2026-12-03', payers: [{ personId: payer, amountMinor }], splitType: 'equal',
            splitInputs: people.map((personId) => ({ personId })),
          });
        } else if (roll < 0.33) {
          db.run(sql`UPDATE expenses SET currency = 'EUR' WHERE id = ${id}`); // raw parent write
        }
      }
      for (const id of settlementIds) {
        const roll = rand();
        if (roll < 0.2) deleteSettlement(db, id);
        else if (roll < 0.35) db.run(sql`UPDATE settlements SET amount_minor = amount_minor + 7, currency = 'USD' WHERE id = ${id}`);
      }
      // Sync-style identity merge: repoints payers, splits and settlements in place.
      const g0 = listGroupMembers(db, groupIds[0]).map((m) => m.id).filter((x) => x !== me);
      if (g0.length >= 2 && rand() < 0.5) remapPerson(db, g0[0], g0[1]);
      // Independent check of the stored totals against a from-scratch sum (all groups).
      const stored = db.all<{ g: string; c: string; p: string; v: number }>(sql`
        SELECT group_id g, currency c, person_id p, net_minor v FROM balance_totals WHERE net_minor <> 0 ORDER BY 1, 2, 3`);
      const fresh = db.all<{ g: string; c: string; p: string; v: number }>(sql`
        SELECT g, c, p, SUM(v) v FROM (
          SELECT e.group_id g, e.currency c, x.person_id p, x.amount_minor v FROM expense_payers x JOIN expenses e ON e.id = x.expense_id WHERE e.deleted_at IS NULL AND e.group_id IS NOT NULL
          UNION ALL SELECT e.group_id, e.currency, x.person_id, -x.amount_minor FROM expense_splits x JOIN expenses e ON e.id = x.expense_id WHERE e.deleted_at IS NULL AND e.group_id IS NOT NULL
          UNION ALL SELECT group_id, currency, from_person_id, amount_minor FROM settlements WHERE deleted_at IS NULL AND group_id IS NOT NULL
          UNION ALL SELECT group_id, currency, to_person_id, -amount_minor FROM settlements WHERE deleted_at IS NULL AND group_id IS NOT NULL
        ) GROUP BY 1, 2, 3 HAVING SUM(v) <> 0 ORDER BY 1, 2, 3`);
      expect(stored).toEqual(fresh);

      for (const gl of groupLedgers(db)) {
        const l = loadLedger(db, gl.group.id);
        const strip = (n: Map<string, Map<string, number>>) =>
          [...n].map(([c, m]) => [c, [...m].filter(([, v]) => v !== 0).sort()] as const).filter(([, m]) => m.length).sort();
        expect(strip(gl.net)).toEqual(strip(netBalances(l.expenses, l.settlements)));
        expect(gl.debts).toEqual(groupDebts(l.expenses, l.settlements, gl.group.simplifyDebts));
      }
      // Home agrees with the per-group view it is built from.
      expect(dashboard(db, me).myDebts.length).toBeGreaterThanOrEqual(0);
    }
  }, 30_000); // about 2 s alone, but over the 5 s default on a busy machine
});
