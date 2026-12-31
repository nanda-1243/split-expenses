import { describe, expect, it } from 'vitest';
import { dayWiseTotals, isIsoDate, parseChecklist, tripDays, validateTripDates } from '../src/domain/trip';

describe('trip dates', () => {
  it('lists every day inclusive, across month and leap-year boundaries', () => {
    expect(tripDays('2028-02-27', '2028-03-01')).toEqual(['2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01']);
    expect(tripDays('2026-12-30', '2027-01-01')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
    expect(tripDays('2026-12-24', '2026-12-24')).toEqual(['2026-12-24']);
    expect(tripDays('2026-12-25', '2026-12-24')).toEqual([]);
    expect(tripDays('2026-02-30', '2026-03-02')).toEqual([]);
  });

  it('validates user-typed dates', () => {
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2026-1-5')).toBe(false);
    expect(validateTripDates('', '')).toBeNull();
    expect(validateTripDates('2026-12-20', null)).toBeNull();
    expect(validateTripDates(null, '2026-12-20')).toBe('END_WITHOUT_START');
    expect(validateTripDates('20-12-2026', null)).toBe('INVALID_START');
    expect(validateTripDates('2026-12-20', '2026-13-01')).toBe('INVALID_END');
    expect(validateTripDates('2026-12-20', '2026-12-19')).toBe('END_BEFORE_START');
    expect(validateTripDates('2026-01-01', '2026-12-31')).toBeNull();
    expect(validateTripDates('2026-01-01', '2027-01-01')).toBeNull(); // 366 days inclusive is the max
    expect(validateTripDates('2026-01-01', '2027-01-02')).toBe('TOO_LONG');
  });
});

describe('dayWiseTotals', () => {
  const rows = [
    { spentOn: '2026-12-21', amountMinor: 500 },
    { spentOn: '2026-12-21', amountMinor: 250 },
    { spentOn: '2026-12-23', amountMinor: 1000 },
    { spentOn: '2026-11-02', amountMinor: 99 },
  ];

  it('gap-fills trip/custom ranges and ignores rows outside them', () => {
    expect(dayWiseTotals(rows, { kind: 'trip', from: '2026-12-20', to: '2026-12-23' })).toEqual([
      { date: '2026-12-20', amountMinor: 0 },
      { date: '2026-12-21', amountMinor: 750 },
      { date: '2026-12-22', amountMinor: 0 },
      { date: '2026-12-23', amountMinor: 1000 },
    ]);
    expect(dayWiseTotals(rows, { kind: 'custom', from: '2026-12-23', to: '2026-12-23' })).toEqual([{ date: '2026-12-23', amountMinor: 1000 }]);
    expect(dayWiseTotals(rows, { kind: 'custom', from: '2026-12-23' })).toEqual([]);
  });

  it('is sparse and oldest-first for all time', () => {
    expect(dayWiseTotals(rows, { kind: 'all' })).toEqual([
      { date: '2026-11-02', amountMinor: 99 },
      { date: '2026-12-21', amountMinor: 750 },
      { date: '2026-12-23', amountMinor: 1000 },
    ]);
  });

  it('keeps a day whose bills and refunds come to zero', () => {
    expect(dayWiseTotals([...rows, { spentOn: '2026-12-22', amountMinor: 0 }], { kind: 'all' }).map((d) => d.date)).toEqual(['2026-11-02', '2026-12-21', '2026-12-22', '2026-12-23']);
  });
});

describe('checklist storage format', () => {
  it('parses stored JSON and tolerates corrupt values', () => {
    expect([...parseChecklist('["a","b",3]')]).toEqual(['a', 'b']);
    expect(parseChecklist('{oops').size).toBe(0);
    expect(parseChecklist('{"a":1}').size).toBe(0);
    expect(parseChecklist(undefined).size).toBe(0);
  });
});
