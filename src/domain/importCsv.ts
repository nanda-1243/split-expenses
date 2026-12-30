/**
 * Expense import from CSV (pure: no database). One row per expense:
 *
 *   group,date,description,category,amount,currency,paid_by,split
 *   Goa Trip,2026-12-07,Train tickets,Travel,9080,INR,Asha=9080,Ravi=2270;Asha=2270;…
 *
 * - group: group name ("" = a personal expense). Matched by name, created if missing.
 * - date: YYYY-MM-DD, DD/MM/YYYY or DD-MM-YYYY.
 * - time: optional; 21:30 or 9:30 PM. Not part of duplicate detection: the same row with and without a
 *   time is the same expense.
 * - category: optional; a category name or id. Unknown → guessed from the description.
 * - currency: optional, defaults to the caller's base currency.
 * - paid_by: "Name=amount" pairs separated by ";" (a lone "Name" pays the whole amount).
 * - split: "Name=amount" pairs (exact split), or just names "A;B;C" (split equally).
 * - type: optional; "expense" (default) or "deposit" = money paid_by handed to the one person in split,
 *   or "discount" = money paid_by got back on bills, shared by split (amounts stay positive).
 *
 * Amounts must add up exactly (to the paisa) or the row is reported, never guessed.
 */
import { parseClock } from './clock';
import { parseAmountToMinor, type CurrencyCode } from './money';

/** RFC 4180 reader: quoted fields, "" escapes, CRLF/LF, a leading BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  // Drop blank lines; undo the formula-injection guard our own exporter adds ('=…).
  return rows
    .filter((r) => r.some((f) => f.trim() !== ''))
    .map((r) => r.map((f) => (/^'[=+\-@]/.test(f) ? f.slice(1) : f)));
}

export interface ImportShare {
  name: string;
  /** Minor units; null in an equal split (names only). */
  amountMinor: number | null;
}

export interface ImportRow {
  line: number; // 1-based line in the file, for messages
  group: string; // '' = personal
  date: string; // YYYY-MM-DD
  time: string | null; // HH:MM
  description: string;
  category: string; // as written ('' when absent)
  amountMinor: number;
  currency: CurrencyCode;
  payers: { name: string; amountMinor: number }[];
  split: ImportShare[];
  splitMode: 'exact' | 'equal';
  type: 'expense' | 'deposit' | 'discount';
}

export interface ImportParse {
  rows: ImportRow[];
  errors: { line: number; message: string }[];
  /** Every distinct person name, in first-seen order. */
  people: string[];
  /** Every distinct non-empty group name, in first-seen order. */
  groups: string[];
}

const REQUIRED = ['date', 'description', 'amount', 'paid_by', 'split'] as const;

export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** Names match whatever their case and spacing: "Ann Marie", "annmarie" and "Ann  Marie" are one person. */
export function personKey(name: string): string {
  return name.toLowerCase().replace(/\s+/g, '');
}

export function parseImportDate(s: string): string | null {
  const t = s.trim();
  let y: number, m: number, d: number;
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (r) [y, m, d] = [+r[1], +r[2], +r[3]];
  else if ((r = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(t))) [d, m, y] = [+r[1], +r[2], +r[3]];
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parseShares(raw: string, currency: CurrencyCode): { shares: ImportShare[] } | { error: string } {
  const parts = raw.split(';').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return { error: 'no names' };
  const shares: ImportShare[] = [];
  for (const p of parts) {
    const m = /^(.*?)\s*[=:]\s*(.+)$/.exec(p);
    const name = normalizeName(m ? m[1] : p);
    if (!name) return { error: `missing name in “${p}”` };
    if (!m) {
      shares.push({ name, amountMinor: null });
      continue;
    }
    const minor = parseAmountToMinor(m[2].replace(/[₹,\s]/g, ''), currency);
    if (minor === null || minor < 0) return { error: `bad amount for ${name}: “${m[2]}”` };
    shares.push({ name, amountMinor: minor });
  }
  const seen = new Set<string>();
  for (const s of shares) {
    const k = personKey(s.name);
    if (seen.has(k)) return { error: `${s.name} is listed twice` };
    seen.add(k);
  }
  return { shares };
}

export function parseImport(text: string, baseCurrency: CurrencyCode): ImportParse {
  const out: ImportParse = { rows: [], errors: [], people: [], groups: [] };
  const table = parseCsv(text);
  if (!table.length) {
    out.errors.push({ line: 1, message: 'The file is empty.' });
    return out;
  }
  const header = table[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  const col = (n: string) => header.indexOf(n);
  const missing = REQUIRED.filter((n) => col(n) < 0);
  if (missing.length) {
    out.errors.push({ line: 1, message: `Missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}. The first line must be the header.` });
    return out;
  }
  const people = new Map<string, string>();
  const groupsSeen = new Map<string, string>();
  const remember = (name: string) => {
    if (!people.has(personKey(name))) people.set(personKey(name), name);
  };

  table.slice(1).forEach((cells, i) => {
    const line = i + 2;
    const get = (n: string) => (col(n) >= 0 ? (cells[col(n)] ?? '').trim() : '');
    const fail = (message: string) => out.errors.push({ line, message });

    const date = parseImportDate(get('date'));
    if (!date) return fail(`date “${get('date')}” isn't a valid date (use YYYY-MM-DD or DD/MM/YYYY)`);
    const time = get('time') ? parseClock(get('time')) : null;
    if (get('time') && !time) return fail(`time “${get('time')}” isn't a time (use 21:30 or 9:30 PM)`);
    const description = get('description');
    if (!description) return fail('description is empty');
    const currency = (get('currency') || baseCurrency).toUpperCase() as CurrencyCode;
    const amountMinor = parseAmountToMinor(get('amount').replace(/[₹,\s]/g, ''), currency);
    if (amountMinor === null || amountMinor <= 0) return fail(`amount “${get('amount')}” isn't a positive number`);

    const paid = parseShares(get('paid_by'), currency);
    if ('error' in paid) return fail(`paid_by: ${paid.error}`);
    const payers = paid.shares.length === 1 && paid.shares[0].amountMinor === null ? [{ name: paid.shares[0].name, amountMinor }] : paid.shares;
    if (payers.some((p) => p.amountMinor === null)) return fail('paid_by: give an amount for every payer when there are several');
    const paidSum = payers.reduce((a, p) => a + (p.amountMinor as number), 0);
    if (paidSum !== amountMinor) return fail(`paid_by adds up to ${paidSum / 100}, not ${amountMinor / 100}`);

    const split = parseShares(get('split'), currency);
    if ('error' in split) return fail(`split: ${split.error}`);
    const withAmounts = split.shares.filter((s) => s.amountMinor !== null).length;
    if (withAmounts !== 0 && withAmounts !== split.shares.length) return fail('split: give an amount for everyone, or for no one (equal split)');
    const splitMode = withAmounts ? 'exact' : 'equal';
    if (splitMode === 'exact') {
      const splitSum = split.shares.reduce((a, s) => a + (s.amountMinor as number), 0);
      if (splitSum !== amountMinor) return fail(`split adds up to ${splitSum / 100}, not ${amountMinor / 100}`);
    }

    const group = normalizeName(get('group'));
    const type = get('type').toLowerCase() || 'expense';
    if (type !== 'expense' && type !== 'deposit' && type !== 'discount') return fail(`type “${get('type')}” should be expense, deposit or discount`);
    if (type === 'deposit') {
      if (!group) return fail('a deposit needs a group');
      if (payers.length !== 1 || split.shares.length !== 1) return fail('a deposit goes from one person (paid_by) to one person (split)');
      if (personKey(payers[0].name) === personKey(split.shares[0].name)) return fail('a deposit needs two different people');
    }
    if (group && !groupsSeen.has(group.toLowerCase())) groupsSeen.set(group.toLowerCase(), group);
    payers.forEach((p) => remember(p.name));
    split.shares.forEach((s) => remember(s.name));
    out.rows.push({
      line,
      group,
      date,
      time,
      description,
      category: get('category'),
      amountMinor,
      currency,
      payers: payers as { name: string; amountMinor: number }[],
      split: split.shares,
      splitMode,
      type,
    });
  });
  out.people = [...people.values()];
  out.groups = [...groupsSeen.values()];
  return out;
}

/**
 * Identity of an expense for duplicate detection: same group, date, description, amount,
 * currency, payers and split → the same expense, whatever order names were written in.
 */
export function expenseKey(e: {
  group: string;
  date: string;
  description: string;
  amountMinor: number;
  currency: string;
  payers: { name: string; amountMinor: number }[];
  split: { name: string; amountMinor: number | null }[];
}): string {
  const pairs = (xs: { name: string; amountMinor: number | null }[]) =>
    xs
      .map((x) => `${personKey(x.name)}=${x.amountMinor ?? '*'}`)
      .sort()
      .join(';');
  return [normalizeName(e.group).toLowerCase(), e.date, normalizeName(e.description).toLowerCase(), e.amountMinor, e.currency, pairs(e.payers), pairs(e.split)].join('|');
}
