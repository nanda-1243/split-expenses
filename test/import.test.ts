import { describe, expect, it } from 'vitest';
import { listExpenses } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers, listGroups } from '../src/db/repo/groups';
import { applyImport, planImport } from '../src/db/repo/importer';
import { dashboard } from '../src/db/repo/ledger';
import { saveExpense } from '../src/db/repo/expenses';
import { parseCsv, parseImport, parseImportDate } from '../src/domain/importCsv';
import { makeDb } from './helpers';

const HEADER = 'group,date,description,category,amount,currency,paid_by,split';
const TRIP = [
  HEADER,
  'Hills,2026-12-07,Train,Travel,9080,INR,Bo=9080,Cy=2270;Di=2270;Bo=2270;Ed=2270',
  'Hills,13/12/2026,"Gloves, hats",Shopping,1100,INR,Al=1100,Al=100;Bo=200;Cy=200;Di=200;Ed=200;Fa=200',
  'Hills,2026-12-11,Bus,,3590,,Bo=3590,Al=598.33;Bo=598.33;Cy=598.33;Di=598.33;Ed=598.33;Fa=598.35',
  'Hills,2026-12-17,Torch,Shopping,250,INR,Al,Al=250',
  'Hills,2026-12-17,Snacks,Food,90,INR,Al=90,Al;Bo;Cy', // equal split, names only
  'Hills,2026-12-13,"Gloves, hats",Shopping,1100,INR,Al=1100,Bo=200;Al=100;Cy=200;Di=200;Ed=200;Fa=200', // same row, names reordered
].join('\n');

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, CRLF, BOM, blank lines and our formula guard', () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi"""\r\n\r\n\'=1,z')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['=1', 'z'],
    ]);
  });
  it('parses dates in the common formats and rejects impossible ones', () => {
    expect(parseImportDate('2026-12-07')).toBe('2026-12-07');
    expect(parseImportDate('7/12/2026')).toBe('2026-12-07');
    expect(parseImportDate('07-12-2026')).toBe('2026-12-07');
    expect(parseImportDate('31/02/2026')).toBeNull();
    expect(parseImportDate('12/07/26')).toBeNull();
  });
});

describe('parseImport', () => {
  it('reads rows, groups and people; defaults currency; lone payer pays all', () => {
    const p = parseImport(TRIP, 'INR');
    expect(p.errors).toEqual([]);
    expect(p.rows).toHaveLength(6);
    expect(p.groups).toEqual(['Hills']);
    expect(p.people).toEqual(['Bo', 'Cy', 'Di', 'Ed', 'Al', 'Fa']);
    expect(p.rows[2]).toMatchObject({ currency: 'INR', amountMinor: 359000, splitMode: 'exact' });
    expect(p.rows[3].payers).toEqual([{ name: 'Al', amountMinor: 25000 }]);
    expect(p.rows[4]).toMatchObject({ splitMode: 'equal' });
  });

  it('reports bad rows with their line numbers instead of guessing', () => {
    const p = parseImport(
      [
        HEADER,
        'G,2026-12-01,A,,100,INR,X=90,X=100', // payers don't add up
        'G,2026-12-01,B,,100,INR,X=100,X=60;Y=30', // split doesn't add up
        'G,2026-13-01,C,,100,INR,X=100,X=100', // bad date
        'G,2026-12-01,D,,abc,INR,X=100,X=100', // bad amount
        'G,2026-12-01,E,,100,INR,X=100,X=50;Y', // mixed split
        'G,2026-12-01,F,,100,INR,X=100,X=50;X=50', // duplicate name
      ].join('\n'),
      'INR',
    );
    expect(p.rows).toHaveLength(0);
    expect(p.errors.map((e) => e.line)).toEqual([2, 3, 4, 5, 6, 7]);
  });

  it('rejects a file without the required header', () => {
    expect(parseImport('a,b\n1,2', 'INR').errors[0].message).toMatch(/Missing columns/);
  });
});

describe('applyImport', () => {
  it('creates the group and members, maps "you", skips duplicates and balances correctly', () => {
    const { db, me } = makeDb();
    const parsed = parseImport(TRIP, 'INR');
    const plan = planImport(db, parsed, 'Al');
    expect(plan.counts).toEqual({ new: 5, duplicates: 1, invalid: 0 });
    expect(plan.newPeople.get('Hills')).toEqual(['Bo', 'Cy', 'Di', 'Ed', 'Fa']);

    const r = applyImport(db, parsed, 'Al');
    expect(r).toMatchObject({ imported: 5, duplicates: 1, failed: [] });
    const g = listGroups(db).find((x) => x.name === 'Hills')!;
    expect(g).toMatchObject({ type: 'trip', startOn: '2026-12-07', endOn: '2026-12-17' });
    expect(listGroupMembers(db, g.id).map((m) => (m.id === me ? 'me' : m.displayName)).sort()).toEqual(['Bo', 'Cy', 'Di', 'Ed', 'Fa', 'me']);
    expect(listExpenses(db, me, { groupId: g.id })).toHaveLength(5);

    // Al paid 1100 + 250 + 90 = 1440 and owes 100 + 598.33 + 250 + 30 = 978.33 → net +461.67.
    const net = [...dashboard(db, me).myNetByGroup.get(g.id)!.values()][0];
    expect(net).toBe(46167);
  });

  it('is idempotent: importing the same file again adds nothing', () => {
    const { db } = makeDb();
    const parsed = parseImport(TRIP, 'INR');
    applyImport(db, parsed, 'Al');
    const again = applyImport(db, parseImport(TRIP, 'INR'), 'Al');
    expect(again).toMatchObject({ imported: 0, duplicates: 6 });
  });

  it('adds to an existing group, reusing its members by name, and skips expenses already there', () => {
    const { db, me } = makeDb();
    const gid = createGroup(db, { name: 'hills', type: 'trip', newMembers: [{ displayName: 'Bo' }] });
    const bo = listGroupMembers(db, gid).find((m) => m.displayName === 'Bo')!.id;
    const pre = saveExpense(db, {
      groupId: gid, description: 'Torch', categoryId: 'cat_shopping', currency: 'INR', amountMinor: 25000, spentOn: '2026-12-17',
      payers: [{ personId: me, amountMinor: 25000 }], splitType: 'exact', splitInputs: [{ personId: me, value: 25000 }],
    });
    expect(pre.ok).toBe(true);
    const r = applyImport(db, parseImport(TRIP, 'INR'), 'Al');
    expect(r).toMatchObject({ imported: 4, duplicates: 2 });
    expect(listGroups(db).filter((x) => x.name.toLowerCase() === 'hills')).toHaveLength(1);
    expect(listGroupMembers(db, gid).filter((m) => m.displayName === 'Bo').map((m) => m.id)).toEqual([bo]);
  });

  it('refuses personal rows that involve other people', () => {
    const { db } = makeDb();
    const parsed = parseImport([HEADER, ',2026-12-01,Lunch,,100,INR,Al=100,Al=50;Bo=50', ',2026-12-01,Coffee,,50,INR,Al,Al'].join('\n'), 'INR');
    const r = applyImport(db, parsed, 'Al');
    expect(r).toMatchObject({ imported: 1, skippedInvalid: 1 });
  });
});
