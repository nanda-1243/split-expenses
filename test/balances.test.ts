import { describe, expect, it } from 'vitest';
import { computeSplits } from '../src/domain/splits';
import { mulberry32 } from './helpers';
import { counterpartyBalances, expenseAttribution, groupDebts, myTotals, netBalances, pairwiseDebts, type LedgerExpense } from '../src/domain/balances';

const exp = (id: string, payers: [string, number][], splits: [string, number][], currency = 'INR'): LedgerExpense => ({
  id,
  groupId: 'g',
  currency,
  payers: payers.map(([personId, amountMinor]) => ({ personId, amountMinor })),
  splits: splits.map(([personId, amountMinor]) => ({ personId, amountMinor })),
});

describe('balances', () => {
  // Hotel 3000 paid by A(2000)+B(1000), split equally among A,B,C.
  // Dinner 900 paid by C, split among B,C.
  const ledger = [
    exp('hotel', [['A', 2000], ['B', 1000]], [['A', 1000], ['B', 1000], ['C', 1000]]),
    exp('dinner', [['C', 900]], [['B', 450], ['C', 450]]),
  ];

  it('net = paid - owed, sums to zero', () => {
    const net = netBalances(ledger, []).get('INR')!;
    expect(Object.fromEntries(net)).toEqual({ A: 1000, B: -450, C: -550 });
  });

  it('pairwise: multi-payer attribution conserves money exactly, then nets pairs', () => {
    const d = pairwiseDebts(ledger, []);
    // Hotel: A +1000, B 0 (paid own share), C -1000 => C owes A 1000.
    // Dinner: C +450, B -450 => B owes C 450.
    const get = (f: string, t: string) => d.find((x) => x.from === f && x.to === t)?.amountMinor ?? 0;
    expect(get('C', 'A')).toBe(1000);
    expect(get('B', 'C')).toBe(450);
    expect(d).toHaveLength(2);
    // sum of pairwise nets per person == net balances
    const net = new Map<string, number>();
    for (const x of d) {
      net.set(x.from, (net.get(x.from) ?? 0) - x.amountMinor);
      net.set(x.to, (net.get(x.to) ?? 0) + x.amountMinor);
    }
    expect(Object.fromEntries(net)).toEqual({ A: 1000, B: -450, C: -550 });
  });

  it('attribution: two debtors, two creditors, awkward rounding', () => {
    // 1000 paid by A 667 + B 333, split equally among A, B, C (334/333/333).
    const t = expenseAttribution(exp('x', [['A', 667], ['B', 333]], [['A', 334], ['B', 333], ['C', 333]]));
    expect(t).toEqual([{ from: 'C', to: 'A', amountMinor: 333 }]);
    const t2 = expenseAttribution(exp('y', [['A', 700], ['B', 300]], [['A', 1], ['B', 1], ['C', 499], ['D', 499]]));
    const got = (id: string) => t2.filter((x) => x.to === id).reduce((a, b) => a + b.amountMinor, 0);
    const paid = (id: string) => t2.filter((x) => x.from === id).reduce((a, b) => a + b.amountMinor, 0);
    expect([got('A'), got('B'), paid('C'), paid('D')]).toEqual([699, 299, 499, 499]);
  });

  it('settlements reduce debt; simplified view has <= n-1 transfers', () => {
    const settled = groupDebts(ledger, [{ id: 's', groupId: 'g', currency: 'INR', fromPersonId: 'C', toPersonId: 'A', amountMinor: 550 }], true);
    expect(settled).toEqual([{ currency: 'INR', from: 'B', to: 'A', amountMinor: 450 }]);
  });

  it('keeps currencies separate', () => {
    const multi = [...ledger, exp('taxi', [['A', 1000]], [['A', 500], ['B', 500]], 'USD')];
    const d = groupDebts(multi, [], true);
    expect(d.filter((x) => x.currency === 'USD')).toEqual([{ currency: 'USD', from: 'B', to: 'A', amountMinor: 500 }]);
  });

  it('counterparty balances net across groups', () => {
    const debts = [
      { currency: 'INR', from: 'me', to: 'asha', amountMinor: 100 },
      { currency: 'INR', from: 'asha', to: 'me', amountMinor: 300 },
      { currency: 'INR', from: 'me', to: 'ravi', amountMinor: 50 },
    ];
    const cp = counterpartyBalances('me', debts);
    expect(cp.get('asha')!.get('INR')).toBe(200);
    expect(cp.get('ravi')!.get('INR')).toBe(-50);
    expect(myTotals(cp).get('INR')).toEqual({ owedToMe: 200, iOwe: 50 });
  });
});


describe('property: pairwise and simplified views reconcile with net balances', () => {
  it('holds for 300 random multi-payer ledgers', () => {
    const rnd = mulberry32(2026);
    const people = ['a', 'b', 'c', 'd', 'e', 'f'];
    for (let iter = 0; iter < 300; iter++) {
      const ledger: LedgerExpense[] = [];
      for (let k = 0; k < 1 + Math.floor(rnd() * 8); k++) {
        const total = 1 + Math.floor(rnd() * 100000);
        const participants = people.filter(() => rnd() < 0.6);
        if (participants.length === 0) participants.push('a');
        const split = computeSplits(total, 'shares', participants.map((p) => ({ personId: p, value: 1 + Math.floor(rnd() * 3) })));
        if (!split.ok) throw new Error('split failed');
        const p1 = people[Math.floor(rnd() * 6)];
        const p2 = people[Math.floor(rnd() * 6)];
        const first = p1 === p2 ? total : Math.floor(rnd() * total);
        const payers = p1 === p2 ? [{ personId: p1, amountMinor: total }] : [{ personId: p1, amountMinor: first }, { personId: p2, amountMinor: total - first }];
        ledger.push({ id: `e${k}`, groupId: 'g', currency: 'INR', payers, splits: split.value });
      }
      const net = netBalances(ledger, []).get('INR') ?? new Map<string, number>();
      for (const simplify of [false, true]) {
        const implied = new Map<string, number>();
        for (const d of groupDebts(ledger, [], simplify)) {
          implied.set(d.from, (implied.get(d.from) ?? 0) - d.amountMinor);
          implied.set(d.to, (implied.get(d.to) ?? 0) + d.amountMinor);
        }
        for (const p of people) expect(implied.get(p) ?? 0).toBe(net.get(p) ?? 0);
      }
    }
  });
});
