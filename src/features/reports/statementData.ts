/** Gathers everything a statement shows, from the same queries Insights uses. */
import { eq } from 'drizzle-orm';
import { categoryBreakdown, incomeSummary, myGroupNets, periodSummary, statementExpenses, statementSettlements } from '../../db/queries/analytics';
import { getSetting } from '../../db/repo/common';
import { people } from '../../db/schema';
import type { AppDB } from '../../db/types';
import type { Range } from './range';
import type { StatementData } from './statementHtml';

export function loadStatement(db: AppDB, me: string, r: Range, periodLabel: string, generatedOn: string): StatementData {
  const s = periodSummary(db, me, r);
  const income = incomeSummary(db, r).total;
  const name = db.select({ n: people.displayName }).from(people).where(eq(people.id, me)).get()?.n ?? 'You';

  const base = getSetting(db, 'base_currency') ?? 'INR';
  // Every live group I've taken part in, per currency; zero means settled.
  const groupRows: StatementData['groups'] = myGroupNets(db, me).map((g) => ({ name: g.group_name, currency: g.currency, netMinor: g.net_minor }));
  groupRows.sort((a, b) => Math.abs(b.netMinor) - Math.abs(a.netMinor) || a.name.localeCompare(b.name));

  return {
    name,
    periodLabel,
    from: r.from,
    to: r.to,
    currency: base,
    generatedOn,
    totals: {
      trueSpending: s.my_share,
      personal: s.personal_share,
      shared: s.shared_share,
      cashOut: s.cash_outflow,
      income,
      net: income - s.my_share,
      settlementsIn: s.settlements_recv,
      settlementsOut: s.settlements_sent,
    },
    categories: categoryBreakdown(db, me, r).map((c) => ({ name: c.name, icon: c.icon, total: c.total, count: c.count })),
    groups: groupRows,
    expenses: statementExpenses(db, me, r).map((x) => ({
      date: x.spent_on,
      description: x.description,
      group: x.group_name,
      category: `${x.category_icon} ${x.category}`,
      amountMinor: x.amount_minor,
      currency: x.currency,
      myShare: x.my_share,
      iPaid: x.i_paid,
    })),
    settlements: statementSettlements(db, me, r).map((x) => ({
      date: x.settled_on,
      from: x.from_name,
      to: x.to_name,
      fromMe: x.from_me === 1,
      amountMinor: x.amount_minor,
      currency: x.currency,
      method: x.method,
      group: x.group_name,
    })),
  };
}

/** "hisaab-statement-2026-12.pdf" for a month, "hisaab-statement-2026-10-01_2026-12-17.pdf" otherwise. */
export function statementFileName(r: Range, ext: 'pdf' | 'html'): string {
  const [fy, fm, fd] = r.from.split('-');
  const lastDay = new Date(Date.UTC(Number(r.to.slice(0, 4)), Number(r.to.slice(5, 7)), 0)).getUTCDate();
  const wholeMonth = fd === '01' && r.from.slice(0, 7) === r.to.slice(0, 7) && Number(r.to.slice(8)) === lastDay;
  return `hisaab-statement-${wholeMonth ? `${fy}-${fm}` : `${r.from}_${r.to}`}.${ext}`;
}
