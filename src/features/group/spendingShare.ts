/**
 * "Spending by member" for a group: the rows the Summary tab shows, and a plain-text version
 * to share (WhatsApp etc.) with members who don't use the app.
 *
 * Spent = the member's share of the group's expenses (what they actually consumed).
 * Paid  = what they paid out of pocket for the group.
 */
import { formatMoney } from '../../domain/money';

export interface MemberSpendingInput {
  personId: string;
  name: string;
  shareMinor: number;
  paidMinor: number;
  finalBalanceMinor: number;
}

export interface MemberSpendingRow extends MemberSpendingInput {
  isMe: boolean;
}

/** Biggest spender first; ties by name so every phone shows the same order. */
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
    return `• ${r.name}: spent ${fmt(r.shareMinor)} · paid ${fmt(r.paidMinor)} · ${bal}`;
  });
  return [
    `${groupName}: spending by member`,
    `Total spent: ${fmt(totalMinor)}`,
    '',
    ...lines,
    '',
    'Spent = their share of the expenses. Paid = what they paid out of pocket.',
    'Shared from Hisaab',
  ].join('\n');
}
