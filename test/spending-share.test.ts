import { describe, expect, it } from 'vitest';
import { depositNote, spendingRows, spendingShareText } from '../src/features/group/spendingShare';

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
    expect(text).toContain('• Cy: total cost ₹0.00 · paid ₹0.00 · received ₹500.00 in deposits · ₹500.00 of it not spent yet · settled');
  });

  it('says how much of what they paid was their own money', () => {
    const note = (paidMinor: number, depositReceivedMinor: number, depositPaidMinor: number) =>
      depositNote({ ...members[0], paidMinor, depositReceivedMinor, depositPaidMinor }, 'INR');
    expect(note(908000, 500000, 0)).toBe('received ₹5,000.00 in deposits · ₹4,080.00 from own pocket');
    expect(note(40000, 0, 500000)).toBe('gave ₹5,000.00 deposit · ₹5,400.00 from own pocket');
    expect(note(500000, 500000, 0)).toBe('received ₹5,000.00 in deposits · ₹0.00 from own pocket');
    expect(note(0, 0, 500000)).toBe('gave ₹5,000.00 deposit');
    expect(note(908000, 0, 0)).toBeNull();
  });
});
