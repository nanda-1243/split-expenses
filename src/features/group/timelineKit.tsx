/** What every form of the group's timeline needs: amounts, words for screen readers, and my part of a bill. */
import { format, parseISO } from 'date-fns';
import { formatMoney } from '../../domain/money';
import { T } from '../../ui/components';
import { font, useTheme, type Variant } from '../../ui/theme';
import type { Entry } from './entries';

export type TimelineEntry = Omit<Entry, 'kind' | 'createdAt' | 'value'> & { onPress: () => void };
export interface TimelineProps {
  entries: TimelineEntry[];
  /** The dates run in one direction. */
  byDate?: boolean;
}

export const money = (minor: number, currency: string) => formatMoney(minor, currency).replace(/\.00$/, '').replace(/^-/, '−');
/** Signed, without the currency sign when the column is narrow. */
const signed = (minor: number, currency: string) => `${minor < 0 ? '−' : '+'}${money(Math.abs(minor), currency)}`;
export const label = (e: TimelineEntry) =>
  [e.title, format(parseISO(e.date), 'd MMMM'), `${e.who} ${formatMoney(Math.abs(e.amountMinor), e.currency)}`, e.mineMinor ? `${e.mineWords} ${formatMoney(Math.abs(e.mineMinor), e.currency)}` : e.mineWords, e.note].filter(Boolean).join(', ');
/** A payment moves money without a part that's mine: its whole amount stands where an expense has mine. */
export const isPayment = (e: TimelineEntry) => e.mineMinor === null;

export function Mine({ e, variant = 'h3' }: { e: TimelineEntry; variant?: Variant }) {
  const t = useTheme();
  if (isPayment(e))
    return (
      <T variant={variant} fit style={{ textAlign: 'right', ...font.money }}>
        {money(e.amountMinor, e.currency)}
      </T>
    );
  if (!e.mineMinor)
    return (
      <T variant="small" muted style={{ textAlign: 'right' }}>
        {e.mineWords}
      </T>
    );
  return (
    <T variant={variant} fit color={e.mineMinor < 0 ? t.owe : t.owed} style={{ textAlign: 'right', ...font.money }}>
      {signed(e.mineMinor, e.currency)}
    </T>
  );
}
