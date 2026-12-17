import { describe, expect, it } from 'vitest';
import { matchRule, ruleMatches, suggestFor, type RuleLike } from '../src/domain/rules';

const r = (id: string, pattern: string, extra: Partial<RuleLike> = {}): RuleLike => ({ id, pattern, categoryId: null, groupId: null, enabled: true, sortOrder: 0, ...extra });

describe('rules', () => {
  it('case-insensitive substring with | alternatives; empty alternatives ignored', () => {
    expect(ruleMatches('swiggy|zomato', 'ZOMATO LTD')).toBe(true);
    expect(ruleMatches('swiggy|', 'anything')).toBe(false);
    expect(ruleMatches('  ', 'anything')).toBe(false);
    expect(ruleMatches('uber', null)).toBe(false);
  });
  it('first enabled rule by sortOrder wins; disabled rules skipped', () => {
    const rules = [r('b', 'mart', { sortOrder: 2, categoryId: 'cat_shopping' }), r('a', 'dmart', { sortOrder: 1, categoryId: 'cat_groceries' }), r('z', 'd', { sortOrder: 0, enabled: false })];
    expect(matchRule(rules, 'DMART Avenue')?.id).toBe('a');
    expect(matchRule(rules, 'Walmart')?.id).toBe('b');
    expect(matchRule(rules, 'nothing')).toBeNull();
  });
  it('texts are tried in priority order', () => {
    const rules = [r('m', 'acme', { sortOrder: 5 }), r('d', 'lunch', { sortOrder: 0 })];
    expect(matchRule(rules, 'ACME Foods', 'team lunch')?.id).toBe('m');
  });
  it('suggestFor falls back to the keyword guesser and carries group', () => {
    expect(suggestFor([], 'Uber trip')).toEqual({ categoryId: 'cat_transport', groupId: null, ruleId: null });
    expect(suggestFor([r('g', 'villa', { groupId: 'g1' })], 'Goa villa')).toEqual({ categoryId: 'cat_travel', groupId: 'g1', ruleId: 'g' });
    expect(suggestFor([r('c', 'rahul', { categoryId: 'cat_rent' })], null, 'Rahul Sharma')).toEqual({ categoryId: 'cat_rent', groupId: null, ruleId: 'c' });
    expect(suggestFor([], 'zzz')).toEqual({ categoryId: null, groupId: null, ruleId: null });
  });
});
