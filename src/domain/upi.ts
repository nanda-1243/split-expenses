/**
 * UPI deep links (NPCI "UPI Linking Specification").
 *   upi://pay?pa=<vpa>&pn=<payee name>&am=<amount>&cu=INR&tn=<note>&tr=<ref>
 * Opens any installed UPI app (GPay, PhonePe, Paytm, BHIM). No gateway, no fees.
 *
 * Note: UPI apps do not reliably report success back to a third-party app via
 * a plain deep link, so the app asks the user to confirm before recording
 * a settlement.
 */
import { minorToDecimalString } from './money';

const VPA_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;

export function isValidVpa(vpa: string): boolean {
  return VPA_RE.test(vpa.trim());
}

export interface UpiPayParams {
  vpa: string;
  payeeName: string;
  amountMinor: number; // INR paise
  note?: string;
  /** Our settlement id, so the user can match the bank statement later. */
  transactionRef?: string;
}

export function buildUpiPayUrl(p: UpiPayParams): string {
  const vpa = p.vpa.trim();
  if (!isValidVpa(vpa)) throw new Error('Invalid UPI ID');
  if (!Number.isSafeInteger(p.amountMinor) || p.amountMinor <= 0) throw new Error('Invalid amount');
  const params: [string, string][] = [
    ['pa', vpa],
    ['pn', p.payeeName.slice(0, 50)],
    ['am', minorToDecimalString(p.amountMinor, 'INR')],
    ['cu', 'INR'],
  ];
  if (p.note) params.push(['tn', p.note.slice(0, 80)]);
  if (p.transactionRef) params.push(['tr', p.transactionRef.replace(/[^a-zA-Z0-9]/g, '').slice(0, 35)]);
  return 'upi://pay?' + params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
}
