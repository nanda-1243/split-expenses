import { describe, expect, it, vi } from 'vitest';
import { cacheRates, getRate, lastKnownRate, resolveFxFactor } from '../src/db/repo/fx';
import { getExpense, saveExpense } from '../src/db/repo/expenses';
import { getIncome, saveIncome } from '../src/db/repo/incomes';
import { createGroup, listGroupMembers } from '../src/db/repo/groups';
import { listSettlements, recordSettlement } from '../src/db/repo/settlements';
import { setSetting } from '../src/db/repo/common';
import { CURRENCIES, hasCurrencyInfo, searchCurrencies } from '../src/domain/currencies';
import {
  convertMinor,
  crossRate,
  daysBetween,
  formatRate,
  fromMinorFactor,
  parseRate,
  rateOnOrBefore,
  roundHalfAwayFromZero,
  roundSig,
  toMinorFactor,
} from '../src/domain/fx';
import { SUPPORTED_CURRENCIES } from '../src/domain/money';
import { ensureRate, fetchRates, needsFetch } from '../src/lib/fx';
import { makeDb } from './helpers';

describe('domain/fx', () => {
  it('converts major rates to minor factors across exponents', () => {
    expect(toMinorFactor(83.21, 'USD', 'INR')).toBe(83.21); // 2 → 2
    expect(toMinorFactor(0.55, 'JPY', 'INR')).toBe(55); // 0 → 2: ¥1000 (1000 minor) = 55000 paise
    expect(toMinorFactor(271.5, 'BHD', 'INR')).toBe(27.15); // 3 → 2
    expect(toMinorFactor(0.012, 'INR', 'USD')).toBe(0.012);
    expect(fromMinorFactor(55, 'JPY', 'INR')).toBe(0.55);
    expect(fromMinorFactor(toMinorFactor(1 / 83.21, 'INR', 'JPY'), 'INR', 'JPY')).toBeCloseTo(1 / 83.21, 10);
    expect(convertMinor(1000, toMinorFactor(0.55, 'JPY', 'INR'))).toBe(55000);
    expect(convertMinor(1999, 83.21)).toBe(166337); // 166336.79
  });

  it('rounds like SQL ROUND (half away from zero) and to 10 significant digits', () => {
    expect(roundHalfAwayFromZero(2.5)).toBe(3);
    expect(roundHalfAwayFromZero(-2.5)).toBe(-3);
    expect(roundHalfAwayFromZero(-2.4)).toBe(-2);
    expect(convertMinor(-150, 0.5)).toBe(-75);
    expect(convertMinor(-1, 0.5)).toBe(-1);
    expect(roundSig(83.2100000000004)).toBe(83.21);
    expect(roundSig(1 / 3)).toBe(0.3333333333);
  });

  it('finds direct, inverse and EUR-cross rates', () => {
    const q = [
      { base: 'EUR', quote: 'INR', rate: 90 },
      { base: 'EUR', quote: 'USD', rate: 1.08 },
      { base: 'INR', quote: 'THB', rate: 0.4 },
    ];
    expect(crossRate(q, 'USD', 'USD')).toBe(1);
    expect(crossRate(q, 'EUR', 'INR')).toBe(90);
    expect(crossRate(q, 'INR', 'EUR')).toBeCloseTo(1 / 90, 10);
    expect(crossRate(q, 'USD', 'INR')).toBeCloseTo(90 / 1.08, 8); // via EUR
    expect(crossRate(q, 'THB', 'INR')).toBe(2.5); // inverse
    expect(crossRate(q, 'THB', 'EUR')).toBeCloseTo(2.5 / 90, 10); // via INR
    expect(crossRate(q, 'LKR', 'INR')).toBeNull();
  });

  it('uses the nearest earlier day within the window, never a later one, never mixing days', () => {
    const rows = [
      { base: 'USD', quote: 'INR', rate: 83, asOf: '2026-12-10' },
      { base: 'USD', quote: 'INR', rate: 84, asOf: '2026-12-12' },
      { base: 'USD', quote: 'INR', rate: 99, asOf: '2026-12-20' }, // after: ignored
      { base: 'EUR', quote: 'INR', rate: 90, asOf: '2026-12-13' }, // half a path only
    ];
    expect(rateOnOrBefore(rows, 'USD', 'INR', '2026-12-15')).toEqual({ rate: 84, asOf: '2026-12-12' });
    expect(rateOnOrBefore(rows, 'USD', 'INR', '2026-12-11')).toEqual({ rate: 83, asOf: '2026-12-10' });
    expect(rateOnOrBefore(rows, 'USD', 'INR', '2026-12-30')).toBeNull(); // 12-20 is 10 days back
    expect(rateOnOrBefore(rows, 'USD', 'INR', '2026-12-30', 14)).toEqual({ rate: 99, asOf: '2026-12-20' });
    expect(rateOnOrBefore(rows, 'USD', 'INR', '2026-12-09')).toBeNull();
    expect(daysBetween('2026-12-31', '2027-01-02')).toBe(2);
  });

  it('formats and parses rates', () => {
    expect(formatRate(83.21)).toBe('83.21');
    expect(formatRate(1234.5)).toBe('1,234.5');
    expect(formatRate(0.5512)).toBe('0.5512');
    expect(formatRate(0.012019)).toBe('0.012019');
    expect(parseRate('83.21')).toBe(83.21);
    expect(parseRate(' 1,083.5 ')).toBe(1083.5);
    expect(parseRate('.5')).toBe(0.5);
    expect(parseRate('0')).toBeNull();
    expect(parseRate('-1')).toBeNull();
    expect(parseRate('abc')).toBeNull();
  });

  it('has names and symbols for every supported currency; search puts base first', () => {
    for (const c of SUPPORTED_CURRENCIES) expect(hasCurrencyInfo(c), c).toBe(true);
    expect(CURRENCIES.length).toBe(SUPPORTED_CURRENCIES.length);
    expect(searchCurrencies('', 'USD')[0].code).toBe('USD');
    expect(searchCurrencies('yen').map((c) => c.code)).toEqual(['JPY']);
    expect(searchCurrencies('rupee').map((c) => c.code)).toEqual(['INR', 'LKR', 'NPR']);
  });
});

describe('db/repo/fx cache', () => {
  it('caches publications, looks up crosses and falls back to snapshots', () => {
    const { db } = makeDb();
    expect(getRate(db, 'USD', 'INR', '2026-12-15')).toEqual({ rate: null, source: 'none', asOf: null });
    expect(cacheRates(db, 'EUR', '2026-12-12', { INR: 90, USD: 1.08, EUR: 1, XXX: -1 })).toBe(2);
    cacheRates(db, 'EUR', '2026-12-12', { INR: 91 }); // upsert, not duplicate
    const r = getRate(db, 'USD', 'INR', '2026-12-15');
    expect(r.source).toBe('cached');
    expect(r.asOf).toBe('2026-12-12');
    expect(r.rate).toBeCloseTo(91 / 1.08, 8);
    expect(getRate(db, 'USD', 'INR', '2026-12-25').rate).toBeNull(); // 13 days: too old
    expect(lastKnownRate(db, 'USD', 'INR', '2026-12-25').rate).toBeCloseTo(91 / 1.08, 8);
    expect(lastKnownRate(db, 'USD', 'INR', '2026-11-01').asOf).toBe('2026-12-12'); // only a later one
    expect(resolveFxFactor(db, 'INR', '2026-12-15')).toBe(1);
    expect(resolveFxFactor(db, 'USD', '2026-12-25')).toBeCloseTo(91 / 1.08, 6);
    expect(resolveFxFactor(db, 'LKR', '2026-12-25')).toBeNull();
  });

  it('expenses, incomes and settlements snapshot the rate; edits keep it unless the currency changes', () => {
    const { db, me } = makeDb();
    const base = { groupId: null, description: 'Hotel', categoryId: 'cat_travel', amountMinor: 1000, spentOn: '2026-12-15', payers: [{ personId: me, amountMinor: 1000 }], splitType: 'equal' as const, splitInputs: [{ personId: me }] };
    // No rate anywhere: refused rather than silently converted at 1.
    const refused = saveExpense(db, { ...base, currency: 'JPY' });
    expect(refused.ok).toBe(false);
    expect(!refused.ok && refused.error.code).toBe('NO_FX_RATE');
    // Explicit snapshot (the editor's path).
    const ok = saveExpense(db, { ...base, currency: 'JPY', fxRateToBase: 55 });
    expect(ok.ok).toBe(true);
    const id = ok.ok ? ok.value.id : '';
    expect(getExpense(db, id)).toMatchObject({ fxRateToBase: 55, baseCurrency: 'INR' });
    // Edit without a rate keeps the snapshot even after the cache moves.
    cacheRates(db, 'JPY', '2026-12-15', { INR: 0.6 });
    saveExpense(db, { ...base, id, currency: 'JPY', amountMinor: 2000, payers: [{ personId: me, amountMinor: 2000 }] });
    expect(getExpense(db, id)!.fxRateToBase).toBe(55);
    // Changing the currency re-resolves from the cache.
    cacheRates(db, 'USD', '2026-12-15', { INR: 83.5 });
    saveExpense(db, { ...base, id, currency: 'USD' });
    expect(getExpense(db, id)!.fxRateToBase).toBe(83.5);
    // Base currency: factor 1.
    const inr = saveExpense(db, { ...base, currency: 'INR' });
    expect(getExpense(db, inr.ok ? inr.value.id : '')!.fxRateToBase).toBe(1);
    // A fresh JPY expense now resolves from the cache: 0.6 → factor 60.
    const jp2 = saveExpense(db, { ...base, currency: 'JPY' });
    expect(getExpense(db, jp2.ok ? jp2.value.id : '')!.fxRateToBase).toBe(60);

    const incId = saveIncome(db, { description: 'Refund', categoryId: 'inc_refund', amountMinor: 500, currency: 'USD', receivedOn: '2026-12-15' });
    expect(getIncome(db, incId)!.fxRateToBase).toBe(83.5);
    expect(() => saveIncome(db, { description: 'Gift', categoryId: 'inc_gift', amountMinor: 500, currency: 'LKR', receivedOn: '2026-12-15' })).toThrow(/exchange rate/);

    const gid = createGroup(db, { name: 'Bangkok', type: 'trip', newMembers: [{ displayName: 'Asha' }] });
    const asha = listGroupMembers(db, gid).find((m) => m.id !== me)!.id;
    recordSettlement(db, { groupId: gid, fromPersonId: asha, toPersonId: me, amountMinor: 100, currency: 'USD', method: 'cash', settledOn: '2026-12-15' });
    recordSettlement(db, { groupId: gid, fromPersonId: asha, toPersonId: me, amountMinor: 100, currency: 'USD', method: 'cash', settledOn: '2026-12-15', fxRateToBase: 84 });
    expect(listSettlements(db, gid).map((x) => x.fxRateToBase).sort()).toEqual([83.5, 84]);
    // Never blocks: an unknown currency still records (factor 1, documented).
    recordSettlement(db, { groupId: gid, fromPersonId: asha, toPersonId: me, amountMinor: 100, currency: 'LKR', method: 'cash' });
  });
});

describe('lib/fx network layer (mocked)', () => {
  const ok = (body: unknown) => vi.fn(async () => ({ ok: true, status: 200, json: async () => body }));

  it('fetches a publication, stores the response date, and reports source=fetched', async () => {
    const { db } = makeDb();
    const f = ok({ amount: 1, base: 'USD', date: '2026-12-11', rates: { INR: 83.4, EUR: 0.92 } });
    const r = await ensureRate(db, 'USD', 'INR', '2026-12-13', '2026-12-17', f);
    expect(f).toHaveBeenCalledWith('https://api.frankfurter.app/2026-12-13?from=USD', expect.anything());
    expect(r).toMatchObject({ rate: 83.4, source: 'fetched', asOf: '2026-12-11' });
    // Second call: fresh enough in cache, no network.
    const r2 = await ensureRate(db, 'USD', 'INR', '2026-12-13', '2026-12-17', f);
    expect(f).toHaveBeenCalledTimes(1);
    expect(r2.source).toBe('cached');
  });

  it('uses /latest for today and future dates', async () => {
    const { db } = makeDb();
    const f = ok({ base: 'EUR', date: '2026-12-17', rates: { INR: 90 } });
    await ensureRate(db, 'EUR', 'INR', '2026-12-20', '2026-12-17', f);
    expect(f).toHaveBeenCalledWith('https://api.frankfurter.app/latest?from=EUR', expect.anything());
  });

  it('offline: falls back to a stale cached rate, else none with the last known rate for prefill', async () => {
    const { db } = makeDb();
    const down = vi.fn(async () => {
      throw new Error('Network request failed');
    });
    const none = await ensureRate(db, 'USD', 'INR', '2026-12-17', '2026-12-17', down);
    expect(none).toMatchObject({ rate: null, source: 'none', lastKnown: { rate: null } });
    cacheRates(db, 'USD', '2026-12-12', { INR: 83 });
    const stale = await ensureRate(db, 'USD', 'INR', '2026-12-17', '2026-12-17', down);
    expect(stale).toMatchObject({ rate: 83, source: 'cached', asOf: '2026-12-12', error: 'Network request failed' });
    cacheRates(db, 'USD', '2026-11-01', { INR: 82 });
    const old = await ensureRate(db, 'USD', 'INR', '2026-11-20', '2026-12-17', down);
    expect(old.rate).toBeNull();
    expect(old.lastKnown).toMatchObject({ rate: 82, asOf: '2026-11-01' });
  });

  it('unsupported currency (HTTP 404) → none; garbage body → error', async () => {
    const { db } = makeDb();
    const notFound = vi.fn(async () => ({ ok: false, status: 404, json: async () => ({ message: 'not found' }) }));
    expect((await ensureRate(db, 'LKR', 'INR', '2026-12-17', '2026-12-17', notFound)).source).toBe('none');
    await expect(fetchRates(db, 'USD', undefined, ok({ nope: true }))).rejects.toThrow(/Unexpected/);
    expect(needsFetch({ rate: 1, source: 'cached', asOf: '2026-12-10' }, '2026-12-17')).toBe(true);
    expect(needsFetch({ rate: 1, source: 'cached', asOf: '2026-12-15' }, '2026-12-17')).toBe(false);
  });

  it('a different base currency setting is honoured', () => {
    const { db } = makeDb();
    setSetting(db, 'base_currency', 'USD');
    expect(resolveFxFactor(db, 'USD', '2026-12-15')).toBe(1);
  });
});
