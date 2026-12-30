import { beforeEach, describe, expect, it } from 'vitest';
import { applyImport } from '../src/db/repo/importer';
import { getSelfPersonId } from '../src/db/repo/common';
import { listGroupMembers } from '../src/db/repo/groups';
import { getPerson, updatePerson } from '../src/db/repo/people';
import type { AppDB } from '../src/db/types';
import { parseImport } from '../src/domain/importCsv';
import { compareSelfName, selfName, setSelfName } from '../src/features/profile/selfName';
import { makeDb } from './helpers';

const CSV = 'group,date,description,category,amount,currency,paid_by,split\nGoa Trip,2026-12-07,Tickets,Travel,900,INR,Asha Rao=900,Asha Rao;Ravi;Kiran';

describe('your name, when an import or an invite brings another one', () => {
  let db: AppDB;
  beforeEach(() => {
    db = makeDb().db;
  });

  it('takes the new name when setup was skipped, asks when you already have a different one', () => {
    expect(compareSelfName('You', 'Asha Rao')).toBe('take');
    expect(compareSelfName('', 'Asha Rao')).toBe('take');
    expect(compareSelfName('Asha', 'Asha Rao')).toBe('ask');
    expect(compareSelfName('Asha Rao', ' asha  rao ')).toBe('keep');
    // "Me" in a file, or not being in it, says nothing about your name.
    for (const none of ['Me', 'you', '', null, undefined]) expect(compareSelfName('Asha', none)).toBe('keep');
  });

  it('renames only the name, and marks it for sync', () => {
    const me = getSelfPersonId(db);
    updatePerson(db, me, { displayName: 'Asha', upiVpa: 'asha@okaxis', phone: '98' });
    const before = getPerson(db, me)!;
    setSelfName(db, 'Asha Rao');
    expect(getPerson(db, me)).toMatchObject({ displayName: 'Asha Rao', upiVpa: 'asha@okaxis', phone: '98', dirty: 1, rev: before.rev + 1 });
    setSelfName(db, 'Asha Rao'); // no change, nothing to sync
    setSelfName(db, ' ');
    expect(getPerson(db, me)!.rev).toBe(before.rev + 1);
  });

  it('import after a skipped setup: three people in the file, three in the group, one of them you', () => {
    expect(selfName(db)).toBeNull();
    const r = applyImport(db, parseImport(CSV, 'INR'), 'Asha Rao');
    setSelfName(db, 'Asha Rao');
    expect(listGroupMembers(db, r.groupIds.get('Goa Trip')!).map((p) => p.displayName).sort()).toEqual(['Asha Rao', 'Kiran', 'Ravi']);
    expect(selfName(db)).toBe('Asha Rao');
  });
});
