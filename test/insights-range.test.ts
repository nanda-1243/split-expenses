import { describe, expect, it } from 'vitest';
import {
  bucketSeries,
  comparisonLabel,
  daysInRange,
  elapsedDays,
  granularityFor,
  isValidIsoDate,
  monthLong,
  presetRange,
  previousPeriod,
  rangeLabel,
  selectionLabel,
  validateRange,
} from '../src/features/reports/range';
import { stackCategoryMonths, OTHER_KEY, type CategoryMonthRow } from '../src/features/reports/stacked';

const TODAY = '2026-12-17';

describe('date ranges', () => {
  it('validates real dates', () => {
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2026-02-29')).toBe(false);
    expect(isValidIsoDate('2026-13-01')).toBe(false);
    expect(isValidIsoDate('2026-1-01')).toBe(false);
    expect(isValidIsoDate('')).toBe(false);
  });

  it('counts inclusive days across month and leap boundaries', () => {
    expect(daysInRange({ from: '2026-12-17', to: '2026-12-17' })).toBe(1);
    expect(daysInRange({ from: '2024-02-01', to: '2024-03-01' })).toBe(30);
    expect(daysInRange({ from: '2025-01-01', to: '2025-12-31' })).toBe(365);
  });

  it('previous period: calendar month for months, equal length for custom ranges', () => {
    expect(previousPeriod({ kind: 'month', ym: '2026-03' })).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(previousPeriod({ kind: 'month', ym: '2026-01' })).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(previousPeriod({ kind: 'range', from: '2026-12-11', to: '2026-12-17' })).toEqual({ from: '2026-12-04', to: '2026-12-10' });
    // 1 Mar – 31 Mar 2024 (31 days) → the 31 days ending 29 Feb.
    expect(previousPeriod({ kind: 'range', from: '2024-03-01', to: '2024-03-31' })).toEqual({ from: '2024-01-30', to: '2024-02-29' });
    const p = previousPeriod({ kind: 'range', from: '2026-01-15', to: '2026-04-02' });
    expect(daysInRange(p)).toBe(daysInRange({ from: '2026-01-15', to: '2026-04-02' }));
    expect(p.to).toBe('2026-01-14');
  });

  it('presets', () => {
    expect(presetRange('last7', TODAY)).toEqual({ from: '2026-12-11', to: TODAY });
    expect(presetRange('last30', TODAY)).toEqual({ from: '2026-11-18', to: TODAY });
    expect(presetRange('thisQuarter', TODAY)).toEqual({ from: '2026-10-01', to: TODAY });
    expect(presetRange('thisQuarter', '2026-02-10')).toEqual({ from: '2026-01-01', to: '2026-02-10' });
    expect(presetRange('thisYear', TODAY)).toEqual({ from: '2026-01-01', to: TODAY });
    expect(presetRange('lastYear', TODAY)).toEqual({ from: '2025-01-01', to: '2025-12-31' });
  });

  it('validation messages', () => {
    expect(validateRange('2026-12-01', '2026-12-17', TODAY)).toBeNull();
    expect(validateRange('2026-12-1', '2026-12-17', TODAY)).toMatch(/Start date/);
    expect(validateRange('2026-12-01', '2026-02-30', TODAY)).toMatch(/End date/);
    expect(validateRange('2026-12-10', '2026-12-01', TODAY)).toMatch(/after the end/);
    expect(validateRange('2026-12-01', '2026-12-18', TODAY)).toMatch(/future/);
    expect(validateRange('2020-01-01', '2026-12-17', TODAY)).toMatch(/5 years/);
  });

  it('labels', () => {
    expect(monthLong('2026-12')).toBe('December 2026');
    expect(selectionLabel({ kind: 'month', ym: '2026-12' })).toBe('December 2026');
    expect(rangeLabel({ from: '2026-12-17', to: '2026-12-17' })).toBe('17 Dec 2026');
    expect(rangeLabel({ from: '2026-12-01', to: '2026-12-15' })).toBe('1–15 Dec 2026');
    expect(rangeLabel({ from: '2026-11-28', to: '2026-12-04' })).toBe('28 Nov – 4 Dec 2026');
    expect(rangeLabel({ from: '2025-01-01', to: '2026-12-17' })).toBe('1 Jan 2025 – 17 Dec 2026');
    expect(comparisonLabel({ kind: 'month', ym: '2026-12' })).toBe('vs last month');
    expect(comparisonLabel({ kind: 'range', from: '2026-12-11', to: '2026-12-17' })).toBe('vs previous 7 days');
  });

  it('elapsed days stop at today', () => {
    expect(elapsedDays({ from: '2026-12-01', to: '2026-12-31' }, TODAY)).toBe(17);
    expect(elapsedDays({ from: '2026-11-01', to: '2026-11-30' }, TODAY)).toBe(30);
    expect(elapsedDays({ from: '2027-01-01', to: '2027-01-31' }, TODAY)).toBe(0);
  });
});

describe('bucketSeries', () => {
  it('picks day / week / month granularity by span', () => {
    expect(granularityFor({ from: '2026-11-01', to: '2026-12-31' })).toBe('day'); // 61 days
    expect(granularityFor({ from: '2026-10-01', to: '2026-12-17' })).toBe('week');
    expect(granularityFor({ from: '2026-01-01', to: '2026-12-17' })).toBe('month');
  });

  it('zero-fills days and sums into buckets without losing a paisa', () => {
    const daily = [
      { day: '2026-12-01', total: 100 },
      { day: '2026-12-03', total: 250 },
      { day: '2026-12-07', total: 50 },
      { day: '2026-12-08', total: 5 },
      { day: '2026-11-30', total: 9999 }, // outside the range
    ];
    const r = { from: '2026-12-01', to: '2026-12-10' };
    const days = bucketSeries(daily, r, 'day');
    expect(days).toHaveLength(10);
    expect(days.map((b) => b.value)).toEqual([100, 0, 250, 0, 0, 0, 50, 5, 0, 0]);
    expect(days[0]).toMatchObject({ label: '1', longLabel: '1 Dec' });

    const weeks = bucketSeries(daily, r, 'week');
    expect(weeks.map((b) => [b.from, b.to, b.value])).toEqual([
      ['2026-12-01', '2026-12-07', 400],
      ['2026-12-08', '2026-12-10', 5],
    ]);

    const months = bucketSeries(
      [
        { day: '2026-10-15', total: 7 },
        { day: '2026-11-02', total: 3 },
        { day: '2026-12-17', total: 1 },
      ],
      { from: '2026-10-10', to: '2026-12-17' },
      'month',
    );
    expect(months.map((b) => [b.from, b.to, b.label, b.value])).toEqual([
      ['2026-10-10', '2026-10-31', 'Oct', 7],
      ['2026-11-01', '2026-11-30', 'Nov', 3],
      ['2026-12-01', '2026-12-17', 'Dec', 1],
    ]);
  });

  it('daily long labels carry the year when the range spans years', () => {
    const b = bucketSeries([], { from: '2025-12-30', to: '2026-01-02' }, 'day');
    expect(b.map((x) => x.longLabel)).toEqual(['30 Dec 2025', '31 Dec 2025', '1 Jan 2026', '2 Jan 2026']);
  });
});

describe('stackCategoryMonths', () => {
  const months = ['2026-10', '2026-11', '2026-12'];
  const row = (ym: string, id: string, total: number): CategoryMonthRow => ({ ym, category_id: id, name: id, icon: '•', color: `#${id.length}00`, total });

  it('keeps the top N categories across the window, folds the rest, and conserves totals', () => {
    const rows = [
      row('2026-10', 'a', 500),
      row('2026-10', 'b', 100),
      row('2026-11', 'c', 300),
      row('2026-11', 'd', 50),
      row('2026-12', 'e', 20),
      row('2026-12', 'a', 100),
      row('2026-09', 'z', 9999), // outside the window: ignored
    ];
    const s = stackCategoryMonths(rows, months, 2);
    expect(s.series.map((x) => x.key)).toEqual(['a', 'c', OTHER_KEY]);
    expect(s.series[2]).toMatchObject({ label: 'Other (3)', name: 'Other', total: 170 });
    expect(s.columns.map((c) => c.values)).toEqual([
      [500, 0, 100],
      [0, 300, 50],
      [100, 0, 20],
    ]);
    expect(s.columns.map((c) => c.total)).toEqual([600, 350, 120]);
    expect(s.max).toBe(600);
    const inWindow = rows.filter((r) => months.includes(r.ym)).reduce((a, r) => a + r.total, 0);
    expect(s.columns.reduce((a, c) => a + c.total, 0)).toBe(inWindow);
  });

  it('does not fold a single leftover category into "Other"', () => {
    const s = stackCategoryMonths([row('2026-12', 'a', 3), row('2026-12', 'b', 2), row('2026-12', 'c', 1)], months, 2);
    expect(s.series.map((x) => x.key)).toEqual(['a', 'b', 'c']);
  });

  it('empty months are zero columns', () => {
    const s = stackCategoryMonths([], months);
    expect(s.series).toEqual([]);
    expect(s.columns.map((c) => c.total)).toEqual([0, 0, 0]);
    expect(s.max).toBe(0);
  });
});
