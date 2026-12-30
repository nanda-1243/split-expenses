import { format, getDay, parseISO } from 'date-fns';
import { expect, it } from 'vitest';
import { monthWeeks, shiftMonth } from '../src/domain/calendar';

it('every month from 1970 to 2100 has all its days, once, in order, under the right weekday', () => {
  for (let ym = '1970-01'; ym <= '2100-12'; ym = shiftMonth(ym, 1)) {
    const weeks = monthWeeks(ym);
    const days = weeks.flat().filter((d) => d !== null);
    expect(days[0]).toBe(`${ym}-01`);
    expect(days).toHaveLength(new Date(Number(ym.slice(0, 4)), Number(ym.slice(5)), 0).getDate());
    for (const week of weeks) {
      expect(week).toHaveLength(7);
      expect(week.some(Boolean)).toBe(true); // no empty line
      // Monday is column 0.
      week.forEach((d, i) => d && expect((getDay(parseISO(d)) + 6) % 7, d).toBe(i));
    }
    expect([...days].sort()).toEqual(days);
  }
}, 20_000);

it('moves by months and years across the turn of a year', () => {
  expect(['2026-12', '2026-01', '2026-06'].map((m) => [shiftMonth(m, 1), shiftMonth(m, -1), shiftMonth(m, 12), shiftMonth(m, -18)])).toEqual([
    ['2027-01', '2026-11', '2027-12', '2025-06'],
    ['2026-02', '2025-12', '2027-01', '2024-07'],
    ['2026-07', '2026-05', '2027-06', '2024-12'],
  ]);
  expect(format(parseISO(`${shiftMonth('2028-01', 1)}-29`), 'd MMM')).toBe('29 Feb');
});
