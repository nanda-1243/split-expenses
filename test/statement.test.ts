import { describe, expect, it } from 'vitest';
import { categoryMonthMatrix, myGroupNets, periodSummary, statementExpenses, statementSettlements } from '../src/db/queries/analytics';
import { dashboard } from '../src/db/repo/ledger';
import { deleteExpense } from '../src/db/repo/expenses';
import { saveExpense } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers } from '../src/db/repo/groups';
import { saveIncome } from '../src/db/repo/incomes';
import { recordSettlement } from '../src/db/repo/settlements';
import { loadStatement, statementFileName } from '../src/features/reports/statementData';
import { escapeHtml, statementHtml, type StatementData } from '../src/features/reports/statementHtml';
import { makeDb, mulberry32 } from './helpers';

describe('escapeHtml', () => {
  it('escapes every HTML-significant character', () => {
    expect(escapeHtml(`<script>alert("x")</script> & 'y' \`z\``)).toBe('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39; &#96;z&#96;');
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(42)).toBe('42');
  });
});

function seedLedger() {
  const { db, me } = makeDb();
  const gid = createGroup(db, { name: 'Goa <Trip> & "friends"', type: 'trip', newMembers: [{ displayName: 'Asha' }, { displayName: 'Ravi' }] });
  const [asha, ravi] = listGroupMembers(db, gid)
    .filter((m) => m.id !== me)
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
    .map((m) => m.id);
  const ok = <T,>(r: { ok: boolean; value?: T; error?: unknown }) => {
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    return r.value as T;
  };
  // Villa 9000: I paid 6000, Asha 3000; equal 3000 each.
  ok(saveExpense(db, { groupId: gid, description: 'Villa stay', categoryId: 'cat_travel', currency: 'INR', amountMinor: 900000, spentOn: '2026-12-02', payers: [{ personId: me, amountMinor: 600000 }, { personId: asha, amountMinor: 300000 }], splitType: 'equal', splitInputs: [{ personId: me }, { personId: asha }, { personId: ravi }] }));
  // Dinner 1500 paid by Ravi, 2:1 shares me:Ravi → me 1000.
  ok(saveExpense(db, { groupId: gid, description: 'Dinner <b>', categoryId: 'cat_food', currency: 'INR', amountMinor: 150000, spentOn: '2026-12-03', payers: [{ personId: ravi, amountMinor: 150000 }], splitType: 'shares', splitInputs: [{ personId: me, value: 2 }, { personId: ravi, value: 1 }] }));
  // Asha's taxi I'm not part of: must not appear.
  ok(saveExpense(db, { groupId: gid, description: 'Asha taxi', categoryId: 'cat_transport', currency: 'INR', amountMinor: 50000, spentOn: '2026-12-04', payers: [{ personId: asha, amountMinor: 50000 }], splitType: 'equal', splitInputs: [{ personId: asha }] }));
  // Personal coffee.
  ok(saveExpense(db, { groupId: null, description: 'Coffee', categoryId: 'cat_food', currency: 'INR', amountMinor: 25000, spentOn: '2026-12-05', payers: [{ personId: me, amountMinor: 25000 }], splitType: 'equal', splitInputs: [{ personId: me }] }));
  // Outside the period.
  ok(saveExpense(db, { groupId: null, description: 'November lunch', categoryId: 'cat_food', currency: 'INR', amountMinor: 10000, spentOn: '2026-11-30', payers: [{ personId: me, amountMinor: 10000 }], splitType: 'equal', splitInputs: [{ personId: me }] }));
  recordSettlement(db, { groupId: gid, fromPersonId: ravi, toPersonId: me, amountMinor: 200000, currency: 'INR', method: 'upi', settledOn: '2026-12-06' });
  saveIncome(db, { description: 'Salary', categoryId: 'inc_salary', amountMinor: 8500000, currency: 'INR', receivedOn: '2026-12-01' });
  return { db, me, gid };
}

const DEC = { from: '2026-12-01', to: '2026-12-31' };

describe('statement data', () => {
  it('lists only my expenses in the period, with my share and what I paid', () => {
    const { db, me } = seedLedger();
    const rows = statementExpenses(db, me, DEC);
    expect(rows.map((r) => [r.description, r.my_share, r.i_paid])).toEqual([
      ['Villa stay', 300000, 600000],
      ['Dinner <b>', 100000, 0],
      ['Coffee', 25000, 25000],
    ]);
    expect(statementSettlements(db, me, DEC)).toMatchObject([{ from_name: 'Ravi', from_me: 0, amount_minor: 200000, method: 'upi' }]);
  });

  it('totals reconcile: true spending = Σ my share, net = income − spending', () => {
    const { db, me } = seedLedger();
    const s = loadStatement(db, me, DEC, 'December 2026', '2026-12-17');
    expect(s.totals.trueSpending).toBe(425000);
    expect(s.totals.trueSpending).toBe(s.expenses.reduce((a, x) => a + x.myShare, 0));
    expect(s.totals.personal + s.totals.shared).toBe(s.totals.trueSpending);
    expect(s.categories.reduce((a, c) => a + c.total, 0)).toBe(s.totals.trueSpending);
    expect(s.totals.income).toBe(8500000);
    expect(s.totals.net).toBe(8500000 - 425000);
    // Cash out = paid 6000 + 250 − received 2000.
    expect(s.totals.cashOut).toBe(600000 + 25000 - 200000);
    expect(s.totals.settlementsIn).toBe(200000);
    // Group balance today: Asha owes 0 net to me? I paid 6000, share 4000 (villa 3000 + dinner 1000), received 2000 → +0.
    expect(s.groups).toEqual([{ name: 'Goa <Trip> & "friends"', currency: 'INR', netMinor: 0 }]);
  });

  it('renders self-contained, escaped HTML with every section', () => {
    const { db, me } = seedLedger();
    const html = statementHtml(loadStatement(db, me, DEC, 'December 2026', '2026-12-17'));
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    for (const section of ['By category', 'Group balances today', 'Expenses', 'Settle-ups', 'Made with Hisaab: free, private']) expect(html).toContain(section);
    expect(html).toContain('Dinner &lt;b&gt;');
    expect(html).toContain('Goa &lt;Trip&gt; &amp; &quot;friends&quot;');
    expect(html).not.toContain('Dinner <b>');
    expect(html).not.toMatch(/<script|<img|<link|src=|https?:\/\//i);
    expect(html).toContain('₹4,250.00');
    expect(html).toContain('Ravi paid you');
    expect(html).not.toContain('Asha taxi');
    expect(html).not.toContain('November lunch');
  });

  it('empty periods render placeholders instead of empty tables', () => {
    const empty: StatementData = {
      name: 'Me',
      periodLabel: 'Jan 2026',
      from: '2026-01-01',
      to: '2026-01-31',
      currency: 'INR',
      generatedOn: '2026-12-17',
      totals: { trueSpending: 0, personal: 0, shared: 0, cashOut: 0, income: 0, net: 0, settlementsIn: 0, settlementsOut: 0 },
      categories: [],
      groups: [],
      expenses: [],
      settlements: [],
    };
    const html = statementHtml(empty);
    expect(html).toContain('No spending in this period.');
    expect(html).toContain('No expenses in this period.');
    expect(html).toContain('No settle-ups in this period.');
  });

  it('file names', () => {
    expect(statementFileName(DEC, 'pdf')).toBe('hisaab-statement-2026-12.pdf');
    expect(statementFileName({ from: '2024-02-01', to: '2024-02-29' }, 'html')).toBe('hisaab-statement-2024-02.html');
    expect(statementFileName({ from: '2026-12-01', to: '2026-12-17' }, 'pdf')).toBe('hisaab-statement-2026-12-01_2026-12-17.pdf');
  });

  it('category × month matrix carries display fields', () => {
    const { db, me } = seedLedger();
    const m = categoryMonthMatrix(db, me, { from: '2026-11-01', to: '2026-12-31' });
    expect(m.map((r) => [r.ym, r.category_id, r.total])).toEqual([
      ['2026-11', 'cat_food', 10000],
      ['2026-12', 'cat_travel', 300000],
      ['2026-12', 'cat_food', 125000],
    ]);
    expect(m[0]).toMatchObject({ name: 'Food & Dining', icon: '🍽️' });
  });
});

describe('fast queries agree with the reference implementations', () => {
  it('myGroupNets equals dashboard().myNetByGroup on random ledgers (multi-payer, settlements, deletes, 2 currencies)', () => {
    for (let seedN = 1; seedN <= 25; seedN++) {
      const rnd = mulberry32(seedN);
      const { db, me } = makeDb();
      const gids = [0, 1, 2].map((i) =>
        createGroup(db, { name: `G${i}`, type: 'trip', defaultCurrency: i === 2 ? 'USD' : 'INR', newMembers: [{ displayName: 'A' }, { displayName: 'B' }, { displayName: 'C' }] }),
      );
      const ids: string[] = [];
      for (let k = 0; k < 30; k++) {
        const gid = gids[Math.floor(rnd() * gids.length)];
        const members = listGroupMembers(db, gid).map((m) => m.id);
        const amount = 100 + Math.floor(rnd() * 100000);
        const p1 = members[Math.floor(rnd() * members.length)];
        const p2 = members[Math.floor(rnd() * members.length)];
        const payers = p1 === p2 || rnd() < 0.5 ? [{ personId: p1, amountMinor: amount }] : [{ personId: p1, amountMinor: Math.floor(amount / 3) }, { personId: p2, amountMinor: amount - Math.floor(amount / 3) }];
        const split = members.filter(() => rnd() < 0.7);
        const r = saveExpense(db, { groupId: gid, description: `E${k}`, categoryId: 'cat_food', currency: rnd() < 0.2 ? 'USD' : 'INR', amountMinor: amount, spentOn: '2026-12-01', payers, splitType: 'equal', splitInputs: (split.length ? split : [p1]).map((personId) => ({ personId })) });
        if (r.ok) ids.push(r.value.id);
        if (rnd() < 0.2 && members.length > 1) {
          const [a, b] = [members[0], members[1 + Math.floor(rnd() * (members.length - 1))]];
          const flip = rnd() < 0.5;
          recordSettlement(db, { groupId: gid, fromPersonId: flip ? a : b, toPersonId: flip ? b : a, amountMinor: 1 + Math.floor(rnd() * 5000), currency: 'INR', method: 'cash', settledOn: '2026-12-02' });
        }
      }
      for (const id of ids) if (rnd() < 0.15) deleteExpense(db, id);

      const expected = new Map<string, number>();
      for (const [gid, byCur] of dashboard(db, me).myNetByGroup) for (const [cur, v] of byCur) expected.set(`${gid}|${cur}`, v);
      const actual = new Map<string, number>();
      for (const g of myGroupNets(db, me)) if (g.net_minor !== 0) actual.set(`${g.group_id}|${g.currency}`, g.net_minor);
      expect(actual).toEqual(expected);
    }
  });

  it('periodSummary invariants hold on the statement ledger', () => {
    const { db, me } = seedLedger();
    const p = periodSummary(db, me, { from: '2026-11-01', to: '2026-12-31' });
    expect(p.personal_share + p.shared_share).toBe(p.my_share);
    expect(p.cash_outflow).toBe(p.i_paid + p.settlements_sent - p.settlements_recv);
    expect(p).toMatchObject({ my_share: 435000, i_paid: 635000, settlements_recv: 200000, expense_count: 4 });
  });
});
