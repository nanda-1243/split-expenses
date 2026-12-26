import { describe, expect, it } from 'vitest';
import { spendingRows, spendingShareText } from '../src/features/group/spendingShare';

const members = [
  { personId: 'a', name: 'Asha', shareMinor: 1200000, paidMinor: 3000000, finalBalanceMinor: 1800000 },
  { personId: 'b', name: 'Bo', shareMinor: 1200000, paidMinor: 0, finalBalanceMinor: -1200000 },
  { personId: 'me', name: 'Me', shareMinor: 600000, paidMinor: 0, finalBalanceMinor: -600000 },
  { personId: 'c', name: 'Cy', shareMinor: 0, paidMinor: 0, finalBalanceMinor: 0 },
];

describe('spending by member', () => {
  it('orders by amount spent, ties by name, and marks you', () => {
    const rows = spendingRows(members, 'me');
    expect(rows.map((r) => r.name)).toEqual(['Asha', 'Bo', 'Me', 'Cy']);
    expect(rows.find((r) => r.isMe)?.personId).toBe('me');
  });

  it('builds a plain-text summary for sharing', () => {
    const text = spendingShareText('Hill Trek', spendingRows(members, 'me'), 3000000, 'INR');
    expect(text).toContain('Hill Trek: spending by member');
    expect(text).toContain('Total spent: ₹30,000.00');
    expect(text).toContain('• Asha: spent ₹12,000.00 · paid ₹30,000.00 · gets back ₹18,000.00');
    expect(text).toContain('• Bo: spent ₹12,000.00 · paid ₹0.00 · owes ₹12,000.00');
    expect(text).toContain('• Cy: spent ₹0.00 · paid ₹0.00 · settled');
  });
});
