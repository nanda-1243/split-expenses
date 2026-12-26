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

/** "gave ₹5,000.00 deposit", or null when the member has none. */
export function depositNote(m: MemberSpendingInput, currency: string): string | null {
  const parts = [
    ...(m.depositPaidMinor > 0 ? [`gave ${formatMoney(m.depositPaidMinor, currency)} deposit`] : []),
    ...(m.depositReceivedMinor > 0 ? [`received ${formatMoney(m.depositReceivedMinor, currency)} in deposits`] : []),
  ];
  return parts.length ? parts.join(' · ') : null;
}

/** Highest cost first; ties by name so every phone shows the same order. */
export function spendingRows(members: MemberSpendingInput[], me: string): MemberSpendingRow[] {
  return members
    .map((m) => ({ ...m, isMe: m.personId === me }))
    .sort((a, b) => b.shareMinor - a.shareMinor || a.name.localeCompare(b.name));
}

export function spendingShareText(groupName: string, rows: MemberSpendingRow[], totalMinor: number, currency: string): string {
  const fmt = (v: number) => formatMoney(v, currency);
  const lines = rows.map((r) => {
    const bal =
      r.finalBalanceMinor > 0 ? `gets back ${fmt(r.finalBalanceMinor)}` : r.finalBalanceMinor < 0 ? `owes ${fmt(-r.finalBalanceMinor)}` : 'settled';
    const dep = depositNote(r, currency);
    return `• ${r.name}: total cost ${fmt(r.shareMinor)} · paid ${fmt(r.paidMinor)}${dep ? ` · ${dep}` : ''} · ${bal}`;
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
