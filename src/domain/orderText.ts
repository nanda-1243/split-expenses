/**
 * Text shared to Hisaab from another app (Android share sheet): an order confirmation email
 * (Swiggy, Zomato, Amazon…), a bank/UPI SMS, a receipt or a payment-app screen. Pure function:
 * no database, no network.
 *
 * Order:
 *  1. Text that looks like a bank/UPI message goes through the SMS parser (domain/sms.ts).
 *  2. Otherwise order/receipt heuristics: the amount comes from the strongest "total" label
 *     (Grand Total > Order Total > Amount Paid …), never from item prices, MRP, discounts,
 *     delivery fees or savings lines; the merchant from a known brand or a "From:" header.
 *  3. If that finds nothing, the SMS parser is tried anyway (e.g. "Paid ₹250 to Ravi").
 * Cancelled orders and promotions return null. "Refund of ₹… initiated" is a credit.
 */
import { parseAmountToMinor } from './money';
import { parseSmsDetailed, stableHash } from './sms';

export type SharedKind = 'order' | 'payment' | 'receipt';

export interface SharedTxn {
  direction: 'debit' | 'credit';
  amountMinor: number;
  currency: 'INR';
  merchant: string | null;
  /** YYYY-MM-DD, never in the future (clamped to today). */
  occurredOn: string;
  /** Order id / booking id / UPI ref. */
  reference: string | null;
  account: string | null;
  kind: SharedKind;
  rawText: string;
  /** Stable key so sharing the same thing twice never creates two drafts. */
  dedupeKey: string;
}

// ---- merchants ----------------------------------------------------------------

/** Display name and a pattern; more specific brands first (Instamart before Swiggy). */
const BRANDS: [string, RegExp][] = [
  ['Swiggy Instamart', /\binstamart\b/i],
  ['Swiggy', /\bswiggy\b/i],
  ['Zomato', /\bzomato\b/i],
  ['Zepto', /\bzepto\b/i],
  ['Blinkit', /\bblinkit\b|\bgrofers\b/i],
  ['BigBasket', /\bbig\s?basket\b|\bbbnow\b/i],
  ['JioMart', /\bjio\s?mart\b/i],
  ['Dunzo', /\bdunzo\b/i],
  ['Amazon', /\bamazon(?:\.in)?\b/i],
  ['Flipkart', /\bflipkart\b/i],
  ['Myntra', /\bmyntra\b/i],
  ['Ajio', /\bajio\b/i],
  ['Meesho', /\bmeesho\b/i],
  ['Nykaa', /\bnykaa\b/i],
  ['Tata CLiQ', /\btata\s?cliq\b/i],
  ['Tata 1mg', /\b1mg\b/i],
  ['PharmEasy', /\bpharmeasy\b/i],
  ['Netmeds', /\bnetmeds\b/i],
  ['Lenskart', /\blenskart\b/i],
  ['Croma', /\bcroma\b/i],
  ['Reliance Digital', /\breliance\s+digital\b/i],
  ['Licious', /\blicious\b/i],
  ['FreshToHome', /\bfresh\s?to\s?home\b/i],
  ["Domino's", /\bdomino'?s\b/i],
  ["McDonald's", /\bmcdonald'?s\b/i],
  ['KFC', /\bkfc\b/i],
  ['Pizza Hut', /\bpizza\s?hut\b/i],
  ['Starbucks', /\bstarbucks\b/i],
  ['Uber', /\buber\b/i],
  ['Ola', /\bola\s?(?:cabs?|money|electric)?\b(?=.*\b(?:ride|trip|cab|auto|bike)\b)/i],
  ['Rapido', /\brapido\b/i],
  ['BookMyShow', /\bbook\s?my\s?show\b/i],
  ['MakeMyTrip', /\bmake\s?my\s?trip\b/i],
  ['Goibibo', /\bgoibibo\b/i],
  ['Cleartrip', /\bcleartrip\b/i],
  ['redBus', /\bred\s?bus\b/i],
  ['IRCTC', /\birctc\b/i],
  ['Urban Company', /\burban\s?(?:company|clap)\b/i],
];

function brandIn(text: string): string | null {
  for (const [name, re] of BRANDS) if (re.test(text)) return name;
  return null;
}

/** "From: Acme Stores <orders@acme.in>" → "Acme Stores". */
function fromHeader(text: string): string | null {
  const m = /^\s*from:\s*"?([^"<\n]{2,60}?)"?\s*(?:<[^>\n]*>)?\s*$/im.exec(text);
  if (!m) return null;
  const name = m[1].trim().replace(/\s+(?:orders?|no-?reply|support|team)$/i, '');
  return name && !/@/.test(name) ? name : null;
}

// ---- amounts -------------------------------------------------------------------

const MONEY = String.raw`(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)(?:\s*\/-)?`;
const MONEY_RE = new RegExp(MONEY, 'i');
const BARE_NUMBER_RE = /(?:^|[\s:])([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*$/;

/** Total labels, strongest first. Each is matched as a whole phrase at the start of a clause. */
const TOTAL_LABELS: RegExp[] = [
  /\bgrand\s+total\b/i,
  /\b(?:order|bill|invoice)\s+total\b/i,
  /\b(?:total\s+(?:amount\s+)?paid|amount\s+paid|paid\s+amount|you\s+paid)\b/i,
  /\b(?:net\s+(?:payable|amount)|total\s+payable|amount\s+payable|to\s+pay)\b/i,
  /\bpaid\s+(?:via|using|by|with)\b/i,
  /\b(?:total\s+amount|amount\s+charged|charged)\b/i,
  /\btotal\b/i,
];

/** Lines that carry money but are not what you paid. */
const IGNORE_LINE_RE =
  /\b(?:sub\s*-?\s*total|item\s+total|items?\s+total|mrp|you\s+saved|saving|savings|discount|coupon|promo|offer|cashback|delivery\s+(?:fee|charges?)|packag(?:ing|e)\s+(?:fee|charges?)|platform\s+fee|convenience\s+fee|handling\s+(?:fee|charges?)|tips?\b|taxes|gst|cgst|sgst|igst|rounding|wallet\s+balance|balance)\b/i;

function moneyOn(line: string): number | null {
  const m = MONEY_RE.exec(line);
  if (m) return parseAmountToMinor(m[1].replace(/,/g, ''), 'INR');
  return null;
}

/** The amount for the strongest total label; the value may sit on the label's line or the next. */
function totalAmount(lines: string[]): number | null {
  for (const label of TOTAL_LABELS) {
    let found: number | null = null;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const idx = line.search(label);
      if (idx < 0) continue;
      const rest = line.slice(idx);
      // A generic "Total" must not be part of an ignored phrase ("Item Total", "Total savings").
      if (IGNORE_LINE_RE.test(rest.split(/[:₹]|rs\.?|inr/i)[0] ?? '')) continue;
      if (IGNORE_LINE_RE.test(line) && !/\b(?:grand|order|bill)\s+total\b|\bpaid\b/i.test(line)) continue;
      let v = moneyOn(rest);
      if (v === null) {
        const bare = BARE_NUMBER_RE.exec(rest);
        if (bare) v = parseAmountToMinor(bare[1].replace(/,/g, ''), 'INR');
      }
      if (v === null && i + 1 < lines.length && !TOTAL_LABELS.some((l) => l.test(lines[i + 1]))) {
        v = moneyOn(lines[i + 1]) ?? (/^\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?\s*$/.test(lines[i + 1]) ? parseAmountToMinor(lines[i + 1].trim().replace(/,/g, ''), 'INR') : null);
      }
      if (v !== null && v > 0) found = v; // the last occurrence wins (summaries come last)
    }
    if (found !== null) return found;
  }
  return null;
}

// ---- dates ---------------------------------------------------------------------

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

function ymd(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function monthOf(name: string): number | undefined {
  const n = name.toLowerCase();
  return MONTHS[n.slice(0, 4)] ?? MONTHS[n.slice(0, 3)];
}

function parseDateIn(s: string): string | null {
  let m = /\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})[\s,-]+(\d{2,4})\b/.exec(s);
  if (m) {
    const mon = monthOf(m[2]);
    const r = mon ? ymd(+m[3], mon, +m[1]) : null;
    if (r) return r;
  }
  m = /\b([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/.exec(s);
  if (m) {
    const mon = monthOf(m[1]);
    const r = mon ? ymd(+m[3], mon, +m[2]) : null;
    if (r) return r;
  }
  m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(s);
  if (m) {
    const r = ymd(+m[1], +m[2], +m[3]);
    if (r) return r;
  }
  m = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/.exec(s);
  if (m) {
    const r = ymd(+m[3], +m[2], +m[1]); // Indian dd/mm
    if (r) return r;
  }
  return null;
}

const DATE_LABEL_RE = /\b(?:ordered\s+on|order\s+(?:date|placed\s+on)|placed\s+on|delivered\s+on|booked\s+on|booking\s+date|invoice\s+date|bill\s+date|transaction\s+date|date)\b[:\s-]*(.{0,40})/i;

function orderDate(text: string, today: string): string {
  const header = /^\s*date:\s*(.+)$/im.exec(text);
  const labelled = DATE_LABEL_RE.exec(text);
  // Labelled order date, else the email's Date header, else the first date anywhere (receipts).
  const d = (labelled && parseDateIn(labelled[1])) ?? (header && parseDateIn(header[1])) ?? parseDateIn(text);
  return d && d <= today ? d : today;
}

// ---- references ----------------------------------------------------------------

const ORDER_ID_RE = /\b(?:order|booking|invoice|bill)\s*(?:id|no\.?|number|#)\s*[:#.-]?\s*#?\s*([A-Z0-9][A-Z0-9-]{3,40})\b|\border\s+#\s*([A-Z0-9][A-Z0-9-]{3,40})\b|\bPNR\s*(?:no\.?|number)?\s*[:#-]?\s*([0-9]{10})\b/i;

function orderId(text: string): string | null {
  const m = ORDER_ID_RE.exec(text);
  const v = m ? (m[1] ?? m[2] ?? m[3]) : null;
  return v && /\d/.test(v) ? v.toUpperCase() : null;
}

// ---- classification ------------------------------------------------------------

const BANK_TEXT_RE = /\b(?:a\/c|acct|account|upi\s*ref|ref\s*no|rrn|debited|credited|vpa|imps|neft|avl\.?\s*bal)\b/i;
const CANCELLED_RE = /\b(?:order\s+(?:has\s+been\s+|was\s+|is\s+)?cancell?ed|cancellation\s+(?:is\s+)?(?:confirmed|successful)|has\s+been\s+cancell?ed)\b/i;
const REFUND_RE = new RegExp(String.raw`\brefund(?:\s+of)?(?:\s+amount)?\s*(?:of\s*)?[:\-]?\s*${MONEY}|${MONEY}\s*(?:has\s+been\s+|will\s+be\s+|is\s+)?refunded\b|\b${MONEY}\s+refund\b`, 'i');
const FAILED_RE = /\b(?:payment\s+(?:has\s+)?failed|transaction\s+failed|declined|payment\s+pending)\b/i;
const ORDERISH_RE = /\b(?:order|orders|delivered|delivery|invoice|receipt|bill|booking|booked|purchase|thank\s+you\s+for\s+(?:shopping|ordering|your\s+order))\b/i;

function fromSms(text: string, today: string): SharedTxn | null {
  const r = parseSmsDetailed(text);
  if (!r.ok) return null;
  const t = r.txn;
  return {
    direction: t.direction,
    amountMinor: t.amountMinor,
    currency: 'INR',
    merchant: t.merchant,
    occurredOn: t.occurredOn && t.occurredOn <= today ? t.occurredOn : today,
    reference: t.reference,
    account: t.account,
    kind: 'payment',
    rawText: t.rawText,
    dedupeKey: t.dedupeKey, // same "ref:…" key as the SMS inbox, so the two never duplicate
  };
}

/** Parse shared text; null when it is not a completed purchase, payment or refund. */
export function parseSharedText(text: string, subject: string | null | undefined, today: string): SharedTxn | null {
  const body = (text ?? '').replace(/\r/g, '').trim();
  if (!body) return null;
  const full = subject && !body.includes(subject) ? `${subject}\n${body}` : body;

  if (BANK_TEXT_RE.test(full)) {
    const sms = fromSms(body, today);
    if (sms) return sms;
  }
  if (FAILED_RE.test(full)) return null;

  const merchant = brandIn(subject ?? '') ?? brandIn(full) ?? fromHeader(full);
  const ref = orderId(full);
  const occurredOn = orderDate(full, today);
  const keyBase = (merchant ?? 'unknown').toLowerCase().replace(/[^a-z0-9]+/g, '');

  const refund = REFUND_RE.exec(full);
  if (refund) {
    const raw = refund[1] ?? refund[2] ?? refund[3];
    const amountMinor = raw ? parseAmountToMinor(raw.replace(/,/g, ''), 'INR') : null;
    if (amountMinor && amountMinor > 0) {
      return {
        direction: 'credit',
        amountMinor,
        currency: 'INR',
        merchant,
        occurredOn,
        reference: ref,
        account: null,
        kind: 'order',
        rawText: body,
        dedupeKey: ref ? `share:${keyBase}:${ref}:refund` : `share:h:${stableHash(`refund|${full.toLowerCase()}|${amountMinor}`)}`,
      };
    }
  }
  if (CANCELLED_RE.test(full)) return null;

  const lines = full.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const amountMinor = totalAmount(lines);
  if (amountMinor !== null && (merchant || ref || ORDERISH_RE.test(full) || /\bpaid\b/i.test(full))) {
    const kind: SharedKind = merchant && (ref || ORDERISH_RE.test(full)) ? 'order' : ref ? 'order' : 'receipt';
    return {
      direction: 'debit',
      amountMinor,
      currency: 'INR',
      merchant,
      occurredOn,
      reference: ref,
      account: null,
      kind,
      rawText: body,
      dedupeKey: ref ? `share:${keyBase}:${ref}` : `share:h:${stableHash(`${full.toLowerCase().replace(/\s+/g, ' ')}|${amountMinor}|${occurredOn}`)}`,
    };
  }

  // Short payment texts ("Paid ₹250 to Ravi"): give the SMS parser a chance.
  return fromSms(body, today);
}
