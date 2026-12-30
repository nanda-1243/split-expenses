/**
 * Your own name, when an import or an invite brings another spelling of it ("Asha" vs "Asha Rao").
 * There is one name per person, shown to everyone in your groups, so one of the two has to win:
 * a setup that was skipped takes the new name; a name you typed yourself is never replaced unasked.
 */
import { getSelfPersonId } from '../../db/repo/common';
import { getPerson, updatePerson } from '../../db/repo/people';
import type { AppDB } from '../../db/types';
import { normalizeName } from '../../domain/importCsv';
import { DEFAULT_SELF_NAME } from '../onboarding/gate';

/** Words files use for "the person exporting this": they say who, not what the name is. */
const PRONOUNS = new Set(['', 'you', 'me', 'myself', 'self', 'i']);
const key = (s: string) => normalizeName(s).toLowerCase();

/** Whether a name says who somebody is, unlike "You" on a phone that was set up without one. */
export const isRealName = (name: string | null | undefined) => !PRONOUNS.has(key(name ?? ''));

/** 'keep': nothing to do. 'take': no name of your own yet, use the offered one. 'ask': two real names. */
export function compareSelfName(mine: string, offered: string | null | undefined): 'keep' | 'take' | 'ask' {
  const theirs = key(offered ?? '');
  if (PRONOUNS.has(theirs) || theirs === key(mine)) return 'keep';
  return PRONOUNS.has(key(mine)) ? 'take' : 'ask';
}

/** The device owner's name, or null while it is still the placeholder. */
export function selfName(db: AppDB): string | null {
  const name = getPerson(db, getSelfPersonId(db))?.displayName ?? DEFAULT_SELF_NAME;
  return PRONOUNS.has(key(name)) ? null : name;
}

/** Rename the device owner. Keeps UPI ID and phone; the change syncs like any profile edit. */
export function setSelfName(db: AppDB, name: string): void {
  const me = getPerson(db, getSelfPersonId(db));
  const next = normalizeName(name);
  if (!me || !next || me.displayName === next) return;
  updatePerson(db, me.id, { displayName: next, phone: me.phone, upiVpa: me.upiVpa });
}
