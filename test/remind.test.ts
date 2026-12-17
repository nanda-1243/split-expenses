import { describe, expect, it } from 'vitest';
import { buildReminderText, reminderPayLink } from '../src/domain/remind';

describe('buildReminderText', () => {
  const base = { fromName: 'Ravi Kumar', toName: 'Nanda', amountMinor: 200000, currency: 'INR', groupName: 'Goa Trip' };

  it('is friendly, names the amount and the group, and uses first names', () => {
    const text = buildReminderText(base);
    expect(text).toContain('Hey Ravi!');
    expect(text).toContain('₹2,000.00 to me for Goa Trip');
    expect(text).not.toMatch(/overdue|immediately|asap/i);
    expect(text).not.toContain('upi://');
  });

  it('appends a UPI pay link when the payee has a valid VPA (INR only)', () => {
    const text = buildReminderText({ ...base, upiVpa: 'nanda@okaxis', payeeName: 'Nanda' });
    expect(text).toContain('\n\nPay via UPI: upi://pay?pa=nanda%40okaxis&pn=Nanda&am=2000.00&cu=INR&tn=Hisaab%3A%20Goa%20Trip');
    expect(reminderPayLink({ ...base, currency: 'USD', upiVpa: 'nanda@okaxis' })).toBeNull();
    expect(reminderPayLink({ ...base, upiVpa: 'not a vpa' })).toBeNull();
  });

  it('supports tones and nudging on behalf of someone else', () => {
    expect(buildReminderText({ ...base, tone: 'short' })).toBe('Hi Ravi, ₹2,000.00 to me for Goa Trip whenever you can 🙏');
    const gentle = buildReminderText({ ...base, tone: 'gentle', senderIsPayee: false, toName: 'Asha Rao', groupName: null });
    expect(gentle).toContain('no rush');
    expect(gentle).toContain('₹2,000.00 to Asha is still open');
    expect(gentle).not.toContain(' for ');
  });

  it('rejects non-positive amounts', () => {
    expect(() => buildReminderText({ ...base, amountMinor: 0 })).toThrow();
    expect(() => buildReminderText({ ...base, amountMinor: -5 })).toThrow();
  });
});
