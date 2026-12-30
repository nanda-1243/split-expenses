/** A group's expenses and payments as the lines its list shows (the Expenses tab and Fix timeline). */
import { formatClock } from '../../domain/clock';
import type { Sortable } from '../../domain/expenseOrder';
import type { ExpenseListItem } from '../../db/repo/expenses';
import type { Settlement } from '../../db/schema';

export interface Entry extends Sortable {
  kind: 'expense' | 'payment' | 'deposit';
  title: string;
  /** "Asha paid", "You got back", "UPI payment" */
  who: string;
  /** After who: the time ("9:30 pm"), and what a deposit was for. */
  note?: string;
  amountMinor: number;
  currency: string;
  /** What it means for me: + lent, - borrowed, 0 not involved. null for payments and deposits. */
  mineMinor: number | null;
  mineWords: string;
  emoji: string;
  /** Whose face goes with it. */
  person: { id: string; name: string } | null;
}

export function groupEntries(expenses: readonly ExpenseListItem[], settlements: readonly Settlement[], name: (personId: string) => string): Entry[] {
  return [
    ...expenses.map((e): Entry => {
      const off = e.amountMinor < 0;
      return {
        id: e.id,
        kind: 'expense',
        date: e.spentOn,
        time: e.spentTime,
        createdAt: e.createdAt,
        value: e.amountMinor * e.fxRateToBase,
        title: e.description,
        who: `${e.payerIds.length > 1 ? `${e.payerIds.length} people` : name(e.payerIds[0])} ${off ? 'got back' : 'paid'}`,
        note: e.spentTime ? formatClock(e.spentTime) : undefined,
        amountMinor: e.amountMinor,
        currency: e.currency,
        mineMinor: e.myNetMinor,
        mineWords: e.myNetMinor > 0 ? (off ? 'you get' : 'you lent') : e.myNetMinor < 0 ? (off ? 'you owe' : 'you borrowed') : 'not involved',
        emoji: off ? '🏷️' : e.categoryIcon,
        person: e.payerIds.length === 1 ? { id: e.payerIds[0], name: name(e.payerIds[0]) } : null,
      };
    }),
    ...settlements.map((s): Entry => {
      const deposit = s.kind === 'deposit';
      return {
        id: s.id,
        kind: deposit ? 'deposit' : 'payment',
        date: s.settledOn,
        time: s.settledTime || null,
        createdAt: s.createdAt,
        value: s.amountMinor * s.fxRateToBase,
        title: deposit ? `${name(s.fromPersonId)} gave ${name(s.toPersonId)} a deposit` : `${name(s.fromPersonId)} paid ${name(s.toPersonId)}`,
        who: deposit ? 'Deposit' : `${s.method === 'other' ? '' : `${s.method === 'upi' ? 'UPI' : s.method === 'cash' ? 'Cash' : 'Bank'} `}payment`.replace(/^p/, 'P'),
        note: [s.settledTime && formatClock(s.settledTime), deposit && s.note].filter(Boolean).join(' · ') || undefined,
        amountMinor: s.amountMinor,
        currency: s.currency,
        mineMinor: null,
        mineWords: '',
        emoji: deposit ? '🤝' : '💸',
        person: null,
      };
    }),
  ];
}
