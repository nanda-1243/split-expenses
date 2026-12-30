/** The days a calendar page shows. Plain 'YYYY-MM-DD' strings in, plain strings out: no time zones. */
import { daysInMonth } from './recurring';

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const split = (ym: string): [number, number] => [Number(ym.slice(0, 4)), Number(ym.slice(5, 7))];

/** 'YYYY-MM', n months later (or earlier). */
export function shiftMonth(ym: string, n: number): string {
  const [y, m] = split(ym);
  const i = y * 12 + (m - 1) + n;
  return `${pad(Math.floor(i / 12), 4)}-${pad((i % 12) + 1)}`;
}

/** Weeks of a month, Monday first like the app's "this week". null = a day of the month before or after. */
export function monthWeeks(ym: string): (string | null)[][] {
  const [y, m] = split(ym);
  const blanks = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const days = Array.from({ length: daysInMonth(y, m) }, (_, i) => `${ym}-${pad(i + 1)}`);
  const cells = [...Array<null>(blanks).fill(null), ...days];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}
