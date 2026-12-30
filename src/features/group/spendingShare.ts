/**
 * "Spending by member" for a group: the rows the Summary tab shows, and a plain-text version
 * to share (WhatsApp etc.) with members who don't use the app.
 *
 * Total cost = the member's share of the group's expenses (what the trip cost them), whoever paid.
 * Paid       = what they paid for the group's expenses.
 * Deposits   = money handed to another member: moves balances, but is nobody's cost.
 */
import { formatMoney } from '../../domain/money';

export interface MemberSpendingInput {
  personId: string;
  name: string;
  shareMinor: number;
  paidMinor: number;
  finalBalanceMinor: number;
  depositPaidMinor: number;
  depositReceivedMinor: number;
}

export interface MemberSpendingRow extends MemberSpendingInput {
  isMe: boolean;
}

/**
 * "received ₹5,000.00 in deposits · ₹4,080.00 from own pocket", or null when the member has no deposits.
 * Own pocket = bills they paid − deposits received + deposits given. Below zero, they haven't
 * spent all of the deposit money yet.
 */
export function depositNote(m: MemberSpendingInput, currency: string): string | null {
  const parts = [
    ...(m.depositPaidMinor > 0 ? [`gave ${formatMoney(m.depositPaidMinor, currency)} deposit`] : []),
    ...(m.depositReceivedMinor > 0 ? [`received ${formatMoney(m.depositReceivedMinor, currency)} in deposits`] : []),
  ];
  if (!parts.length) return null;
  // Paid no bills and only gave a deposit: the deposit is the whole story.
  if (m.paidMinor === 0 && m.depositReceivedMinor === 0) return parts.join(' · ');
  const pocket = m.paidMinor - m.depositReceivedMinor + m.depositPaidMinor;
  parts.push(pocket >= 0 ? `${formatMoney(pocket, currency)} from own pocket` : `${formatMoney(-pocket, currency)} of it not spent yet`);
  return parts.join(' · ');
}

/** Highest cost first; ties by name so every phone shows the same order. */
export function spendingRows(members: MemberSpendingInput[], me: string): MemberSpendingRow[] {
  return members
    .map((m) => ({ ...m, isMe: m.personId === me }))
    .sort((a, b) => b.shareMinor - a.shareMinor || a.name.localeCompare(b.name));
}

/** "gets back ₹500.00", "owes ₹500.00" or "settled". */
export function balanceNote(m: MemberSpendingInput, currency: string): string {
  if (m.finalBalanceMinor === 0) return 'settled';
  return `${m.finalBalanceMinor > 0 ? 'gets back' : 'owes'} ${formatMoney(Math.abs(m.finalBalanceMinor), currency)}`;
}

export function spendingShareText(groupName: string, rows: MemberSpendingRow[], totalMinor: number, currency: string): string {
  const fmt = (v: number) => formatMoney(v, currency);
  const lines = rows.map((r) => {
    const dep = depositNote(r, currency);
    return `• ${r.name}: total cost ${fmt(r.shareMinor)} · paid ${fmt(r.paidMinor)}${dep ? ` · ${dep}` : ''} · ${balanceNote(r, currency)}`;
  });
  return [
    `${groupName}: cost per member`,
    `Group total: ${fmt(totalMinor)}`,
    '',
    ...lines,
    '',
    'Total cost = their share of the expenses, whoever paid. Paid = what they paid for expenses.',
    'Shared from Hisaab',
  ].join('\n');
}
