/** How the Bills inbox reads: no React Native in here, so tests can check it. */
import { format, parseISO } from 'date-fns';
import type { BillPayments, HisaabEntry } from '../../db/repo/draftMatch';
import { draftNotes, draftTime } from '../../db/repo/drafts';
import type { Draft } from '../../db/schema';
import { formatClock } from '../../domain/clock';
import { formatMoney, minorToDecimalString } from '../../domain/money';
import { prettyDate } from '../../lib/dates';

export const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The messages a page is opened for: one, or several that are one payment, as `?draftId=a,b`. */
export function draftIds(param: string | string[] | undefined): string[] {
  const s = Array.isArray(param) ? param[0] : param;
  return s ? s.split(',').filter(Boolean) : [];
}

/** Who was paid, or that is all there is to say. */
export const payeeWords = (d: Pick<Draft, 'merchant' | 'direction'>): string => d.merchant ?? (d.direction === 'credit' ? 'Money received' : 'Payment');

/** What the expense editor starts with: one message, or several as one amount. Only what is known. */
export function newExpense(items: readonly Draft[]): Record<string, string> {
  const [first] = items;
  const of = (k: 'merchant' | 'suggestedCategoryId' | 'suggestedGroupId') => items.find((d) => d[k])?.[k];
  return compact({
    amount: minorToDecimalString(items.reduce((a, d) => a + d.amountMinor, 0), first.currency),
    description: of('merchant'),
    spentOn: first.occurredOn,
    categoryId: of('suggestedCategoryId'),
    groupId: of('suggestedGroupId'),
    draftId: items.map((d) => d.id).join(),
  });
}

/** Without null, undefined and empty values, so that the editors get only real params. */
export const compact = (o: Record<string, string | null | undefined>): Record<string, string> => Object.fromEntries(Object.entries(o).filter((e): e is [string, string] => !!e[1]));

/** One card of the inbox: a message, or several that were (or could be) one bill, in the order they were paid. */
export interface Unit<D, M> {
  items: D[];
  match?: M;
  total: number;
  occurredOn: string;
}

/** The inbox as cards, in the order the messages come in. `together`: payments that could be one new bill. */
export function inUnits<D extends { id: string; occurredOn: string; amountMinor: number }, M extends { payments: readonly string[] }>(
  list: readonly D[],
  matches: ReadonlyMap<string, M>,
  together: readonly (readonly string[])[],
): Unit<D, M>[] {
  const byId = new Map(list.map((d) => [d.id, d]));
  const setOf = new Map(together.flatMap((ids) => ids.map((id) => [id, ids] as const)));
  const done = new Set<string>();
  const out: Unit<D, M>[] = [];
  for (const d of list) {
    if (done.has(d.id)) continue;
    const match = matches.get(d.id);
    const items = (match?.payments ?? setOf.get(d.id) ?? [d.id]).flatMap((id) => byId.get(id) ?? []);
    for (const x of items) done.add(x.id);
    out.push({ items, match, total: items.reduce((a, x) => a + x.amountMinor, 0), occurredOn: d.occurredOn });
  }
  return out;
}

/** How much of a bill its bank messages cover. */
export function coveredWords(b: Pick<BillPayments, 'openMinor'> & { payments: readonly unknown[]; entry: Pick<HisaabEntry, 'linkedMinor'> }): string {
  const linked = formatMoney(b.entry.linkedMinor ?? 0, 'INR');
  return b.openMinor ? `${linked} is linked, ${formatMoney(b.openMinor, 'INR')} is still open` : `${plural(b.payments.length, 'payment')}, ${linked}`;
}

/** "30 Dec, 1:10 pm", or only the day when the phone doesn't know the time. */
export function whenWords(d: Pick<Draft, 'occurredOn' | 'payloadJson'>): string {
  const time = draftTime(d);
  return time ? `${prettyDate(d.occurredOn)}, ${formatClock(time)}` : prettyDate(d.occurredOn);
}

/** Where a draft came from, for its card: recurring rule, share, payment-app notification or SMS. */
export function sourceWords(d: Pick<Draft, 'source' | 'payloadJson'>): string {
  if (d.source === 'recurring') return '🔁 Recurring';
  if (d.source === 'share') return '📤 Shared';
  const p = draftNotes(d);
  if (p.via === 'notification') return `🔔 ${p.app ?? 'Notification'}`;
  if (p.via === 'sms') return `📩 Bank SMS${p.sender ? ` (${p.sender})` : ''}`;
  return '✉️ SMS';
}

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
