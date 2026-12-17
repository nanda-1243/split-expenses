/**
 * Debt simplification
 * ===================
 * Input:  net balance per person (minor units, one currency, sums to 0).
 *         balance > 0  => person is owed money (creditor)
 *         balance < 0  => person owes money (debtor)
 * Output: a list of transfers {from, to, amount} that zeroes every balance.
 *
 * Why net balances are enough: any set of debts can be replaced by transfers
 * that settle each person's *net* position. Who-owes-whom history doesn't matter
 * for settling up, only the net.
 *
 * Minimising the NUMBER of transfers is NP-hard (it reduces to partitioning the
 * balances into the maximum number of disjoint zero-sum subsets: a subset of
 * size m needs exactly m-1 transfers, so total = nonZero - #subsets).
 *
 * Two strategies:
 *  1. simplifyOptimal: bitmask DP over subsets, exact minimum.
 *     Time O(2^n * n), memory O(2^n). Used when n (non-zero people) <= 16,
 *     which covers practically every real group (65k states, about 1M ops, <10 ms).
 *  2. simplifyGreedy: repeatedly match the largest creditor with the largest
 *     debtor (two max-heaps). Each step zeroes at least one person, so it
 *     produces at most n-1 transfers.
 *     Time O(n log n), memory O(n). Used for large groups.
 *
 * Both are deterministic (ties broken by personId), so every device shows the
 * same suggestions.
 */

export interface Transfer {
  from: string; // debtor personId
  to: string; // creditor personId
  amountMinor: number;
}

export const OPTIMAL_LIMIT = 16;

export function simplifyDebts(balances: Map<string, number>): Transfer[] {
  const entries = normalize(balances);
  return entries.length <= OPTIMAL_LIMIT ? optimalOn(entries) : greedyOn(entries);
}

export function simplifyGreedy(balances: Map<string, number>): Transfer[] {
  return greedyOn(normalize(balances));
}

export function simplifyOptimal(balances: Map<string, number>): Transfer[] {
  const entries = normalize(balances);
  if (entries.length > 24) throw new Error('simplifyOptimal: too many people for exact search');
  return optimalOn(entries);
}

type Entry = { id: string; amt: number };

/** Drop zeros, validate the zero-sum invariant, sort by id for determinism. */
function normalize(balances: Map<string, number>): Entry[] {
  let total = 0;
  const out: Entry[] = [];
  for (const [id, amt] of balances) {
    if (!Number.isSafeInteger(amt)) throw new Error(`simplify: non-integer balance for ${id}`);
    total += amt;
    if (amt !== 0) out.push({ id, amt });
  }
  // A non-zero total means the ledger is corrupt (e.g. split rows not matching the total).
  if (total !== 0) throw new Error(`simplify: balances do not sum to zero (off by ${total})`);
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// ---------------------------------------------------------------------------
// Greedy: O(n log n)
// ---------------------------------------------------------------------------
function greedyOn(entries: Entry[]): Transfer[] {
  // Max-heaps keyed by |amount|, tie-break on id (smaller id first).
  const cmp = (a: Entry, b: Entry) => (a.amt !== b.amt ? b.amt - a.amt : a.id < b.id ? -1 : 1);
  const creditors = new Heap<Entry>(cmp);
  const debtors = new Heap<Entry>(cmp);
  for (const e of entries) {
    if (e.amt > 0) creditors.push({ ...e });
    else debtors.push({ id: e.id, amt: -e.amt });
  }

  const transfers: Transfer[] = [];
  while (creditors.size > 0 && debtors.size > 0) {
    const c = creditors.pop()!;
    const d = debtors.pop()!;
    const x = Math.min(c.amt, d.amt);
    transfers.push({ from: d.id, to: c.id, amountMinor: x });
    // At least one side hits zero each iteration, so there are <= n-1 iterations.
    if (c.amt > x) creditors.push({ id: c.id, amt: c.amt - x });
    if (d.amt > x) debtors.push({ id: d.id, amt: d.amt - x });
  }
  return transfers;
}

// ---------------------------------------------------------------------------
// Optimal: O(2^n * n)
// ---------------------------------------------------------------------------
function optimalOn(entries: Entry[]): Transfer[] {
  const n = entries.length;
  if (n === 0) return [];
  const full = (1 << n) - 1;

  // sums[mask] = sum of balances in mask (built incrementally from lowest bit).
  const sums = new Float64Array(1 << n);
  for (let mask = 1; mask <= full; mask++) {
    const low = mask & -mask;
    sums[mask] = sums[mask ^ low] + entries[31 - Math.clz32(low)].amt;
  }

  // dp[mask] = max number of zero-sum "closings" achievable by adding the
  // elements of mask one at a time. That equals the max number of disjoint
  // zero-sum subsets mask can be partitioned into (when sums[mask] === 0).
  const dp = new Int8Array(1 << n);
  for (let mask = 1; mask <= full; mask++) {
    let best = 0;
    for (let m = mask; m; m &= m - 1) {
      const bit = m & -m;
      const v = dp[mask ^ bit];
      if (v > best) best = v;
    }
    dp[mask] = best + (sums[mask] === 0 ? 1 : 0);
  }

  // Reconstruct: walk down from `full`, removing an element that preserves the
  // dp value. Masks along the path with sum 0 delimit the zero-sum subsets.
  const groups: Entry[][] = [];
  let mask = full;
  let groupStartMask = full;
  while (mask) {
    let chosen = -1;
    const target = dp[mask] - (sums[mask] === 0 ? 1 : 0);
    for (let m = mask; m; m &= m - 1) {
      const bit = m & -m;
      if (dp[mask ^ bit] === target) {
        chosen = bit;
        break;
      }
    }
    const next = mask ^ chosen;
    if (next === 0 || sums[next] === 0) {
      groups.push(maskToEntries(groupStartMask ^ next, entries));
      groupStartMask = next;
    }
    mask = next;
  }

  // Each zero-sum subset of size m settles with exactly m-1 greedy transfers.
  return groups.flatMap(greedyOn);
}

function maskToEntries(mask: number, entries: Entry[]): Entry[] {
  const out: Entry[] = [];
  for (let i = 0; i < entries.length; i++) if (mask & (1 << i)) out.push(entries[i]);
  return out;
}

// ---------------------------------------------------------------------------
// Minimal binary heap
// ---------------------------------------------------------------------------
class Heap<T> {
  private a: T[] = [];
  constructor(private readonly cmp: (x: T, y: T) => number) {}
  get size() {
    return this.a.length;
  }
  push(v: T) {
    const a = this.a;
    a.push(v);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.cmp(a[i], a[p]) >= 0) break;
      [a[i], a[p]] = [a[p], a[i]];
      i = p;
    }
  }
  pop(): T | undefined {
    const a = this.a;
    if (a.length === 0) return undefined;
    const top = a[0];
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && this.cmp(a[l], a[m]) < 0) m = l;
        if (r < a.length && this.cmp(a[r], a[m]) < 0) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}
