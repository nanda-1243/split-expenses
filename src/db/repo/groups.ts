import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { netBalances } from '../../domain/balances';
import type { Result } from '../../domain/splits';
import { checklistKey, parseChecklist, validateTripDates, type TripDatesError } from '../../domain/trip';
import { nowIso } from '../../lib/dates';
import { uuidv7 } from '../../lib/id';
import { emitChange } from '../events';
import { expenses, groupMembers, groups, people, settlements, type Group, type GroupType, type Person } from '../schema';
import type { AppDB } from '../types';
import { getSelfPersonId, getSetting, logActivity, setSetting, touched, type DbOrTx } from './common';
import { loadLedger } from './ledger';
import { insertPerson, type PersonInput } from './people';

export interface NewGroupInput {
  name: string;
  type: Exclude<GroupType, 'direct'>;
  emoji?: string | null;
  defaultCurrency?: string;
  /** New people to create, plus existing people to add by id. Self is always added. */
  newMembers: PersonInput[];
  existingMemberIds?: string[];
  /** Optional trip/event dates (YYYY-MM-DD). Validated with validateTripDates. */
  startOn?: string | null;
  endOn?: string | null;
}

export const GROUP_TYPE_EMOJI: Record<GroupType, string> = {
  trip: '🧳', home: '🏠', couple: '💑', event: '🎉', other: '👥', direct: '👤',
};

export function createGroup(db: AppDB, input: NewGroupInput): string {
  const me = getSelfPersonId(db);
  const name = input.name.trim();
  if (!name) throw new Error('Group name is required');
  const startOn = input.startOn?.trim() || null;
  const endOn = input.endOn?.trim() || null;
  const datesError = validateTripDates(startOn, endOn);
  if (datesError) throw new Error(`Invalid trip dates: ${datesError}`);
  const groupId = uuidv7();

  db.transaction((tx) => {
    tx.insert(groups)
      .values({
        id: groupId,
        name,
        type: input.type,
        emoji: input.emoji ?? GROUP_TYPE_EMOJI[input.type],
        defaultCurrency: input.defaultCurrency ?? 'INR',
        startOn,
        endOn,
        createdBy: me,
      })
      .run();
    const memberIds = new Set([me, ...(input.existingMemberIds ?? [])]);
    for (const m of input.newMembers) memberIds.add(insertPerson(tx, m, me));
    for (const personId of memberIds) {
      tx.insert(groupMembers)
        .values({ id: uuidv7(), groupId, personId, role: personId === me ? 'admin' : 'member' })
        .run();
    }
    logActivity(tx, { entityType: 'group', entityId: groupId, groupId, action: 'create', actorPersonId: me, summary: `Created group “${name}”` });
  });
  emitChange('groups', 'group_members', 'people');
  return groupId;
}

export function addMembers(db: AppDB, groupId: string, newMembers: PersonInput[], existingIds: string[] = []) {
  const me = getSelfPersonId(db);
  db.transaction((tx) => {
    const ids = [...existingIds, ...newMembers.map((m) => insertPerson(tx, m, me))];
    for (const personId of ids) {
      // Re-adding someone who left revives the membership row.
      tx.insert(groupMembers)
        .values({ id: uuidv7(), groupId, personId })
        .onConflictDoUpdate({
          target: [groupMembers.groupId, groupMembers.personId],
          set: { deletedAt: null, ...touched(), rev: sql`${groupMembers.rev} + 1` },
        })
        .run();
    }
  });
  emitChange('group_members', 'people');
}

/**
 * 1:1 expenses live in an implicit 2-person "direct" group, so every
 * expense flows through the same group/ledger code path.
 */
export function getOrCreateDirectGroup(db: AppDB, otherPersonId: string): string {
  const me = getSelfPersonId(db);
  const candidates = db
    .select({ groupId: groupMembers.groupId })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(and(eq(groups.type, 'direct'), eq(groupMembers.personId, otherPersonId), isNull(groups.deletedAt)))
    .all();
  for (const c of candidates) {
    const members = db.select().from(groupMembers).where(eq(groupMembers.groupId, c.groupId)).all();
    if (members.length === 2 && members.some((m) => m.personId === me)) return c.groupId;
  }
  const other = db.select().from(people).where(eq(people.id, otherPersonId)).get();
  if (!other) throw new Error('Person not found');
  const groupId = uuidv7();
  db.transaction((tx) => {
    tx.insert(groups).values({ id: groupId, name: other.displayName, type: 'direct', emoji: GROUP_TYPE_EMOJI.direct, createdBy: me }).run();
    for (const personId of [me, otherPersonId]) {
      tx.insert(groupMembers).values({ id: uuidv7(), groupId, personId }).run();
    }
  });
  emitChange('groups', 'group_members');
  return groupId;
}

export function setSimplifyDebts(db: AppDB, groupId: string, simplify: boolean) {
  db.update(groups)
    .set({ simplifyDebts: simplify, ...touched(), rev: sql`${groups.rev} + 1` })
    .where(eq(groups.id, groupId))
    .run();
  emitChange('groups');
}

export function archiveGroup(db: AppDB, groupId: string, archived: boolean) {
  db.update(groups)
    .set({ archivedAt: archived ? new Date().toISOString() : null, ...touched(), rev: sql`${groups.rev} + 1` })
    .where(eq(groups.id, groupId))
    .run();
  emitChange('groups');
}

export function getGroup(db: AppDB, groupId: string): Group | undefined {
  return db.select().from(groups).where(eq(groups.id, groupId)).get();
}

export function listGroups(db: AppDB, opts: { includeDirect?: boolean; includeArchived?: boolean } = {}): Group[] {
  const conds = [isNull(groups.deletedAt)];
  if (!opts.includeDirect) conds.push(ne(groups.type, 'direct'));
  if (!opts.includeArchived) conds.push(isNull(groups.archivedAt));
  return db.select().from(groups).where(and(...conds)).orderBy(asc(groups.name)).all();
}

export function listGroupMembers(db: AppDB, groupId: string): Person[] {
  return db
    .select({ p: people })
    .from(groupMembers)
    .innerJoin(people, eq(people.id, groupMembers.personId))
    .where(and(eq(groupMembers.groupId, groupId), isNull(groupMembers.deletedAt)))
    .orderBy(asc(people.displayName))
    .all()
    .map((r) => r.p);
}

export function membersByGroup(db: AppDB, groupIds: string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (groupIds.length === 0) return out;
  const rows = db
    .select({ groupId: groupMembers.groupId, personId: groupMembers.personId })
    .from(groupMembers)
    .where(and(inArray(groupMembers.groupId, groupIds), isNull(groupMembers.deletedAt)))
    .all();
  for (const r of rows) {
    const list = out.get(r.groupId) ?? [];
    list.push(r.personId);
    out.set(r.groupId, list);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Group management (rename, members, archive, delete)
// ---------------------------------------------------------------------------

export interface GroupUpdate {
  name?: string;
  type?: Exclude<GroupType, 'direct'>;
  startOn?: string | null;
  endOn?: string | null;
  defaultCurrency?: string;
}

export type GroupUpdateError =
  | { code: 'NOT_FOUND' }
  | { code: 'EMPTY_NAME' }
  | { code: 'DIRECT_TYPE' } // 1:1 groups can't become regular groups (or vice versa)
  | { code: 'BAD_CURRENCY' }
  | { code: 'BAD_DATES'; reason: TripDatesError };

/**
 * Edit group details. Only fields present in `patch` change. If the type
 * changes and the emoji is still the old type's default, the emoji follows
 * the new type. Writes one audit entry with before/after.
 */
export function updateGroup(db: AppDB, groupId: string, patch: GroupUpdate): Result<Group, GroupUpdateError> {
  const before = getGroup(db, groupId);
  if (!before || before.deletedAt) return { ok: false, error: { code: 'NOT_FOUND' } };
  const next: Partial<Group> = {};
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (!name) return { ok: false, error: { code: 'EMPTY_NAME' } };
    if (name !== before.name) next.name = name;
  }
  if (patch.type !== undefined && patch.type !== before.type) {
    if (before.type === 'direct' || (patch.type as GroupType) === 'direct') return { ok: false, error: { code: 'DIRECT_TYPE' } };
    next.type = patch.type;
    if (!before.emoji || before.emoji === GROUP_TYPE_EMOJI[before.type]) next.emoji = GROUP_TYPE_EMOJI[patch.type];
  }
  if (patch.defaultCurrency !== undefined) {
    const cur = patch.defaultCurrency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cur)) return { ok: false, error: { code: 'BAD_CURRENCY' } };
    if (cur !== before.defaultCurrency) next.defaultCurrency = cur;
  }
  if (patch.startOn !== undefined || patch.endOn !== undefined) {
    const startOn = (patch.startOn !== undefined ? patch.startOn : before.startOn)?.trim() || null;
    const endOn = (patch.endOn !== undefined ? patch.endOn : before.endOn)?.trim() || null;
    const reason = validateTripDates(startOn, endOn);
    if (reason) return { ok: false, error: { code: 'BAD_DATES', reason } };
    if (startOn !== before.startOn) next.startOn = startOn;
    if (endOn !== before.endOn) next.endOn = endOn;
  }
  if (Object.keys(next).length === 0) return { ok: true, value: before };

  const me = getSelfPersonId(db);
  db.transaction((tx) => {
    tx.update(groups)
      .set({ ...next, ...touched(), rev: sql`${groups.rev} + 1` })
      .where(eq(groups.id, groupId))
      .run();
    const what = next.name ? `Renamed “${before.name}” to “${next.name}”` : `Updated group “${before.name}”`;
    logActivity(tx, { entityType: 'group', entityId: groupId, groupId, action: 'update', actorPersonId: me, summary: what, before, after: next });
  });
  emitChange('groups');
  return { ok: true, value: getGroup(db, groupId)! };
}

/** One person's balance in a group, per currency (non-zero entries only). */
export function memberGroupBalance(db: AppDB, groupId: string, personId: string): Map<string, number> {
  const ledger = loadLedger(db, groupId);
  const out = new Map<string, number>();
  for (const [cur, m] of netBalances(ledger.expenses, ledger.settlements)) {
    const v = m.get(personId) ?? 0;
    if (v !== 0) out.set(cur, v);
  }
  return out;
}

export type RemoveMemberError = { code: 'NOT_A_MEMBER' } | { code: 'IS_SELF' } | { code: 'DIRECT_GROUP' } | { code: 'NONZERO_BALANCE'; balances: Map<string, number> };

/**
 * Remove someone from a group. Allowed only when their balance in the group
 * is zero in every currency, so removing them can't silently erase money
 * anyone owes. The membership row is soft-deleted; past expenses still
 * reference the person, so history keeps their name and stays correct.
 */
export function removeMember(db: AppDB, groupId: string, personId: string): Result<void, RemoveMemberError> {
  const me = getSelfPersonId(db);
  const group = getGroup(db, groupId);
  if (group?.type === 'direct') return { ok: false, error: { code: 'DIRECT_GROUP' } };
  if (personId === me) return { ok: false, error: { code: 'IS_SELF' } };
  const row = db
    .select()
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.personId, personId), isNull(groupMembers.deletedAt)))
    .get();
  if (!group || !row) return { ok: false, error: { code: 'NOT_A_MEMBER' } };
  const balances = memberGroupBalance(db, groupId, personId);
  if (balances.size > 0) return { ok: false, error: { code: 'NONZERO_BALANCE', balances } };
  const person = db.select().from(people).where(eq(people.id, personId)).get();
  db.transaction((tx) => {
    tx.update(groupMembers)
      .set({ deletedAt: nowIso(), ...touched(), rev: sql`${groupMembers.rev} + 1` })
      .where(eq(groupMembers.id, row.id))
      .run();
    logActivity(tx, {
      entityType: 'group',
      entityId: groupId,
      groupId,
      action: 'update',
      actorPersonId: me,
      summary: `Removed ${person?.displayName ?? 'a member'} from “${group.name}”`,
      before: { removedPersonId: personId },
    });
  });
  emitChange('group_members');
  return { ok: true, value: undefined };
}

export type DeleteGroupError = { code: 'NOT_FOUND' } | { code: 'NOT_SETTLED'; openCount: number };

/**
 * Delete a group. Refused while anyone still owes anyone (so a delete can
 * never wipe out a debt). The group, its expenses and its settlements are
 * soft-deleted in one transaction; nothing is hard-deleted, so the
 * audit trail and sync keep working.
 */
export function deleteGroup(db: AppDB, groupId: string): Result<void, DeleteGroupError> {
  const group = getGroup(db, groupId);
  if (!group || group.deletedAt) return { ok: false, error: { code: 'NOT_FOUND' } };
  const ledger = loadLedger(db, groupId);
  let openCount = 0;
  for (const m of netBalances(ledger.expenses, ledger.settlements).values()) {
    for (const v of m.values()) if (v !== 0) openCount++;
  }
  if (openCount > 0) return { ok: false, error: { code: 'NOT_SETTLED', openCount } };

  const me = getSelfPersonId(db);
  const now = nowIso();
  db.transaction((tx) => {
    tx.update(expenses)
      .set({ deletedAt: now, updatedAt: now, dirty: 1, rev: sql`${expenses.rev} + 1` })
      .where(and(eq(expenses.groupId, groupId), isNull(expenses.deletedAt)))
      .run();
    tx.update(settlements)
      .set({ deletedAt: now, updatedAt: now, dirty: 1, rev: sql`${settlements.rev} + 1` })
      .where(and(eq(settlements.groupId, groupId), isNull(settlements.deletedAt)))
      .run();
    tx.update(groups)
      .set({ deletedAt: now, updatedAt: now, dirty: 1, rev: sql`${groups.rev} + 1` })
      .where(eq(groups.id, groupId))
      .run();
    logActivity(tx, { entityType: 'group', entityId: groupId, groupId, action: 'delete', actorPersonId: me, summary: `Deleted group “${group.name}”`, before: group });
  });
  emitChange('groups', 'expenses', 'settlements');
  return { ok: true, value: undefined };
}

export function unarchiveGroup(db: AppDB, groupId: string) {
  archiveGroup(db, groupId, false);
}

/** Trip checklist ticks (device-local, in the settings table). */
export function getTripChecklist(db: DbOrTx, groupId: string): Set<string> {
  return parseChecklist(getSetting(db, checklistKey(groupId)));
}

export function setTripChecklistItem(db: AppDB, groupId: string, itemId: string, done: boolean): Set<string> {
  const state = getTripChecklist(db, groupId);
  if (done) state.add(itemId);
  else state.delete(itemId);
  setSetting(db, checklistKey(groupId), JSON.stringify([...state].sort()));
  emitChange('settings');
  return state;
}
