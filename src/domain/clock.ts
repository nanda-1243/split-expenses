/**
 * The time of day on an expense: wall-clock 'HH:MM' (24 h), no time zone, like the date beside it.
 * "Dinner at 21:30" stays 21:30 on every phone. null = nobody gave a time.
 */
export type Clock = string;

const pad = (n: number) => String(n).padStart(2, '0');

export function isClock(s: unknown): s is Clock {
  return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}

export const makeClock = (hour: number, minute: number): Clock => `${pad(hour)}:${pad(minute)}`;

/** The phone's local time at an instant (default: now). */
export function clockAt(at: Date | number = new Date()): Clock {
  const d = new Date(at);
  return makeClock(d.getHours(), d.getMinutes());
}

/** "9:05 pm" */
export function formatClock(c: Clock): string {
  const [h, m] = c.split(':').map(Number);
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'am' : 'pm'}`;
}

/** A time as people and spreadsheets write it: 21:30, 21:30:15, 9:30 PM, 9.30pm. null when it isn't one. */
export function parseClock(text: string): Clock | null {
  const r = /^(\d{1,2})[:.](\d{2})(?:[:.]\d{2}(?:\.\d+)?)?\s*(?:([ap])\.?m\.?)?$/i.exec(text.trim());
  if (!r) return null;
  let h = Number(r[1]);
  if (r[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (r[3].toLowerCase() === 'p' ? 12 : 0);
  }
  const c = makeClock(h, Number(r[2]));
  return isClock(c) ? c : null;
}
