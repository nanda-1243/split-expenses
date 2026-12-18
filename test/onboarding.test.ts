import { describe, expect, it } from 'vitest';
import { createGroup } from '../src/db/repo/groups';
import { updatePerson } from '../src/db/repo/people';
import { saveIncome } from '../src/db/repo/incomes';
import { getSetting } from '../src/db/repo/common';
import { ONBOARDED_KEY, markOnboarded, needsOnboarding, readOnboardingState, shouldOnboard } from '../src/features/onboarding/gate';
import { moneyPhrase } from '../src/ui/a11y';
import { makeDb } from './helpers';

describe('shouldOnboard', () => {
  it('only for a fresh install with no profile and no data', () => {
    expect(shouldOnboard({ flagged: false, hasData: false, profileSet: false })).toBe(true);
    expect(shouldOnboard({ flagged: true, hasData: false, profileSet: false })).toBe(false);
    expect(shouldOnboard({ flagged: false, hasData: true, profileSet: false })).toBe(false);
    expect(shouldOnboard({ flagged: false, hasData: false, profileSet: true })).toBe(false);
  });
});

describe('needsOnboarding on a real database', () => {
  // makeDb seeds the self person as 'Me'; reset to the app's placeholder for a true fresh install.
  const fresh = () => {
    const made = makeDb();
    updatePerson(made.db, made.me, { displayName: 'You' });
    return made;
  };

  it('fresh install: onboard, and stop once marked', () => {
    const { db } = fresh();
    expect(readOnboardingState(db)).toEqual({ flagged: false, hasData: false, profileSet: false });
    expect(needsOnboarding(db)).toBe(true);
    markOnboarded(db);
    expect(needsOnboarding(db)).toBe(false);
  });

  it('existing user with a group is never onboarded, and is flagged silently', () => {
    const { db } = fresh();
    createGroup(db, { name: 'Flat', type: 'home', newMembers: [{ displayName: 'Asha' }] });
    expect(needsOnboarding(db)).toBe(false);
    expect(getSetting(db, ONBOARDED_KEY)).toBeDefined();
  });

  it('existing user with only income, or only a profile, is never onboarded', () => {
    const a = fresh();
    saveIncome(a.db, { description: 'Salary', categoryId: 'inc_salary', amountMinor: 100, currency: 'INR', receivedOn: '2026-12-01' });
    expect(needsOnboarding(a.db)).toBe(false);
    const b = fresh();
    updatePerson(b.db, b.me, { displayName: 'You', upiVpa: 'me@okaxis' });
    expect(needsOnboarding(b.db)).toBe(false);
  });
});

describe('moneyPhrase (screen-reader wording)', () => {
  it('states direction in words', () => {
    expect(moneyPhrase(20000, 'INR')).toBe('₹200.00 owed to you');
    expect(moneyPhrase(-20000, 'INR')).toBe('you owe ₹200.00');
    expect(moneyPhrase(0, 'INR')).toBe('₹0.00, settled');
  });
});
