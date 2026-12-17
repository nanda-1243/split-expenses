import { describe, expect, it } from 'vitest';
import { computeSplits, validatePayers } from '../src/domain/splits';

const sumOf = (r: { amountMinor: number }[]) => r.reduce((a, b) => a + b.amountMinor, 0);

describe('computeSplits', () => {
  it('equal split assigns remainder deterministically by personId', () => {
    const r = computeSplits(10000, 'equal', [{ personId: 'c' }, { personId: 'a' }, { personId: 'b' }]);
    expect(r.ok && r.value).toEqual([
      { personId: 'c', amountMinor: 3333 },
      { personId: 'a', amountMinor: 3334 },
      { personId: 'b', amountMinor: 3333 },
    ]);
  });

  it('exact must match the total', () => {
    expect(computeSplits(1000, 'exact', [{ personId: 'a', value: 600 }, { personId: 'b', value: 300 }])).toEqual({
      ok: false,
      error: { code: 'EXACT_SUM_MISMATCH', diffMinor: 100 },
    });
    const ok = computeSplits(1000, 'exact', [{ personId: 'a', value: 600 }, { personId: 'b', value: 400 }]);
    expect(ok.ok && sumOf(ok.value)).toBe(1000);
  });

  it('percent uses basis points and must total 100%', () => {
    const r = computeSplits(999, 'percent', [
      { personId: 'a', value: 5000 },
      { personId: 'b', value: 2500 },
      { personId: 'c', value: 2500 },
    ]);
    expect(r.ok && r.value.map((x) => x.amountMinor)).toEqual([499, 250, 250]); // 499.5 / 249.75 / 249.75 -> largest remainders win
    expect(computeSplits(999, 'percent', [{ personId: 'a', value: 9000 }]).ok).toBe(false);
  });

  it('shares support fractional weights', () => {
    const r = computeSplits(3500, 'shares', [{ personId: 'a', value: 2 }, { personId: 'b', value: 1.5 }]);
    expect(r.ok && r.value.map((x) => x.amountMinor)).toEqual([2000, 1500]);
  });

  it('adjustment = equal split of remainder plus per-person extra', () => {
    // 1000 bill, a had a 200 extra drink: base 800 / 2 = 400 each, a pays 600.
    const r = computeSplits(1000, 'adjustment', [{ personId: 'a', value: 200 }, { personId: 'b' }]);
    expect(r.ok && r.value.map((x) => x.amountMinor)).toEqual([600, 400]);
    // a gets -1200 off: base 2200 -> 1100 each -> a would owe -100
    expect(computeSplits(1000, 'adjustment', [{ personId: 'a', value: -1200 }, { personId: 'b' }])).toEqual({
      ok: false,
      error: { code: 'NEGATIVE_SHARE', personId: 'a' },
    });
  });

  it('rejects duplicates and empty participant lists', () => {
    expect(computeSplits(100, 'equal', []).ok).toBe(false);
    expect(computeSplits(100, 'equal', [{ personId: 'a' }, { personId: 'a' }]).ok).toBe(false);
    expect(computeSplits(0, 'equal', [{ personId: 'a' }]).ok).toBe(false);
  });
});

describe('validatePayers', () => {
  it('supports multiple payers that cover the total', () => {
    const r = validatePayers(1000, [
      { personId: 'a', amountMinor: 700 },
      { personId: 'b', amountMinor: 300 },
      { personId: 'c', amountMinor: 0 },
    ]);
    expect(r.ok && r.value.length).toBe(2);
    expect(validatePayers(1000, [{ personId: 'a', amountMinor: 900 }])).toEqual({
      ok: false,
      error: { code: 'PAYER_SUM_MISMATCH', diffMinor: 100 },
    });
  });
});
