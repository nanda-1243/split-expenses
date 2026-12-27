/** One colour per person, the same on every screen of this phone. You are always the first colour. */
import { asc } from 'drizzle-orm';
import { createContext, useContext } from 'react';
import { people } from '../db/schema';
import type { DbOrTx } from '../db/repo/common';
import { useDbQuery } from '../hooks/useDbQuery';
import { PEOPLE_COLORS } from './palette';

export function peopleColors(db: DbOrTx, me: string): Map<string, string> {
  const ids = db.select({ id: people.id }).from(people).orderBy(asc(people.createdAt), asc(people.id)).all().map((p) => p.id);
  const others = ids.filter((id) => id !== me);
  return new Map([me, ...others].map((id, i) => [id, i === 0 ? PEOPLE_COLORS[0] : PEOPLE_COLORS[1 + ((i - 1) % (PEOPLE_COLORS.length - 1))]]));
}

/** Colours for people who aren't in the database (the tutorial's practice friends). */
export const PeopleColorsContext = createContext<Map<string, string> | null>(null);

export function usePeopleColors(): (personId: string) => string {
  const given = useContext(PeopleColorsContext);
  const map = useDbQuery((db, me) => peopleColors(db, me));
  return (id) => given?.get(id) ?? map.get(id) ?? '#5B5F6B';
}
