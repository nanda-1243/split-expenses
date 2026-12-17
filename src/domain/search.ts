/**
 * Natural-language expense search, parsed fully on-device:
 *
 *   "paid by asha last month"   payer = Asha, date = previous calendar month
 *   "food > 500"                category = Food & Dining, amount ≥ ₹500.01
 *   "uber under 2k this week"   text "uber", amount < ₹2,000, Mon–today
 *   "in november rent"          category Rent, 1–30 Nov (most recent past Nov)
 *
 * Anything not recognised as a filter stays as free text (each word must
 * match description / merchant / notes / group name). Parsing is pure and
 * deterministic given `today`.
 */
import { addDays, endOfMonth, endOfYear, format, parseISO, startOfMonth, startOfWeek, startOfYear, subDays, subMonths, subWeeks, subYears } from 'date-fns';
import { formatMoney, parseAmountToMinor } from './money';

export interface SearchContext {
  today: string; // YYYY-MM-DD
  people: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  /** My person id: "paid by me / I / you". */
  selfId?: string;
  currency?: string; // for amount parsing + chip labels (default INR)
}

export interface ParsedSearch {
  text: string;
  payerIds: string[];
  categoryIds: string[];
  from: string | null;
  to: string | null;
  minMinor: number | null; // inclusive
  maxMinor: number | null; // inclusive
  chips: string[];
}

export const EMPTY_SEARCH: ParsedSearch = { text: '', payerIds: [], categoryIds: [], from: null, to: null, minMinor: null, maxMinor: null, chips: [] };

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_ABBR = MONTHS.map((m) => m.slice(0, 3));
/** Bare month names that are also common words need "in" before them. */
const AMBIGUOUS_MONTHS = new Set(['may', 'march']);
const SELF_WORDS = new Set(['me', 'i', 'you', 'myself', 'self']);
const STOPWORDS = new Set(['show', 'all', 'my', 'expenses', 'expense', 'spends', 'spending', 'spent', 'on', 'for', 'in', 'at', 'the', 'of', 'with', 'and', 'from', 'during', 'paid', 'by']);
const GT_WORDS = new Set(['>', 'over', 'above']);
const GTE_WORDS = new Set(['>=']);
const LT_WORDS = new Set(['<', 'under', 'below']);
const LTE_WORDS = new Set(['<=']);

const fmtDate = (d: Date) => format(d, 'yyyy-MM-dd');
const stem = (w: string) => (w.length > 3 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

function monthIndex(w: string): number {
  const i = MONTHS.indexOf(w);
  if (i >= 0) return i;
  if (w.length >= 3) {
    const j = MONTH_ABBR.indexOf(w.slice(0, 3));
    if (j >= 0 && (MONTHS[j].startsWith(w) || w === 'sept')) return j;
  }
  return -1;
}

/** "2k" -> 2000, "1.5k" -> 1500, "₹1,200" -> 1200, "1l"/"1lakh" -> 100000. Returns minor units. */
function parseAmountWord(w: string | undefined, currency: string): number | null {
  if (!w) return null;
  const m = /^₹?([\d,]*\.?\d+)(k|l|lakh|lakhs)?$/.exec(w.toLowerCase());
  if (!m) return null;
  const base = parseAmountToMinor(m[1], currency);
  if (base === null) return null;
  const mult = m[2] === 'k' ? 1000 : m[2] ? 100000 : 1;
  const v = base * mult;
  return Number.isSafeInteger(v) ? v : null;
}

interface Token {
  raw: string;
  low: string;
}

export function parseSearchQuery(input: string, ctx: SearchContext): ParsedSearch {
  const currency = ctx.currency ?? 'INR';
  const today = parseISO(ctx.today);
  const out: ParsedSearch = { ...EMPTY_SEARCH, payerIds: [], categoryIds: [], chips: [] };
  const spaced = input.replace(/(>=|<=|>|<)/g, ' $1 ').replace(/["“”]/g, ' ');
  const toks: Token[] = spaced
    .split(/\s+/)
    .filter(Boolean)
    .map((raw) => ({ raw, low: raw.toLowerCase().replace(/[,.;!?]+$/, '') || raw.toLowerCase() }));
  const used = new Array<boolean>(toks.length).fill(false);
  const take = (i: number, n: number) => {
    for (let k = i; k < i + n; k++) used[k] = true;
  };
  const low = (i: number) => (i < toks.length && !used[i] ? toks[i].low : undefined);

  const setRange = (from: Date, to: Date, chip: string) => {
    const t = to > today ? today : to;
    out.from = fmtDate(from);
    out.to = fmtDate(t < from ? from : t);
    out.chips.push(chip);
  };
  const addPayer = (id: string, label: string) => {
    if (!out.payerIds.includes(id)) {
      out.payerIds.push(id);
      out.chips.push(`Paid by ${label}`);
    }
  };
  const money = (minor: number) => formatMoney(minor, currency).replace(/\.00$/, '');

  // Sorted category phrases, longest first, so "bills & utilities" beats "bills".
  const catPhrases: { words: string[]; id: string; name: string }[] = [];
  for (const c of ctx.categories) {
    const words = c.name.toLowerCase().split(/[\s/]+/).filter((w) => w && w !== '&' && w !== 'and');
    catPhrases.push({ words: words.map(stem), id: c.id, name: c.name });
    for (const w of words) if (w.length >= 3) catPhrases.push({ words: [stem(w)], id: c.id, name: c.name });
  }
  catPhrases.sort((a, b) => b.words.length - a.words.length);

  for (let i = 0; i < toks.length; i++) {
    const w = low(i);
    if (w === undefined) continue;
    const w1 = low(i + 1);
    const w2 = low(i + 2);

    // ---- payer: "paid by <name...>"
    if ((w === 'paid' && w1 === 'by') || (w === 'payer' && w1 !== undefined)) {
      const start = w === 'paid' ? i + 2 : i + 1;
      const first = low(start);
      if (first && SELF_WORDS.has(first) && ctx.selfId) {
        take(i, start - i + 1);
        addPayer(ctx.selfId, 'me');
        continue;
      }
      // Longest run of words (≤ 3) whose phrase prefixes a person's name.
      let matched = false;
      for (let n = 3; n >= 1 && !matched; n--) {
        const words = toks.slice(start, start + n);
        if (words.length < n || words.some((_, k) => used[start + k])) continue;
        const phrase = words.map((x) => x.low).join(' ');
        const hits = ctx.people.filter((p) => p.name.toLowerCase().startsWith(phrase) || p.name.toLowerCase().split(/\s+/).some((part) => part.startsWith(phrase)));
        if (hits.length > 0 && phrase.length >= 2) {
          take(i, start - i + n);
          for (const h of hits) addPayer(h.id, h.id === ctx.selfId ? 'me' : h.name);
          matched = true;
        }
      }
      if (matched) continue;
    }

    // ---- relative dates
    if (w === 'today') {
      take(i, 1);
      setRange(today, today, 'Today');
      continue;
    }
    if (w === 'yesterday') {
      take(i, 1);
      const y = subDays(today, 1);
      setRange(y, y, 'Yesterday');
      continue;
    }
    if ((w === 'this' || w === 'last' || w === 'past' || w === 'previous') && w1) {
      const isThis = w === 'this';
      if (w1 === 'month') {
        take(i, 2);
        const base = isThis ? today : subMonths(today, 1);
        setRange(startOfMonth(base), endOfMonth(base), isThis ? 'This month' : 'Last month');
        continue;
      }
      if (w1 === 'week') {
        take(i, 2);
        const base = isThis ? today : subWeeks(today, 1);
        const from = startOfWeek(base, { weekStartsOn: 1 });
        setRange(from, addDays(from, 6), isThis ? 'This week' : 'Last week');
        continue;
      }
      if (w1 === 'year') {
        take(i, 2);
        const base = isThis ? today : subYears(today, 1);
        setRange(startOfYear(base), endOfYear(base), isThis ? 'This year' : 'Last year');
        continue;
      }
      // "last 7 days", "past 30 days"
      const n = w1 ? Number(w1) : NaN;
      if (!isThis && Number.isInteger(n) && n > 0 && n <= 3660 && (w2 === 'days' || w2 === 'day')) {
        take(i, 3);
        setRange(subDays(today, n - 1), today, `Last ${n} days`);
        continue;
      }
    }

    // ---- month names: "in november", "nov 2025", "november"
    {
      const viaIn = w === 'in' && w1 !== undefined && monthIndex(w1) >= 0;
      const mWord = viaIn ? w1! : w;
      const mi = monthIndex(mWord);
      const bareOk = !viaIn && MONTHS.includes(mWord) && !AMBIGUOUS_MONTHS.has(mWord);
      const yearTok = viaIn ? w2 : w1;
      const year = yearTok && /^(19|20)\d{2}$/.test(yearTok) ? Number(yearTok) : null;
      if (mi >= 0 && (viaIn || bareOk || (year !== null && mWord.length >= 3))) {
        let y = year ?? today.getFullYear();
        // Without an explicit year, a month later than now means last year's.
        if (year === null && mi > today.getMonth()) y -= 1;
        const base = new Date(y, mi, 1);
        take(i, (viaIn ? 2 : 1) + (year !== null ? 1 : 0));
        setRange(startOfMonth(base), endOfMonth(base), format(base, 'MMM yyyy'));
        continue;
      }
    }

    // ---- amounts
    {
      let op: 'gt' | 'gte' | 'lt' | 'lte' | null = null;
      let len = 1;
      if (GT_WORDS.has(w)) op = 'gt';
      else if (GTE_WORDS.has(w)) op = 'gte';
      else if (LT_WORDS.has(w)) op = 'lt';
      else if (LTE_WORDS.has(w)) op = 'lte';
      else if ((w === 'more' || w === 'greater') && w1 === 'than') [op, len] = ['gt', 2];
      else if (w === 'less' && w1 === 'than') [op, len] = ['lt', 2];
      else if (w === 'at' && (w1 === 'least' || w1 === 'most')) [op, len] = [w1 === 'least' ? 'gte' : 'lte', 2];
      if (op) {
        const v = parseAmountWord(low(i + len), currency);
        if (v !== null) {
          take(i, len + 1);
          if (op === 'gt') out.minMinor = v + 1;
          if (op === 'gte') out.minMinor = v;
          if (op === 'lt') out.maxMinor = Math.max(0, v - 1);
          if (op === 'lte') out.maxMinor = v;
          out.chips.push(`${op === 'gt' ? '>' : op === 'gte' ? '≥' : op === 'lt' ? '<' : '≤'} ${money(v)}`);
          continue;
        }
      }
      if (w === 'between') {
        const a = parseAmountWord(low(i + 1), currency);
        const and = low(i + 2);
        const b = parseAmountWord(low(i + 3), currency);
        if (a !== null && b !== null && (and === 'and' || and === '-' || and === 'to')) {
          take(i, 4);
          out.minMinor = Math.min(a, b);
          out.maxMinor = Math.max(a, b);
          out.chips.push(`${money(out.minMinor)}–${money(out.maxMinor)}`);
          continue;
        }
      }
    }

    // ---- categories (longest phrase first)
    {
      let hit: (typeof catPhrases)[number] | undefined;
      for (const c of catPhrases) {
        if (c.words.every((cw, k) => {
          const tw = low(i + k);
          return tw !== undefined && stem(tw) === cw;
        })) {
          hit = c;
          break;
        }
      }
      if (hit) {
        take(i, hit.words.length);
        if (!out.categoryIds.includes(hit.id)) {
          out.categoryIds.push(hit.id);
          out.chips.push(hit.name);
        }
        continue;
      }
    }
  }

  const free = toks.filter((t, i) => !used[i] && !STOPWORDS.has(t.low) && /[\p{L}\p{N}]/u.test(t.low)).map((t) => t.raw.replace(/[,.;!?]+$/, ''));
  out.text = free.join(' ');
  if (out.text) out.chips.push(`“${out.text}”`);
  return out;
}

/** True when the parse has no filter at all (show suggestions instead of results). */
export function isEmptySearch(p: ParsedSearch): boolean {
  return !p.text && !p.payerIds.length && !p.categoryIds.length && !p.from && !p.to && p.minMinor === null && p.maxMinor === null;
}
