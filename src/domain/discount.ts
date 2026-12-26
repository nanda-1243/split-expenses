/**
 * Discounts and refunds: money that came back on bills already in the ledger.
 *
 * Stored as an expense with a NEGATIVE amount: "payers" are whoever got the money back, "splits" are
 * how much each person's cost drops. Every total and balance is a sum, so it corrects itself. The
 * editor, importer and repo inputs use positive numbers; only the stored rows are negative.
 */
import { allocate } from './money';

export const isDiscount = (e: { amountMinor: number }): boolean => e.amountMinor < 0;

/**
 * Share a discount over several bills the way the bills themselves were shared: someone who had 30%
 * of those bills gets 30% of the discount. Null when nobody in `people` had a share.
 */
export function discountShares(totalMinor: number, bills: { splits: { personId: string; amountMinor: number }[] }[], people: string[]): Map<string, number> | null {
  const weight = new Map(people.map((id) => [id, 0]));
  for (const b of bills) for (const s of b.splits) if (weight.has(s.personId)) weight.set(s.personId, weight.get(s.personId)! + s.amountMinor);
  const ids = [...weight.keys()].filter((id) => weight.get(id)! > 0).sort(); // same order on every phone
  if (!ids.length) return null;
  const parts = allocate(totalMinor, ids.map((id) => weight.get(id)!));
  return new Map(ids.map((id, i) => [id, parts[i]]));
}
