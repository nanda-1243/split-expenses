import { describe, expect, it } from 'vitest';
import { addMonthsClamped, describeRecurrence, isIsoDate, nextOccurrence, occurrenceAt, occurrencesBetween, type RecurrenceSpec } from '../src/domain/recurring';

describe('recurrence math', () => {
  it('monthly anchors on the start day (31st → Feb 29 → Mar 31)', () => {
    const spec: RecurrenceSpec = { startsOn: '2024-01-31', freq: 'monthly' };
    expect([0, 1, 2, 3, 4].map((k) => occurrenceAt(spec, k))).toEqual(['2024-01-31', '2024-02-29', '2024-03-31', '2024-04-30', '2024-05-31']);
    expect(occurrenceAt({ startsOn: '2023-01-31', freq: 'monthly' }, 1)).toBe('2023-02-28');
  });
  it('yearly Feb 29 clamps to Feb 28 and returns on leap years', () => {
    const spec: RecurrenceSpec = { startsOn: '2024-02-29', freq: 'yearly' };
    expect(occurrencesBetween(spec, '2024-01-01', '2028-12-31')).toEqual(['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29']);
  });
  it('weekly / daily / interval', () => {
    expect(occurrencesBetween({ startsOn: '2024-12-30', freq: 'weekly' }, '2024-12-31', '2025-01-20')).toEqual(['2025-01-06', '2025-01-13', '2025-01-20']);
    expect(occurrencesBetween({ startsOn: '2024-02-27', freq: 'daily', interval: 2 }, '2024-02-27', '2024-03-04')).toEqual(['2024-02-27', '2024-02-29', '2024-03-02', '2024-03-04']);
    expect(occurrencesBetween({ startsOn: '2024-01-15', freq: 'monthly', interval: 3 }, '2024-01-01', '2024-12-31')).toEqual(['2024-01-15', '2024-04-15', '2024-07-15', '2024-10-15']);
  });
  it('nextOccurrence is strictly after; null past endsOn', () => {
    const spec: RecurrenceSpec = { startsOn: '2024-01-31', freq: 'monthly', endsOn: '2024-04-30' };
    expect(nextOccurrence(spec, '2024-01-31')).toBe('2024-02-29');
    expect(nextOccurrence(spec, '2024-02-29')).toBe('2024-03-31');
    expect(nextOccurrence(spec, '2023-06-01')).toBe('2024-01-31');
    expect(nextOccurrence(spec, '2024-04-30')).toBeNull();
  });
  it('byMonthDay overrides the anchor', () => {
    expect(occurrenceAt({ startsOn: '2024-02-28', freq: 'monthly', byMonthDay: 31 }, 1)).toBe('2024-03-31');
  });
  it('catch-up is capped', () => {
    expect(occurrencesBetween({ startsOn: '2000-01-01', freq: 'daily' }, '2000-01-01', '2024-01-01')).toHaveLength(60);
    expect(occurrencesBetween({ startsOn: '2000-01-01', freq: 'daily' }, '2000-01-01', '2024-01-01', 5)).toHaveLength(5);
  });
  it('agrees with brute-force iteration across years (property)', () => {
    for (const startsOn of ['2023-01-29', '2023-01-30', '2023-01-31', '2024-02-29', '2023-12-31', '2024-06-15']) {
      for (const freq of ['daily', 'weekly', 'monthly', 'yearly'] as const) {
        for (const interval of [1, 2, 3]) {
          const spec = { startsOn, freq, interval };
          const all = Array.from({ length: 40 }, (_, k) => occurrenceAt(spec, k));
          for (let i = 1; i < all.length; i++) expect(all[i] > all[i - 1]).toBe(true);
          for (const after of ['2023-01-01', all[3], all[7], '2025-03-01'].filter((a) => a < all[all.length - 1])) {
            expect(nextOccurrence(spec, after)).toBe(all.find((d) => d > after));
          }
        }
      }
    }
  });
  it('helpers', () => {
    expect(addMonthsClamped('2024-11-30', 3)).toBe('2025-02-28');
    expect(addMonthsClamped('2024-03-31', -1)).toBe('2024-02-29');
    expect(isIsoDate('2024-02-30')).toBe(false);
    expect(isIsoDate('2024-02-29')).toBe(true);
    expect(describeRecurrence({ freq: 'monthly' })).toBe('Monthly');
    expect(describeRecurrence({ freq: 'weekly', interval: 2 })).toBe('Every 2 weeks');
  });
});
