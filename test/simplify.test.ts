import { describe, expect, it } from 'vitest';
import { simplifyDebts, simplifyGreedy, simplifyOptimal, type Transfer } from '../src/domain/simplify';
import { mulberry32 } from './helpers';

function applyTransfers(balances: Map<string, number>, transfers: Transfer[]) {
  const b = new Map(balances);
  for (const t of transfers) {
    expect(t.amountMinor).toBeGreaterThan(0);
    b.set(t.from, (b.get(t.from) ?? 0) + t.amountMinor);
    b.set(t.to, (b.get(t.to) ?? 0) - t.amountMinor);
  }
  return [...b.values()].every((v) => v === 0);
}

/** Brute force: minimum transfers = nonZero - max number of disjoint zero-sum subsets. */
function bruteForceMin(values: number[]): number {
  const nz = values.filter((v) => v !== 0);
  const n = nz.length;
  const memo = new Map<number, number>();
  const sumMask = (m: number) => nz.reduce((s, v, i) => (m & (1 << i) ? s + v : s), 0);
  const best = (mask: number): number => {
    if (mask === 0) return 0;
    if (memo.has(mask)) return memo.get(mask)!;
    const low = mask & -mask;
    let r = 0;
    // enumerate zero-sum subsets containing the lowest element
    for (let sub = mask; sub; sub = (sub - 1) & mask) {
      if (sub & low && sumMask(sub) === 0) r = Math.max(r, 1 + best(mask ^ sub));
    }
    memo.set(mask, r);
    return r;
  };
  return n - best((1 << n) - 1);
}

const toMap = (o: Record<string, number>) => new Map(Object.entries(o));

describe('simplifyDebts', () => {
  it('classic chain A->B->C collapses to A->C', () => {
    // A owes B 100, B owes C 100 => A: -100, B: 0, C: +100
    expect(simplifyDebts(toMap({ A: -100, B: 0, C: 100 }))).toEqual([{ from: 'A', to: 'C', amountMinor: 100 }]);
  });

  it('finds independent zero-sum pairs (optimal beats greedy)', () => {
    // {a,e,f} and {b,c,d} are independent zero-sum subsets: optimal = 2 + 2 = 4.
    // Greedy pairs a(4) with d(-6) first and ends up needing 5.
    const b = toMap({ a: 4, b: 3, c: 3, d: -6, e: -2, f: -2 });
    expect(simplifyGreedy(b)).toHaveLength(5);
    expect(simplifyOptimal(b)).toHaveLength(4);
    const tricky = toMap({ a: 5, b: 3, c: 2, d: -4, e: -6 }); // {a..}: optimal 4
    expect(simplifyOptimal(tricky).length).toBeLessThanOrEqual(simplifyGreedy(tricky).length);
    const split = toMap({ p: 10, q: -10, r: 7, s: -3, t: -4 });
    expect(simplifyOptimal(split)).toHaveLength(3); // {p,q} + {r,s,t}
  });

  it('throws if balances do not net to zero', () => {
    expect(() => simplifyDebts(toMap({ a: 1, b: 0 }))).toThrow(/sum to zero/);
  });

  it('property: settles everything; optimal is truly minimal; greedy <= n-1', () => {
    const rnd = mulberry32(42);
    for (let iter = 0; iter < 400; iter++) {
      const n = 2 + Math.floor(rnd() * 9);
      const vals: number[] = [];
      for (let i = 0; i < n - 1; i++) vals.push(Math.floor((rnd() - 0.5) * (rnd() < 0.3 ? 10 : 100000)));
      vals.push(-vals.reduce((a, b) => a + b, 0));
      const balances = new Map(vals.map((v, i) => [`p${String(i).padStart(2, '0')}`, v]));
      const nonZero = vals.filter((v) => v !== 0).length;

      const g = simplifyGreedy(balances);
      const o = simplifyOptimal(balances);
      expect(applyTransfers(balances, g)).toBe(true);
      expect(applyTransfers(balances, o)).toBe(true);
      expect(g.length).toBeLessThanOrEqual(Math.max(0, nonZero - 1));
      expect(o.length).toBeLessThanOrEqual(g.length);
      expect(o.length).toBe(bruteForceMin(vals));
    }
  });

  it('is deterministic regardless of map insertion order', () => {
    const a = simplifyDebts(toMap({ x: 50, y: -20, z: -30 }));
    const b = simplifyDebts(toMap({ z: -30, x: 50, y: -20 }));
    expect(a).toEqual(b);
  });

  it('large groups fall back to greedy fast', () => {
    const rnd = mulberry32(7);
    const vals = Array.from({ length: 2000 }, () => Math.floor((rnd() - 0.5) * 1e6));
    vals.push(-vals.reduce((x, y) => x + y, 0));
    const balances = new Map(vals.map((v, i) => [`u${i}`, v]));
    const t0 = performance.now();
    const t = simplifyDebts(balances);
    expect(performance.now() - t0).toBeLessThan(200);
    expect(applyTransfers(balances, t)).toBe(true);
  });
});
