/**
 * Self-contained HTML for the PDF statement: inline CSS, system fonts, no
 * images or network requests, so it renders identically through expo-print
 * on Android/iOS and in a browser print dialog. Pure: no DB, no RN imports.
 * Every piece of user text goes through escapeHtml.
 */
import { formatMoney } from '../../domain/money';

export interface StatementData {
  /** Whose statement (the user's display name). */
  name: string;
  periodLabel: string;
  from: string;
  to: string;
  currency: string;
  generatedOn: string; // YYYY-MM-DD
  totals: {
    trueSpending: number;
    personal: number;
    shared: number;
    cashOut: number;
    income: number;
    /** income − true spending */
    net: number;
    settlementsIn: number;
    settlementsOut: number;
  };
  categories: { name: string; icon: string; total: number; count: number }[];
  /** Current balance per group (as of today, not the period), in the group's currency. */
  groups: { name: string; currency: string; netMinor: number }[];
  expenses: {
    date: string;
    description: string;
    group: string | null;
    category: string;
    amountMinor: number;
    currency: string;
    myShare: number; // base currency
    iPaid: number; // base currency
  }[];
  settlements: { date: string; from: string; to: string; fromMe: boolean; amountMinor: number; currency: string; method: string; group: string | null }[];
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };

/** Escape text for HTML element content and quoted attribute values. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"'`]/g, (c) => ESCAPES[c]);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function shortDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function statementHtml(s: StatementData): string {
  const m = (v: number, cur = s.currency) => escapeHtml(formatMoney(v, cur));
  const pct = (v: number) => (s.totals.trueSpending > 0 ? `${Math.round((v / s.totals.trueSpending) * 100)}%` : '–');
  const e = escapeHtml;

  const catRows = s.categories.length
    ? s.categories
        .map((c) => `<tr><td>${e(c.icon)} ${e(c.name)}</td><td class="num">${c.count}</td><td class="num">${m(c.total)}</td><td class="num">${pct(c.total)}</td></tr>`)
        .join('')
    : '<tr><td colspan="4" class="muted">No spending in this period.</td></tr>';

  const groupRows = s.groups.length
    ? s.groups
        .map((g) => {
          const label = g.netMinor > 0 ? 'you get back' : g.netMinor < 0 ? 'you owe' : 'settled';
          const cls = g.netMinor > 0 ? 'pos' : g.netMinor < 0 ? 'neg' : 'muted';
          return `<tr><td>${e(g.name)}</td><td class="${cls}">${label}</td><td class="num ${cls}">${g.netMinor === 0 ? '–' : m(Math.abs(g.netMinor), g.currency)}</td></tr>`;
        })
        .join('')
    : '<tr><td colspan="3" class="muted">No groups.</td></tr>';

  const expRows = s.expenses.length
    ? s.expenses
        .map(
          (x) =>
            `<tr><td class="nowrap">${e(shortDate(x.date))}</td><td>${e(x.description)}${x.group ? `<div class="muted small">${e(x.group)}</div>` : ''}</td><td>${e(x.category)}</td>` +
            `<td class="num">${m(x.amountMinor, x.currency)}</td><td class="num">${x.iPaid ? m(x.iPaid) : '–'}</td><td class="num"><b>${x.myShare ? m(x.myShare) : '–'}</b></td></tr>`,
        )
        .join('')
    : '<tr><td colspan="6" class="muted">No expenses in this period.</td></tr>';

  const setRows = s.settlements.length
    ? s.settlements
        .map(
          (x) =>
            `<tr><td class="nowrap">${e(shortDate(x.date))}</td><td>${e(x.fromMe ? `You paid ${x.to}` : `${x.from} paid you`)}${x.group ? `<div class="muted small">${e(x.group)}</div>` : ''}</td><td>${e(x.method)}</td><td class="num ${x.fromMe ? 'neg' : 'pos'}">${m(x.amountMinor, x.currency)}</td></tr>`,
        )
        .join('')
    : '<tr><td colspan="4" class="muted">No settle-ups in this period.</td></tr>';

  const t = s.totals;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(`Hisaab statement · ${s.periodLabel}`)}</title>
<style>
  @page { margin: 16mm 14mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, 'Segoe UI', Roboto, 'Noto Sans', Helvetica, Arial, sans-serif; color: #0f172a; font-size: 11pt; margin: 0; }
  h1 { font-size: 20pt; margin: 0 0 2pt; }
  h2 { font-size: 12pt; margin: 18pt 0 6pt; text-transform: uppercase; letter-spacing: .06em; color: #475569; }
  .muted { color: #64748b; } .small { font-size: 9pt; } .nowrap { white-space: nowrap; }
  .pos { color: #15803d; } .neg { color: #c2410c; }
  .cards { display: flex; flex-wrap: wrap; gap: 8pt; margin-top: 12pt; }
  .card { flex: 1 1 120pt; border: 1px solid #e2e8f0; border-radius: 8pt; padding: 8pt 10pt; }
  .card .v { font-size: 14pt; font-weight: 700; font-variant-numeric: tabular-nums; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; font-size: 9pt; color: #64748b; font-weight: 600; border-bottom: 1px solid #cbd5e1; padding: 4pt; }
  td { padding: 4pt; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  tr { page-break-inside: avoid; }
  footer { margin-top: 18pt; padding-top: 6pt; border-top: 1px solid #e2e8f0; font-size: 9pt; color: #64748b; }
</style></head>
<body>
  <h1>Statement · ${e(s.periodLabel)}</h1>
  <div class="muted">${e(s.name)} · ${e(shortDate(s.from))} – ${e(shortDate(s.to))} · amounts in ${e(s.currency)}</div>

  <div class="cards">
    <div class="card"><div class="muted small">True spending (your share)</div><div class="v">${m(t.trueSpending)}</div><div class="muted small">Personal ${m(t.personal)} · Shared ${m(t.shared)}</div></div>
    <div class="card"><div class="muted small">Cash out (paid + settled)</div><div class="v">${m(t.cashOut)}</div></div>
    <div class="card"><div class="muted small">Income</div><div class="v pos">${m(t.income)}</div></div>
    <div class="card"><div class="muted small">${t.net >= 0 ? 'Kept' : 'Overspent'}</div><div class="v ${t.net >= 0 ? 'pos' : 'neg'}">${m(Math.abs(t.net))}</div></div>
  </div>

  <h2>By category</h2>
  <table><thead><tr><th>Category</th><th class="num">Items</th><th class="num">Your share</th><th class="num">Share</th></tr></thead><tbody>${catRows}</tbody></table>

  <h2>Group balances today</h2>
  <table><thead><tr><th>Group</th><th>Status</th><th class="num">Amount</th></tr></thead><tbody>${groupRows}</tbody></table>

  <h2>Expenses</h2>
  <table><thead><tr><th>Date</th><th>Description</th><th>Category</th><th class="num">Total</th><th class="num">You paid</th><th class="num">Your share</th></tr></thead><tbody>${expRows}</tbody></table>

  <h2>Settle-ups</h2>
  <table><thead><tr><th>Date</th><th>Payment</th><th>Method</th><th class="num">Amount</th></tr></thead><tbody>${setRows}</tbody>
  <tfoot><tr><td colspan="3" class="muted small">Received ${m(t.settlementsIn)} · Paid ${m(t.settlementsOut)}</td><td></td></tr></tfoot></table>

  <footer>Generated ${e(shortDate(s.generatedOn))}. Made with Hisaab: free, private. Computed on your phone; nothing was uploaded to make this.</footer>
</body></html>`;
}
