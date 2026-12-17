import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { isValidVpa } from '../../domain/upi';
import { uuidv7 } from '../../lib/id';
import { emitChange } from '../events';
import { people, type Person } from '../schema';
import type { AppDB } from '../types';
import { getSelfPersonId, logActivity, touched, type DbOrTx } from './common';

export interface PersonInput {
  displayName: string;
  phone?: string | null;
  upiVpa?: string | null;
}

export function normalizePersonInput(p: PersonInput): PersonInput {
  const upi = p.upiVpa?.trim() || null;
  if (upi && !isValidVpa(upi)) throw new Error(`Invalid UPI ID: ${upi}`);
  const name = p.displayName.trim();
  if (!name) throw new Error('Name is required');
  return { displayName: name, phone: p.phone?.trim() || null, upiVpa: upi };
}

/** Insert without emitting; used inside other transactions (e.g. createGroup). */
export function insertPerson(tx: DbOrTx, input: PersonInput, createdBy: string): string {
  const p = normalizePersonInput(input);
  const id = uuidv7();
  tx.insert(people).values({ id, ...p, createdBy }).run();
  return id;
}

export function createPerson(db: AppDB, input: PersonInput): string {
  const me = getSelfPersonId(db);
  const id = db.transaction((tx) => {
    const id = insertPerson(tx, input, me);
    logActivity(tx, { entityType: 'person', entityId: id, groupId: null, action: 'create', actorPersonId: me, summary: `Added ${input.displayName.trim()}` });
    return id;
  });
  emitChange('people');
  return id;
}

export function updatePerson(db: AppDB, id: string, input: PersonInput) {
  const p = normalizePersonInput(input);
  db.update(people)
    .set({ ...p, ...touched(), rev: sql`${people.rev} + 1` })
    .where(eq(people.id, id))
    .run();
  emitChange('people');
}

export function getPerson(db: DbOrTx, id: string): Person | undefined {
  return db.select().from(people).where(eq(people.id, id)).get();
}

export function listPeople(db: DbOrTx): Person[] {
  return db.select().from(people).where(and(isNull(people.deletedAt))).orderBy(asc(people.displayName)).all();
}

export function peopleById(db: DbOrTx): Map<string, Person> {
  return new Map(db.select().from(people).all().map((p) => [p.id, p]));
}
