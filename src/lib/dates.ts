import { endOfMonth, format, isToday, isYesterday, parseISO, startOfMonth, subDays, subMonths } from 'date-fns';

/** Expense dates are calendar dates (no timezone), stored as 'YYYY-MM-DD'. */
export type IsoDate = string;

export const todayIso = (): IsoDate => format(new Date(), 'yyyy-MM-dd');
export const nowIso = (): string => new Date().toISOString();

export function prettyDate(d: IsoDate): string {
  const date = parseISO(d);
  if (isToday(date)) return 'Today';
  if (isYesterday(date)) return 'Yesterday';
  return format(date, date.getFullYear() === new Date().getFullYear() ? 'd MMM' : 'd MMM yyyy');
}

export function monthRange(offset = 0): { from: IsoDate; to: IsoDate; label: string } {
  const base = subMonths(new Date(), offset);
  return {
    from: format(startOfMonth(base), 'yyyy-MM-dd'),
    to: format(endOfMonth(base), 'yyyy-MM-dd'),
    label: format(base, 'MMMM yyyy'),
  };
}

export const monthLabel = (ym: string): string => format(parseISO(`${ym}-01`), 'MMM');

export const yesterdayIso = (): IsoDate => format(subDays(new Date(), 1), 'yyyy-MM-dd');
