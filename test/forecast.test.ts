import { describe, expect, it } from 'vitest';
import { forecastMonth, formatPct, pctChange } from '../src/domain/forecast';

describe('forecastMonth', () => {
  it('finished month returns the actual total', () => {
    const f = forecastMonth({ daysElapsed: 31, daysInMonth: 31, spentSoFarMinor: 12345, avg6MonthMinor: 99999 });
    expect(f).toMatchObject({ projectedMinor: 12345, low: 12345, high: 12345, method: 'actual' });
  });

  it('clamps daysElapsed past the end of the month', () => {
    expect(forecastMonth({ daysElapsed: 40, daysInMonth: 30, spentSoFarMinor: 500 }).method).toBe('actual');
  });

  it('pure run-rate without history', () => {
    const f = forecastMonth({ daysElapsed: 10, daysInMonth: 30, spentSoFarMinor: 10_000 });
    expect(f.method).toBe('run-rate');
    expect(f.projectedMinor).toBe(30_000);
    expect(f.low).toBeGreaterThanOrEqual(10_000);
    expect(f.high).toBeGreaterThan(f.projectedMinor);
  });

  it('day 1 with history is dominated by history, not run-rate ×30', () => {
    // Rent of 30,000 paid on the 1st; history says ~45,000/month.
    const f = forecastMonth({ daysElapsed: 1, daysInMonth: 30, spentSoFarMinor: 30_000, avg6MonthMinor: 45_000 });
    expect(f.method).toBe('blended');
    // pure run-rate would be 900,000
    expect(f.projectedMinor).toBeLessThan(120_000);
    expect(f.projectedMinor).toBeGreaterThan(30_000);
    expect(f.low).toBeGreaterThanOrEqual(30_000);
  });

  it('day 0 uses history only; no data at all projects what is spent', () => {
    expect(forecastMonth({ daysElapsed: 0, daysInMonth: 30, spentSoFarMinor: 0, avg6MonthMinor: 30_000 })).toMatchObject({ method: 'history', projectedMinor: 30_000 });
    expect(forecastMonth({ daysElapsed: 0, daysInMonth: 30, spentSoFarMinor: 0 })).toMatchObject({ method: 'none', projectedMinor: 0 });
  });

  it('when pace equals history the band is narrow and centred', () => {
    const f = forecastMonth({ daysElapsed: 15, daysInMonth: 30, spentSoFarMinor: 15_000, recentDailyAvgMinor: 1000, avg6MonthMinor: 30_000 });
    expect(f.projectedMinor).toBe(30_000);
    expect(f.high - f.projectedMinor).toBe(f.projectedMinor - f.low);
    expect(f.high - f.low).toBeLessThan(5_000);
  });

  it('run-rate weight grows over the month', () => {
    const early = forecastMonth({ daysElapsed: 5, daysInMonth: 30, spentSoFarMinor: 10_000, avg6MonthMinor: 30_000 });
    const late = forecastMonth({ daysElapsed: 25, daysInMonth: 30, spentSoFarMinor: 50_000, avg6MonthMinor: 30_000 });
    // early pace 2000/day vs history 1000/day -> blended ~1167/day
    expect(early.projectedMinor).toBeGreaterThan(30_000);
    expect(early.projectedMinor).toBeLessThan(60_000);
    // late pace 2000/day dominates -> close to 60,000
    expect(late.projectedMinor).toBeGreaterThan(58_000);
  });

  it('ignores invalid history values', () => {
    const f = forecastMonth({ daysElapsed: 10, daysInMonth: 30, spentSoFarMinor: 1000, avg6MonthMinor: Number.NaN, recentDailyAvgMinor: -5 });
    expect(f.method).toBe('run-rate');
  });

  it('projection and band are integers and ordered', () => {
    for (let d = 1; d <= 31; d++) {
      const f = forecastMonth({ daysElapsed: d, daysInMonth: 31, spentSoFarMinor: d * 777, recentDailyAvgMinor: 500, avg6MonthMinor: 20_001 });
      for (const v of [f.projectedMinor, f.low, f.high]) expect(Number.isInteger(v)).toBe(true);
      expect(f.low).toBeLessThanOrEqual(f.projectedMinor);
      expect(f.projectedMinor).toBeLessThanOrEqual(f.high);
      expect(f.low).toBeGreaterThanOrEqual(d * 777);
    }
  });
});

describe('pctChange / formatPct', () => {
  it('computes signed percentage', () => {
    expect(pctChange(120, 100)).toBe(20);
    expect(pctChange(50, 100)).toBe(-50);
    expect(pctChange(0, 100)).toBe(-100);
  });
  it('null without a baseline', () => {
    expect(pctChange(100, 0)).toBeNull();
    expect(pctChange(0, 0)).toBeNull();
  });
  it('formats', () => {
    expect(formatPct(12.4)).toBe('▲ 12%');
    expect(formatPct(-3.6)).toBe('▼ 4%');
    expect(formatPct(0.2)).toBe('same');
    expect(formatPct(null)).toBe('—');
  });
});
