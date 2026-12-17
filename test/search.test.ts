import { describe, expect, it } from 'vitest';
import { isEmptySearch, parseSearchQuery, type SearchContext } from '../src/domain/search';
import { DEFAULT_CATEGORIES } from '../src/db/seed';

const ctx: SearchContext = {
  today: '2026-12-17', // Thursday
  selfId: 'me',
  people: [
    { id: 'me', name: 'Nanda' },
    { id: 'p_asha', name: 'Asha Rao' },
    { id: 'p_ravi', name: 'Ravi' },
    { id: 'p_harsha', name: 'Harsha Vardhan' },
  ],
  categories: DEFAULT_CATEGORIES.map((c) => ({ id: c.id, name: c.name })),
};
const p = (q: string) => parseSearchQuery(q, ctx);

describe('parseSearchQuery', () => {
  it('empty query', () => {
    const r = p('   ');
    expect(isEmptySearch(r)).toBe(true);
    expect(r.chips).toEqual([]);
  });

  it('paid by name prefix + this month', () => {
    const r = p('paid by Harsha this month');
    expect(r.payerIds).toEqual(['p_harsha']);
    expect(r.from).toBe('2026-12-01');
    expect(r.to).toBe('2026-12-17');
    expect(r.text).toBe('');
    expect(r.chips).toEqual(['Paid by Harsha Vardhan', 'This month']);
  });

  it('paid by me / I / you -> self', () => {
    for (const w of ['me', 'I', 'you']) expect(p(`paid by ${w}`).payerIds).toEqual(['me']);
    expect(p('paid by me').chips).toEqual(['Paid by me']);
  });

  it('paid by matches surname and multi-word names', () => {
    expect(p('paid by rao').payerIds).toEqual(['p_asha']);
    expect(p('paid by harsha vardhan').payerIds).toEqual(['p_harsha']);
    expect(p('paid by ha').payerIds).toEqual(['p_harsha']);
  });

  it('unknown payer falls back to free text', () => {
    const r = p('paid by zed');
    expect(r.payerIds).toEqual([]);
    expect(r.text).toBe('zed');
  });

  it('last month, today, yesterday, this/last week, this/last year', () => {
    expect([p('last month').from, p('last month').to]).toEqual(['2026-11-01', '2026-11-30']);
    expect([p('today').from, p('today').to]).toEqual(['2026-12-17', '2026-12-17']);
    expect([p('yesterday').from, p('yesterday').to]).toEqual(['2026-12-16', '2026-12-16']);
    expect([p('this week').from, p('this week').to]).toEqual(['2026-12-14', '2026-12-17']);
    expect([p('last week').from, p('last week').to]).toEqual(['2026-12-07', '2026-12-13']);
    expect([p('this year').from, p('this year').to]).toEqual(['2026-01-01', '2026-12-17']);
    expect([p('last year').from, p('last year').to]).toEqual(['2025-01-01', '2025-12-31']);
    expect([p('last 7 days').from, p('last 7 days').to]).toEqual(['2026-12-11', '2026-12-17']);
  });

  it('month names: "in <month>", "<month> <year>", bare full names, future month -> last year', () => {
    expect([p('in november').from, p('in november').to]).toEqual(['2026-11-01', '2026-11-30']);
    expect([p('in nov').from, p('in nov').to]).toEqual(['2026-11-01', '2026-11-30']);
    expect([p('february').from, p('february').to]).toEqual(['2026-02-01', '2026-02-28']);
    expect(p('dec 2025').from).toBe('2025-12-01');
    expect(p('in march 2024').to).toBe('2024-03-31');
    // "may" alone is a word, not a month
    expect(p('may').from).toBeNull();
    expect(p('in may').from).toBe('2026-05-01');
    // a month later than today without a year means last year
    const r = parseSearchQuery('in december', { ...ctx, today: '2026-03-05' });
    expect([r.from, r.to]).toEqual(['2025-12-01', '2025-12-31']);
  });

  it('amount comparisons', () => {
    expect(p('> 1000').minMinor).toBe(100001);
    expect(p('>1000').minMinor).toBe(100001);
    expect(p('>= 1000').minMinor).toBe(100000);
    expect(p('<500').maxMinor).toBe(49999);
    expect(p('<= 500').maxMinor).toBe(50000);
    expect(p('over 2k').minMinor).toBe(200001);
    expect(p('under ₹1,500').maxMinor).toBe(149999);
    expect(p('more than 250').minMinor).toBe(25001);
    expect(p('less than 99.50').maxMinor).toBe(9949);
    expect(p('at least 1l').minMinor).toBe(10_000_000);
    const b = p('between 500 and 200');
    expect([b.minMinor, b.maxMinor]).toEqual([20000, 50000]);
    expect(p('> 1000').chips).toEqual(['> ₹1,000']);
  });

  it('a dangling comparator stays harmless', () => {
    const r = p('over the moon');
    expect(r.minMinor).toBeNull();
    expect(r.text).toBe('over moon');
  });

  it('categories by any word, plural-insensitive, longest phrase first', () => {
    expect(p('food last month').categoryIds).toEqual(['cat_food']);
    expect(p('dining').categoryIds).toEqual(['cat_food']);
    expect(p('grocery').categoryIds).toEqual(['cat_groceries']);
    expect(p('bills').categoryIds).toEqual(['cat_utilities']);
    expect(p('Bills & Utilities').categoryIds).toEqual(['cat_utilities']);
    expect(p('rent and travel').categoryIds).toEqual(['cat_rent', 'cat_travel']);
  });

  it('free text keeps original casing and drops stopwords', () => {
    const r = p('show my Uber rides in goa');
    expect(r.text).toBe('Uber rides goa');
    expect(r.chips.at(-1)).toBe('“Uber rides goa”');
  });

  it('combined query', () => {
    const r = p('food paid by asha over 500 last month swiggy');
    expect(r.categoryIds).toEqual(['cat_food']);
    expect(r.payerIds).toEqual(['p_asha']);
    expect(r.minMinor).toBe(50001);
    expect([r.from, r.to]).toEqual(['2026-11-01', '2026-11-30']);
    expect(r.text).toBe('swiggy');
    expect(isEmptySearch(r)).toBe(false);
  });

  it('is pure: same input -> same output', () => {
    expect(p('paid by ravi > 10 this week')).toEqual(p('paid by ravi > 10 this week'));
  });
});
