/**
 * Split computation: turns what the user typed (equal / exact / percent /
 * shares / adjustment) into an exact integer owed amount per person.
 *
 * Invariant on success: sum(splits.amountMinor) === totalMinor, every amount >= 0.
 * Rounding remainders are allocated deterministically (participants sorted by
 * personId) so every device computes byte-identical splits for the same input.
 */
import { allocate, sum } from './money';

export const SPLIT_TYPES = ['equal', 'exact', 'percent', 'shares', 'adjustment'] as const;
export type SplitType = (typeof SPLIT_TYPES)[number];

export interface SplitInput {
  personId: string;
  /**
   * Meaning depends on split type:
   *  - equal:      ignored (presence in the list = participates)
   *  - exact:      owed amount in minor units
   *  - percent:    basis points (12.5% = 1250, total must be 10000)
   *  - shares:     weight, may be fractional (1, 2, 0.5)
   *  - adjustment: minor units added (+) or removed (-) on top of an equal split
   */
  value?: number;
}

export interface ComputedSplit {
  personId: string;
  amountMinor: number;
}

export type SplitError =
  | { code: 'INVALID_TOTAL' }
  | { code: 'NO_PARTICIPANTS' }
  | { code: 'DUPLICATE_PARTICIPANT'; personId: string }
  | { code: 'INVALID_VALUE'; personId: string }
  | { code: 'EXACT_SUM_MISMATCH'; diffMinor: number } // positive = under-allocated
  | { code: 'PERCENT_SUM_MISMATCH'; diffBasisPoints: number }
  | { code: 'ZERO_SHARES' }
  | { code: 'NEGATIVE_SHARE'; personId: string };

export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };

const SHARE_SCALE = 1000; // supports up to 3 decimal places in share weights

export function computeSplits(
  totalMinor: number,
  type: SplitType,
  inputs: SplitInput[],
): Result<ComputedSplit[], SplitError> {
  if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0) return err({ code: 'INVALID_TOTAL' });
  if (inputs.length === 0) return err({ code: 'NO_PARTICIPANTS' });

  const seen = new Set<string>();
  for (const i of inputs) {
    if (seen.has(i.personId)) return err({ code: 'DUPLICATE_PARTICIPANT', personId: i.personId });
    seen.add(i.personId);
  }

  // Deterministic order for remainder allocation; output keeps input order.
  const sorted = [...inputs].sort((a, b) => (a.personId < b.personId ? -1 : a.personId > b.personId ? 1 : 0));
  const byId = (amounts: number[]) => {
    const m = new Map(sorted.map((s, idx) => [s.personId, amounts[idx]]));
    return inputs.map((i) => ({ personId: i.personId, amountMinor: m.get(i.personId)! }));
  };

  switch (type) {
    case 'equal':
      return ok(byId(allocate(totalMinor, sorted.map(() => 1))));

    case 'exact': {
      for (const i of sorted) {
        if (!Number.isSafeInteger(i.value) || (i.value as number) < 0) {
          return err({ code: 'INVALID_VALUE', personId: i.personId });
        }
      }
      const diff = totalMinor - sum(sorted.map((i) => i.value as number));
      if (diff !== 0) return err({ code: 'EXACT_SUM_MISMATCH', diffMinor: diff });
      return ok(byId(sorted.map((i) => i.value as number)));
    }

    case 'percent': {
      for (const i of sorted) {
        if (!Number.isSafeInteger(i.value) || (i.value as number) < 0) {
          return err({ code: 'INVALID_VALUE', personId: i.personId });
        }
      }
      const diff = 10000 - sum(sorted.map((i) => i.value as number));
      if (diff !== 0) return err({ code: 'PERCENT_SUM_MISMATCH', diffBasisPoints: diff });
      return ok(byId(allocate(totalMinor, sorted.map((i) => i.value as number))));
    }

    case 'shares': {
      const weights: number[] = [];
      for (const i of sorted) {
        const v = i.value ?? NaN;
        if (!Number.isFinite(v) || v < 0) return err({ code: 'INVALID_VALUE', personId: i.personId });
        weights.push(Math.round(v * SHARE_SCALE));
      }
      if (sum(weights) === 0) return err({ code: 'ZERO_SHARES' });
      return ok(byId(allocate(totalMinor, weights)));
    }

    case 'adjustment': {
      for (const i of sorted) {
        if (i.value !== undefined && !Number.isSafeInteger(i.value)) {
          return err({ code: 'INVALID_VALUE', personId: i.personId });
        }
      }
      const adjustments = sorted.map((i) => i.value ?? 0);
      const base = totalMinor - sum(adjustments);
      if (base < 0) return err({ code: 'EXACT_SUM_MISMATCH', diffMinor: base });
      const equalParts = allocate(base, sorted.map(() => 1));
      const amounts = equalParts.map((p, idx) => p + adjustments[idx]);
      const negIdx = amounts.findIndex((a) => a < 0);
      if (negIdx >= 0) return err({ code: 'NEGATIVE_SHARE', personId: sorted[negIdx].personId });
      return ok(byId(amounts));
    }
  }
}

export interface PayerInput {
  personId: string;
  amountMinor: number;
}

export type PayerError =
  | { code: 'NO_PAYERS' }
  | { code: 'INVALID_PAYER_AMOUNT'; personId: string }
  | { code: 'DUPLICATE_PAYER'; personId: string }
  | { code: 'PAYER_SUM_MISMATCH'; diffMinor: number };

/** Multiple payers must cover the bill exactly. Zero-amount payers are dropped. */
export function validatePayers(totalMinor: number, payers: PayerInput[]): Result<PayerInput[], PayerError> {
  const nonZero = payers.filter((p) => p.amountMinor !== 0);
  if (nonZero.length === 0) return err({ code: 'NO_PAYERS' });
  const seen = new Set<string>();
  for (const p of nonZero) {
    if (!Number.isSafeInteger(p.amountMinor) || p.amountMinor < 0) {
      return err({ code: 'INVALID_PAYER_AMOUNT', personId: p.personId });
    }
    if (seen.has(p.personId)) return err({ code: 'DUPLICATE_PAYER', personId: p.personId });
    seen.add(p.personId);
  }
  const diff = totalMinor - sum(nonZero.map((p) => p.amountMinor));
  if (diff !== 0) return err({ code: 'PAYER_SUM_MISMATCH', diffMinor: diff });
  return ok(nonZero);
}

/** Human-readable message for form validation. */
export function describeSplitError(e: SplitError | PayerError, fmt: (minor: number) => string): string {
  switch (e.code) {
    case 'INVALID_TOTAL': return 'Enter an amount greater than zero.';
    case 'NO_PARTICIPANTS': return 'Pick at least one person to split with.';
    case 'DUPLICATE_PARTICIPANT': return 'A person appears twice in the split.';
    case 'INVALID_VALUE': return 'One of the split values is invalid.';
    case 'EXACT_SUM_MISMATCH':
      return e.diffMinor > 0 ? `${fmt(e.diffMinor)} left to assign.` : `Over by ${fmt(-e.diffMinor)}.`;
    case 'PERCENT_SUM_MISMATCH':
      return e.diffBasisPoints > 0
        ? `${(e.diffBasisPoints / 100).toFixed(2)}% left to assign.`
        : `Over by ${(-e.diffBasisPoints / 100).toFixed(2)}%.`;
    case 'ZERO_SHARES': return 'Give at least one person a share.';
    case 'NEGATIVE_SHARE': return 'An adjustment makes someone’s share negative.';
    case 'NO_PAYERS': return 'Who paid?';
    case 'INVALID_PAYER_AMOUNT': return 'A paid amount is invalid.';
    case 'DUPLICATE_PAYER': return 'A payer appears twice.';
    case 'PAYER_SUM_MISMATCH':
      return e.diffMinor > 0 ? `Payers are short by ${fmt(e.diffMinor)}.` : `Payers exceed the total by ${fmt(-e.diffMinor)}.`;
  }
}

function ok<T>(value: T): { ok: true; value: T } {
  return { ok: true, value };
}
function err<E>(error: E): { ok: false; error: E } {
  return { ok: false, error };
}
