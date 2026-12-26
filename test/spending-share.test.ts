import { describe, expect, it } from 'vitest';
import { spendingRows, spendingShareText } from '../src/features/group/spendingShare';

const none = { depositPaidMinor: 0, depositReceivedMinor: 0 };
const members = [
  { personId: 'a', name: 'Asha', shareMinor: 1200000, paidMinor: 3000000, finalBalanceMinor: 1800000, ...none },
  { personId: 'b', name: 'Bo', shareMinor: 1200000, paidMinor: 0, finalBalanceMinor: -1200000, ...none, depositPaidMinor: 50000 },
  { personId: 'me', name: 'Me', shareMinor: 600000, paidMinor: 0, finalBalanceMinor: -600000, ...none },
  { personId: 'c', name: 'Cy', shareMinor: 0, paidMinor: 0, finalBalanceMinor: 0, ...none, depositReceivedMinor: 50000 },
];

describe('cost per member', () => {
  it('orders by total cost, ties by name, and marks you', () => {
    const rows = spendingRows(members, 'me');
    expect(rows.map((r) => r.name)).toEqual(['Asha', 'Bo', 'Me', 'Cy']);
    expect(rows.find((r) => r.isMe)?.personId).toBe('me');
  });

  it('builds a plain-text summary for sharing', () => {
    const text = spendingShareText('Hill Trek', spendingRows(members, 'me'), 3000000, 'INR');
    expect(text).toContain('Hill Trek: cost per member');
    expect(text).toContain('Group total: ₹30,000.00');
    expect(text).toContain('• Asha: total cost ₹12,000.00 · paid ₹30,000.00 · gets back ₹18,000.00');
    expect(text).toContain('• Bo: total cost ₹12,000.00 · paid ₹0.00 · gave ₹500.00 deposit · owes ₹12,000.00');
    expect(text).toContain('• Cy: total cost ₹0.00 · paid ₹0.00 · received ₹500.00 in deposits · settled');
  });
});
