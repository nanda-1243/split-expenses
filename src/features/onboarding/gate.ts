import { sql } from 'drizzle-orm';
import { getSetting, getSelfPersonId, setSetting } from '../../db/repo/common';
import { getPerson } from '../../db/repo/people';
import type { AppDB } from '../../db/types';

export const ONBOARDED_KEY = 'onboarded';
/** The seed's placeholder name for the device owner (see db/seed.ts). */
export const DEFAULT_SELF_NAME = 'You';

export interface OnboardingState {
  /** The 'onboarded' setting is present. */
  flagged: boolean;
  /** Any live group, expense, income or settlement exists. */
  hasData: boolean;
  /** The self person has a real name (not the seed placeholder) or a UPI ID. */
  profileSet: boolean;
}

/**
 * Onboarding is for brand-new installs only. Anyone who already has data or a profile is an
 * existing user (e.g. updated from an older version, restored a backup, or synced) and must
 * never be sent through it.
 */
export function shouldOnboard(s: OnboardingState): boolean {
  return !s.flagged && !s.hasData && !s.profileSet;
}

export function readOnboardingState(db: AppDB): OnboardingState {
  const me = getPerson(db, getSelfPersonId(db));
  const row = db.get<{ n: number }>(sql`
    SELECT (SELECT COUNT(*) FROM groups WHERE deleted_at IS NULL)
         + (SELECT COUNT(*) FROM expenses WHERE deleted_at IS NULL)
         + (SELECT COUNT(*) FROM incomes WHERE deleted_at IS NULL)
         + (SELECT COUNT(*) FROM settlements WHERE deleted_at IS NULL) AS n`);
  return {
    flagged: getSetting(db, ONBOARDED_KEY) !== undefined,
    hasData: (row?.n ?? 0) > 0,
    profileSet: !!me && (me.displayName.trim() !== DEFAULT_SELF_NAME || !!me.upiVpa),
  };
}

export function markOnboarded(db: AppDB): void {
  setSetting(db, ONBOARDED_KEY, new Date().toISOString());
}

/**
 * Decide once per launch. Existing users are marked onboarded silently, so the check is a single
 * settings read from then on.
 */
export function needsOnboarding(db: AppDB): boolean {
  const state = readOnboardingState(db);
  if (state.flagged) return false;
  if (!shouldOnboard(state)) {
    markOnboarded(db);
    return false;
  }
  return true;
}
