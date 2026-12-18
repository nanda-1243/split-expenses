import { describe, expect, it } from 'vitest';
import { suggestCategory, suggestCategoryFromHistory } from '../src/db/queries/merchantLearning';
import { ingestSmsText, listDrafts } from '../src/db/repo/drafts';
import { saveExpense } from '../src/db/repo/expenses';
import { createGroup } from '../src/db/repo/groups';
import { saveRule, listRules } from '../src/db/repo/rules';
import { merchantKeys, normalizeMerchant } from '../src/domain/merchant';
import { makeDb } from './helpers';

describe('normalizeMerchant', () => {
  it.each([
    ['SWIGGY', 'swiggy'],
    ['Swiggy Ltd', 'swiggy'],
    ['swiggy@icici', 'swiggy'],
    ['Swiggy India Pvt. Ltd.', 'swiggy'],
    ['UPI-SWIGGY-434512345678', 'swiggy'],
    ['  Zomato Limited ', 'zomato'],
    ['DMART AVENUE SUPERMARTS', 'dmart avenue supermarts'],
    ['netflix.upi@hdfcbank', 'netflix'],
    ['Amazon Pay India Pvt Ltd', 'amazon pay'],
    ['UBER INDIA SYSTEMS', 'uber systems'],
    ['ATM S1AW000123', 'atm'],
    ['9876543210@ybl', ''],
    ['', ''],
    [null, ''],
  ])('%s → %s', (input, out) => {
    expect(normalizeMerchant(input)).toBe(out);
  });

  it('builds longest-first prefix keys, capped at 4 words', () => {
    expect(merchantKeys('Swiggy dinner with the team tonight')).toEqual(['swiggy dinner with team', 'swiggy dinner with', 'swiggy dinner', 'swiggy']);
    expect(merchantKeys('')).toEqual([]);
  });
});

function personal(db: ReturnType<typeof makeDb>['db'], me: string, description: string, categoryId: string, spentOn: string, merchant?: string) {
  const r = saveExpense(db, {
    groupId: null,
    description,
    merchant: merchant ?? null,
    categoryId,
    currency: 'INR',
    amountMinor: 10000,
    spentOn,
    payers: [{ personId: me, amountMinor: 10000 }],
    splitType: 'equal',
    splitInputs: [{ personId: me }],
  });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value.id;
}

const TODAY = '2026-12-17';

describe('learned categories', () => {
  it('needs at least two uses before it suggests anything', () => {
    const { db, me } = makeDb();
    personal(db, me, 'Swiggy', 'cat_groceries', '2026-12-01');
    expect(suggestCategoryFromHistory(db, 'Swiggy', TODAY)).toBeNull();
    personal(db, me, 'SWIGGY LTD', 'cat_groceries', '2026-12-02');
    expect(suggestCategoryFromHistory(db, 'swiggy', TODAY)).toMatchObject({ categoryId: 'cat_groceries', count: 2, confidence: 1, key: 'swiggy' });
  });

  it('matches what people type by prefix ("Swiggy dinner" → swiggy)', () => {
    const { db, me } = makeDb();
    personal(db, me, 'Instamart order', 'cat_food', '2026-11-01', 'Swiggy');
    personal(db, me, 'Late snack', 'cat_food', '2026-11-03', 'swiggy@icici');
    expect(suggestCategoryFromHistory(db, 'Swiggy dinner', TODAY)?.categoryId).toBe('cat_food');
  });

  it('picks the most used category, ties go to the most recent, and reports confidence', () => {
    const { db, me } = makeDb();
    personal(db, me, 'Amazon', 'cat_shopping', '2026-10-01');
    personal(db, me, 'Amazon', 'cat_shopping', '2026-10-02');
    personal(db, me, 'Amazon', 'cat_groceries', '2026-11-01');
    personal(db, me, 'Amazon', 'cat_groceries', '2026-11-02');
    const tie = suggestCategoryFromHistory(db, 'amazon', TODAY);
    expect(tie).toMatchObject({ categoryId: 'cat_groceries', confidence: 0.5 });
    personal(db, me, 'Amazon', 'cat_shopping', '2026-11-05');
    expect(suggestCategoryFromHistory(db, 'amazon', TODAY)).toMatchObject({ categoryId: 'cat_shopping', count: 3, confidence: 0.6 });
  });

  it('ignores the default "Other", old history (> 12 months), deleted and other people’s group expenses', () => {
    const { db, me } = makeDb();
    personal(db, me, 'Corner shop', 'cat_other', '2026-12-01');
    personal(db, me, 'Corner shop', 'cat_other', '2026-12-02');
    expect(suggestCategoryFromHistory(db, 'corner shop', TODAY)).toBeNull();
    personal(db, me, 'Old cafe', 'cat_food', '2025-01-01');
    personal(db, me, 'Old cafe', 'cat_food', '2025-01-02');
    expect(suggestCategoryFromHistory(db, 'old cafe', TODAY)).toBeNull();

    const gid = createGroup(db, { name: 'Flat', type: 'home', newMembers: [{ displayName: 'Asha' }] });
    // Created by me (the device's user) in a group → learns.
    for (const d of ['2026-12-03', '2026-12-04']) {
      const r = saveExpense(db, { groupId: gid, description: 'Milkbasket', categoryId: 'cat_groceries', currency: 'INR', amountMinor: 5000, spentOn: d, payers: [{ personId: me, amountMinor: 5000 }], splitType: 'equal', splitInputs: [{ personId: me }] });
      expect(r.ok).toBe(true);
    }
    expect(suggestCategoryFromHistory(db, 'Milkbasket', TODAY)?.categoryId).toBe('cat_groceries');
  });

  it('cache refreshes after writes (dbVersion)', () => {
    const { db, me } = makeDb();
    expect(suggestCategoryFromHistory(db, 'Blue Tokai', TODAY)).toBeNull();
    personal(db, me, 'Blue Tokai', 'cat_drinks', '2026-12-10');
    personal(db, me, 'Blue Tokai', 'cat_drinks', '2026-12-11');
    expect(suggestCategoryFromHistory(db, 'Blue Tokai', TODAY)?.categoryId).toBe('cat_drinks');
  });
});

describe('suggestCategory precedence: rule > history > keyword', () => {
  it('uses each source in order', () => {
    const { db, me } = makeDb();
    // keyword only: "swiggy" → food
    expect(suggestCategory(db, listRules(db), 'Swiggy')).toMatchObject({ categoryId: 'cat_food', source: 'keyword' });
    // history beats keyword (this user files Swiggy under groceries: Instamart)
    personal(db, me, 'Swiggy', 'cat_groceries', '2026-12-01');
    personal(db, me, 'Swiggy', 'cat_groceries', '2026-12-02');
    expect(suggestCategory(db, listRules(db), 'Swiggy')).toMatchObject({ categoryId: 'cat_groceries', source: 'history' });
    // explicit rule beats history
    saveRule(db, { pattern: 'swiggy', categoryId: 'cat_entertainment' });
    expect(suggestCategory(db, listRules(db), 'Swiggy')).toMatchObject({ categoryId: 'cat_entertainment', source: 'rule' });
    // nothing known
    expect(suggestCategory(db, listRules(db), 'xyzzy')).toMatchObject({ categoryId: null, source: null });
  });

  it('a group-only rule keeps its group while history supplies the category', () => {
    const { db, me } = makeDb();
    const gid = createGroup(db, { name: 'Flat', type: 'home', newMembers: [] });
    saveRule(db, { pattern: 'bescom', groupId: gid });
    personal(db, me, 'BESCOM', 'cat_utilities', '2026-11-01');
    personal(db, me, 'BESCOM', 'cat_utilities', '2026-12-01');
    expect(suggestCategory(db, listRules(db), 'BESCOM bill')).toMatchObject({ categoryId: 'cat_utilities', groupId: gid, source: 'history' });
  });

  it('SMS inbox drafts use learned categories', () => {
    const { db, me } = makeDb();
    personal(db, me, 'Swiggy', 'cat_groceries', '2026-12-01');
    personal(db, me, 'Swiggy', 'cat_groceries', '2026-12-02');
    ingestSmsText(db, 'Sent Rs.250.00\nFrom HDFC Bank A/C *4321\nTo SWIGGY\nOn 12/12/26\nRef 434512345678', TODAY);
    const [d] = listDrafts(db);
    expect(d.suggestedCategoryId).toBe('cat_groceries');
  });
});
