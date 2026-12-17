/**
 * Settle-up reminder text. Friendly, never pushy: no guilt, no deadlines,
 * just the amount, the context and a one-tap way to pay.
 *
 * When the person being paid has a valid UPI ID and the amount is in INR,
 * a upi://pay link is appended so the reader can pay straight from WhatsApp/SMS.
 */
import { formatMoney, type CurrencyCode } from './money';
import { buildUpiPayUrl, isValidVpa } from './upi';

export type ReminderTone = 'friendly' | 'gentle' | 'short';

export interface ReminderInput {
  /** The person who owes (reader of the message). */
  fromName: string;
  /** The person who is owed. "You"/"me" when that's the sender. */
  toName: string;
  amountMinor: number;
  currency: CurrencyCode;
  groupName?: string | null;
  /** UPI ID of the person being paid (for the pay link). */
  upiVpa?: string | null;
  /** Payee name shown in the UPI app; defaults to toName. */
  payeeName?: string | null;
  tone?: ReminderTone;
  /** True when the sender is the person being paid ("pay me"), false when nudging on someone else's behalf. */
  senderIsPayee?: boolean;
}

/** UPI link for the reminder, or null when one can't be built (non-INR, no/invalid VPA, zero amount). */
export function reminderPayLink(input: ReminderInput): string | null {
  if (input.currency !== 'INR' || !input.upiVpa || !isValidVpa(input.upiVpa)) return null;
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) return null;
  return buildUpiPayUrl({
    vpa: input.upiVpa,
    payeeName: (input.payeeName ?? input.toName).trim() || 'Hisaab',
    amountMinor: input.amountMinor,
    note: input.groupName ? `Hisaab: ${input.groupName}` : 'Hisaab settle-up',
  });
}

const firstName = (n: string) => n.trim().split(/\s+/)[0] || n.trim();

export function buildReminderText(input: ReminderInput): string {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error('Reminder amount must be a positive integer');
  }
  const amount = formatMoney(input.amountMinor, input.currency);
  const hi = firstName(input.fromName);
  const ctx = input.groupName ? ` for ${input.groupName}` : '';
  const senderIsPayee = input.senderIsPayee ?? true;
  const payee = senderIsPayee ? 'me' : firstName(input.toName);
  const link = reminderPayLink(input);

  let body: string;
  switch (input.tone ?? 'friendly') {
    case 'short':
      body = `Hi ${hi}, ${amount} to ${payee}${ctx} whenever you can 🙏`;
      break;
    case 'gentle':
      body = `Hey ${hi}, no rush at all, just a small nudge: ${amount} to ${payee}${ctx} is still open on Hisaab. Settle whenever it suits you.`;
      break;
    default:
      body = `Hey ${hi}! Quick one: ${amount} to ${payee}${ctx} is pending on Hisaab. Settle up when you get a moment, thanks!`;
  }
  return link ? `${body}\n\nPay via UPI: ${link}` : body;
}
