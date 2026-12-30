/** How the Bills inbox reads: no React Native in here, so tests can check it. */
import { format, parseISO } from 'date-fns';
import type { HisaabEntry } from '../../db/repo/draftMatch';
import type { Draft } from '../../db/schema';
import { formatMoney } from '../../domain/money';

/** How an entry differs from what the bank says: "₹1.50 more, 1 day later". */
export function differenceWords(bank: Pick<Draft, 'amountMinor' | 'occurredOn'>, e: Pick<HisaabEntry, 'amountMinor' | 'on' | 'currency'>): string {
  const off = e.amountMinor - bank.amountMinor;
  const amount =
    e.currency !== 'INR' ? `About ${formatMoney(e.amountMinor, 'INR')}`
    : off === 0 ? 'Same amount'
    : `${formatMoney(Math.abs(off), 'INR')} ${off > 0 ? 'more' : 'less'}`;
  const days = Math.round((Date.parse(e.on) - Date.parse(bank.occurredOn)) / 86_400_000);
  return `${amount}, ${days === 0 ? 'same day' : `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} ${days > 0 ? 'later' : 'earlier'}`}`;
}

export interface InboxMonth<D> {
  ym: string;
  label: string;
  items: D[];
}

/** A long inbox in months, in the order the messages come in (newest first). */
export function byMonth<D extends { occurredOn: string }>(list: readonly D[], today: string): InboxMonth<D>[] {
  const out: InboxMonth<D>[] = [];
  for (const d of list) {
    const ym = d.occurredOn.slice(0, 7);
    let m = out.find((x) => x.ym === ym);
    if (!m) out.push((m = { ym, label: format(parseISO(`${ym}-01`), ym.slice(0, 4) === today.slice(0, 4) ? 'MMMM' : 'MMMM yyyy'), items: [] }));
    m.items.push(d);
  }
  return out;
}
