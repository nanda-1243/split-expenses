/**
 * Which SMS count as bank/UPI transactions. Mirrors modules/sms-capture/.../SmsFilter.kt (keep
 * them in sync): the native side applies it before anything is stored, and JS re-checks every
 * item it is handed (drain and backfill), so personal messages can never reach the database.
 */

/** DLT sender header: "AX-HDFCBK", "VM-SBIUPI", "JD-ICICIT-S", or a bare "HDFCBK". Never a phone number. */
const HEADER = /^(?:[A-Z]{2}-)?[A-Z0-9]{5,9}(?:-[A-Z])?$/;
/** "Rs.250", "Rs:250" (Union Bank), or SBI's "debited by 150.0", which names no currency. */
const AMOUNT = /(?:rs\.?|inr|₹)\s?:?\s?[0-9]|\b(?:debited|credited) by [0-9]/i;
/** Bank of Baroda writes "Dr. from A/C" and "Cr. to A/C". */
const MONEY_WORD = /\b(?:debited|credited|spent|withdrawn|paid|received|sent|deducted|refund(?:ed)?|reversed|deposited|purchase|dr\.? from a\/?c|cr\.? to a\/?c)\b/i;
const OTP = /\botp\b|one[\s-]?time[\s-]?pass(?:word|code)|verification code/i;

export function isBankSender(address: string | null | undefined): boolean {
  const a = (address ?? '').trim().toUpperCase();
  return HEADER.test(a) && /[A-Z]/.test(a);
}

export function looksLikeTransaction(body: string | null | undefined): boolean {
  const b = body ?? '';
  return AMOUNT.test(b) && MONEY_WORD.test(b) && !OTP.test(b);
}

export function keepSms(sender: string | null | undefined, body: string | null | undefined): boolean {
  return isBankSender(sender) && looksLikeTransaction(body);
}
