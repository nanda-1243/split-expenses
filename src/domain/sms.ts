/**
 * Indian bank / UPI / card transaction-SMS parser. Pure and on-device: raw
 * SMS text never leaves the phone.
 *
 * Strategy (deliberately rule-based, not ML, so results are explainable):
 *  1. Reject what is not a completed transaction: OTPs, mandates/"will be
 *     debited" notices, bill-due reminders, offers, balance-only alerts.
 *  2. Direction = whichever comes FIRST in the text: a debit verb
 *     (debited/spent/paid/sent/…) or a credit verb (credited/received/…).
 *     "Rs 500 debited …; RAHUL credited" is therefore a debit.
 *  3. Amount = first Rs/INR/₹ amount that is not a balance/limit figure,
 *     falling back to "debited by 150.0" (SBI UPI style, no currency symbol).
 *  4. Merchant, date, reference and account are best-effort extras.
 *
 * Every regex is linear (no nested quantifiers), so a pathological paste
 * cannot hang the UI thread.
 */
import { parseAmountToMinor } from './money';
import { daysInMonth } from './recurring';

export interface ParsedTxn {
  direction: 'debit' | 'credit';
  amountMinor: number;
  currency: 'INR';
  merchant: string | null;
  /** YYYY-MM-DD, or null when the SMS has no recognizable date. */
  occurredOn: string | null;
  /** UPI ref / RRN / txn id. */
  reference: string | null;
  /** Last 4 digits of the account or card. */
  account: string | null;
  bank: string | null;
  rawText: string;
  /** Stable key so the same transaction is never imported twice. */
  dedupeKey: string;
}

export type RejectReason = 'otp' | 'not_a_transaction' | 'no_amount' | 'no_direction' | 'promo_or_reminder';

// ---- rejection -------------------------------------------------------------

const OTP_RE = /\b(?:otp|one[\s-]?time[\s-]?pass(?:word|code)|verification code|auth(?:entication)? code)\b/i;
const COMPLETED_RE = /\b(?:debited|credited|spent|withdrawn|deducted)\b/i;
const NOT_DONE_RE =
  /\bwill be (?:auto[\s-]?)?(?:debited|deducted|charged|credited)\b|\b(?:is|are|was) due\b|\bdue (?:on|by|date)\b|\bmin(?:imum)?\.? (?:amt|amount) due\b|\btotal (?:amt|amount) due\b|\bupcoming\b|\bscheduled (?:for|on)\b|\bhas requested\b|\brequested (?:money|payment|rs|inr)\b|\bcollect request\b|\bpre[\s-]?approved\b|\bcashback (?:of )?up ?to\b|\bwin\b|\beligible\b|\bapply now\b|\blimit (?:has been |is )?(?:increased|enhanced)\b|\bget (?:flat|up ?to)\b|\boffer\b|\bvoucher code\b|\b(?:failed|declined|unsuccessful|pending|cancell?ed)\b|\b(?:payment|money) request\b|\brequest(?:ed|ing)? (?:of |for )?(?:₹|rs\.?|inr)|\bis requesting\b|\bpayment (?:of [^.]{0,30})?(?:has been |is )?received (?:towards|for|on) (?:your )?[^.]{0,30}card\b/i;

// ---- direction -------------------------------------------------------------

const DEBIT_RE =
  /\b(?:debited|debit(?! card)|spent|paid|sent|withdrawn|withdrawal|purchased?|deducted|charged|trf to|transferred to|used (?:for|at)|thank you for using|money sent|dr\.? from a\/?c)\b|\bpayment (?:of|to)\b(?![^.]{0,40}\breceived\b)/i;
const CREDIT_RE = /\b(?:credited|received|deposited|refund(?:ed)?|reversed|reversal|cashback of|money received|(?:paid|sent) you|cr\.? to a\/?c)\b/i;

function direction(text: string): 'debit' | 'credit' | null {
  const d = DEBIT_RE.exec(text);
  const c = CREDIT_RE.exec(text);
  if (!d && !c) return null;
  if (d && (!c || d.index < c.index)) return 'debit';
  return 'credit';
}

// ---- amount ----------------------------------------------------------------

const AMOUNT_RE = /(?:^|[^a-z])(?:rs\.?|inr|₹)\s*:?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi;
const BARE_AMOUNT_RE =
  /\b(?:debited|credited|spent|paid|sent|received|deposited|withdrawn)\s+(?:by|for|with|of|amount)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\b/i;
const BALANCE_BEFORE_RE = /(?:bal(?:ance)?|avl|available|limit|lmt|due|outstanding)[\s.:a-z]{0,12}$/i;

function toMinor(raw: string): number | null {
  const v = parseAmountToMinor(raw.replace(/,/g, ''), 'INR');
  return v !== null && v > 0 ? v : null;
}

function amount(text: string): number | null {
  for (const m of text.matchAll(AMOUNT_RE)) {
    const before = text.slice(Math.max(0, m.index - 24), m.index + 1);
    if (BALANCE_BEFORE_RE.test(before)) continue;
    const v = toMinor(m[1]);
    if (v !== null) return v;
  }
  const bare = BARE_AMOUNT_RE.exec(text);
  return bare ? toMinor(bare[1]) : null;
}

// ---- date ------------------------------------------------------------------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const ISO_DATE_RE = /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/;
const MON_DATE_RE = /\b(\d{1,2})[\s-]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]{0,6}[\s,-]{0,2}(\d{4}|\d{2})\b/i;
const NUM_DATE_RE = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/;

function mkDate(y: number, m: number, d: number): string | null {
  const year = y < 100 ? 2000 + y : y;
  if (year < 2000 || year > 2099 || m < 1 || m > 12 || d < 1 || d > daysInMonth(year, m)) return null;
  return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function date(text: string): string | null {
  let m = ISO_DATE_RE.exec(text);
  if (m) {
    const v = mkDate(Number(m[1]), Number(m[2]), Number(m[3]));
    if (v) return v;
  }
  m = MON_DATE_RE.exec(text);
  if (m) {
    const v = mkDate(Number(m[3]), MONTHS.indexOf(m[2].toLowerCase()) + 1, Number(m[1]));
    if (v) return v;
  }
  m = NUM_DATE_RE.exec(text);
  if (m) return mkDate(Number(m[3]), Number(m[2]), Number(m[1])); // Indian banks: dd/mm/yy
  return null;
}

// ---- reference / account / bank ---------------------------------------------

const UPI_PATH_RE = /\bUPI\/(?:P2M|P2A|CR|DR|MOB)\/(\d{6,})\/([^/\n]{2,40}?)(?=\s{2}|\/|\s+(?:not|avl|bal|ref|if)\b|[.\n]|$)/i;
const REF_RE =
  /\b(?:upi[\s-]*ref(?:erence)?(?:[\s.]*no)?|ref(?:erence)?(?:[\s.]*(?:no|num(?:ber)?|id))?|refno|rrn|utr(?:[\s.]*no)?|txn[\s.]*(?:id|no)|transaction[\s.]*(?:id|ref(?:erence)?(?:[\s.]*no)?)|imps|neft|upi)[\s.:#-]*([a-z0-9]{6,22})\b/gi;

function reference(text: string): string | null {
  const upi = UPI_PATH_RE.exec(text);
  if (upi) return upi[1];
  for (const m of text.matchAll(REF_RE)) {
    if ((m[1].match(/\d/g)?.length ?? 0) >= 6) return m[1].toUpperCase();
  }
  return null;
}

const MASKED_ACCT_RE = /(?:^|[^a-z0-9])(?:[x*]+|\.{2,}|ending(?:\s+(?:with|in))?\s*|a\/c\s*no\.?\s*)(\d{3,6})\b/i;

function account(text: string): string | null {
  const m = MASKED_ACCT_RE.exec(text);
  return m ? m[1].slice(-4) : null;
}

const BANKS: [RegExp, string][] = [
  [/\bhdfc\b/i, 'HDFC'],
  [/\bsbi\b|state bank/i, 'SBI'],
  [/\bicici\b/i, 'ICICI'],
  [/\baxis\b/i, 'Axis'],
  [/\bkotak\b/i, 'Kotak'],
  [/\bpaytm\b/i, 'Paytm'],
  [/\byes ?bank\b/i, 'Yes Bank'],
  [/\bidfc\b/i, 'IDFC First'],
  [/\bpnb\b|punjab national/i, 'PNB'],
  [/\bbob\b|bank of baroda/i, 'Bank of Baroda'],
  [/\bcanara\b/i, 'Canara'],
  [/\bindusind\b/i, 'IndusInd'],
  [/\bfederal\b/i, 'Federal'],
  [/\bau (?:small finance )?bank\b/i, 'AU'],
  [/\bunion bank\b/i, 'Union Bank'],
];

function bank(text: string): string | null {
  for (const [re, name] of BANKS) if (re.test(text)) return name;
  return null;
}

// ---- merchant --------------------------------------------------------------

/** Token for a payee name: letters/digits and a few joiners; '.' only inside a word (AMAZON.IN). */
const NAME = String.raw`((?:[A-Za-z0-9&'*_/-]|\.(?=[A-Za-z0-9])|[ ](?=[A-Za-z0-9&]))+?)`;
const NAME_END = String.raw`(?=\s+(?:on|via|ref|refno|avl|bal|for|dated|using|with|txn|upi|info|not|if|thru|through|at|by|is|was|has|from|to|in|successful|successfully|failed|done|completed)\b|\s*[.,;:(]|\s*-\s|\s*$)`;
const CREDITED_NAME_RE = new RegExp(String.raw`;\s*${NAME}\s+credited\b`, 'gi');
const VPA_RE = /\b(?:to|from|vpa|by)\s*:?\s*([a-z0-9][a-z0-9._-]{1,60})@([a-z][a-z0-9]{1,20})\b/i;
const TO_VPA_RE = /\bto\s*:?\s*(?:vpa\s*:?\s*)?([a-z0-9][a-z0-9._-]{1,60}@[a-z][a-z0-9]{1,20})\b/i;
const FROM_VPA_RE = /\b(?:from|by)\s*:?\s*(?:vpa\s*:?\s*)?([a-z0-9][a-z0-9._-]{1,60}@[a-z][a-z0-9]{1,20})\b/i;
const AT_RE = new RegExp(String.raw`\bat\s+${NAME}${NAME_END}`, 'gi');
const TO_RE = new RegExp(String.raw`\b(?:trf to|transferred to|paid to|sent to|to)\s+${NAME}${NAME_END}`, 'gi');
const FROM_RE = new RegExp(String.raw`\b(?:from|by)\s+${NAME}${NAME_END}`, 'gi');
/** App notifications: "Ravi Kumar paid you ₹500", "Asha sent you ₹200". */
const PAID_YOU_RE = new RegExp(String.raw`(?:^|[.!:]\s*)${NAME}\s+(?:has\s+)?(?:paid|sent)\s+you\b`, 'gi');
const INFO_RE = new RegExp(String.raw`\binfo\s*[:-]?\s*(?:upi[-/])?${NAME}${NAME_END}`, 'gi');

const NOT_A_NAME =
  /^(?:your|you|a\/?c|a c no|ac|acct|block|account|card|bank|the|self|upi|imps|neft|rtgs|ref|on|via|rs|inr|mob|mobile|transfer|ending|no|xx|x+\d*|\*+\d*|\d+)\b/i;

function titleCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/(^|[\s&/(-])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase());
}

function cleanName(raw: string | undefined): string | null {
  if (!raw) return null;
  // Drop trailing reference numbers ("SWIGGY-434512345678") and joiners.
  let s = raw.replace(/[-\s]*\d{5,}.*$/, '').replace(/[_/]+/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:m\/s\.?|mr\.?|mrs\.?|ms\.?)\s+/i, '');
  s = s.replace(/[\s*-]+$/, '').replace(/^[\s*-]+/, '');
  if (s.length < 2 || NOT_A_NAME.test(s) || !/[a-z]{2}/i.test(s)) return null;
  if (s.length > 40) s = s.slice(0, 40).replace(/\s\S*$/, '');
  return titleCase(s);
}

/** Payment-gateway tokens that pad merchant VPAs ("netflix.upi@hdfcbank", "zomato.rzp@icici"). */
const VPA_NOISE = /\b(?:upi|rzp|razorpay|payu|cashfree|billdesk|pg|bqr|qr|pos|merchant)\b/gi;

/** The other side's UPI ID: some banks write mine in the same text ("from VPA me@okhdfc to VPA shop@ybl"). */
export function theirVpa(text: string, dir: 'debit' | 'credit'): string | null {
  return (dir === 'debit' ? TO_VPA_RE : FROM_VPA_RE).exec(text)?.[1].toLowerCase() ?? null;
}

/** What a message said, besides what a ParsedTxn holds. This is kept with the draft; the words themselves never are (docs/09-data-capture.md §5). */
export interface TextNotes {
  /** It was about a UPI payment. */
  upi?: true;
  /** The other side's UPI ID. */
  payee?: string;
  /** Without that: every UPI ID in it, one of which may be a friend's. */
  ids?: string[];
}

/** Any UPI ID. An address with a dot after the @ is for mail. */
const ANY_VPA_RE = /\b[a-z0-9][a-z0-9._-]{1,60}@[a-z][a-z0-9]{1,20}\b(?!\.(?:com|in|net|org|co|io|app|bank)\b)/gi;

export function textNotes(text: string, dir: 'debit' | 'credit'): TextNotes {
  const payee = theirVpa(text, dir);
  const ids = payee ? [] : [...new Set((text.match(ANY_VPA_RE) ?? []).map((s) => s.toLowerCase()))];
  return { ...(/\bupi\b|@/i.test(text) ? { upi: true as const } : {}), ...(payee ? { payee } : {}), ...(ids.length ? { ids } : {}) };
}

function vpaName(local: string): string | null {
  if (/\d{4,}/.test(local) || /^(?:paytmqr|q\d|bharatpe|upi)/i.test(local)) return null; // phone numbers & QR ids
  return cleanName(local.replace(/[._-]+/g, ' ').replace(/\d+/g, ' ').replace(VPA_NOISE, ' '));
}

/** First capture of a global regex that cleans up into a usable name. */
function firstName(re: RegExp, text: string): string | null {
  for (const m of text.matchAll(re)) {
    const n = cleanName(m[1]);
    if (n) return n;
  }
  return null;
}

function merchant(text: string, dir: 'debit' | 'credit'): string | null {
  const upi = UPI_PATH_RE.exec(text);
  if (upi) {
    const n = cleanName(upi[2]);
    if (n) return n;
  }
  if (dir === 'debit' && /\bwithdrawn\b|\bwithdrawal\b/i.test(text) && /\batm\b/i.test(text)) return 'ATM Cash';
  if (dir === 'debit') {
    const n = firstName(CREDITED_NAME_RE, text);
    if (n) return n;
  }
  const vpa = theirVpa(text, dir) ?? VPA_RE.exec(text)?.[1];
  if (vpa) {
    const n = vpaName(vpa.split('@')[0]);
    if (n) return n;
  }
  const order = dir === 'debit' ? [AT_RE, TO_RE, INFO_RE] : [PAID_YOU_RE, FROM_RE, INFO_RE, AT_RE];
  for (const re of order) {
    const n = firstName(re, text);
    if (n) return n;
  }
  return null;
}

// ---- dedupe ----------------------------------------------------------------

/** A UPI payment has one 12-digit number in every message about it, so two numbers are two payments. */
export function otherPayment(refA: string | null | undefined, refB: string | null | undefined): boolean {
  return !!refA && !!refB && refA !== refB && [refA, refB].every((r) => /^\d{12}$/.test(r));
}

/** "AX-HDFCBK-S" → "HDFCBK". The route it came by and the kind of message say nothing about who sent it. */
export const bankOf = (sender: string): string => sender.trim().toUpperCase().replace(/^[A-Z]{2}-/, '').replace(/-[A-Z]$/, '');

/** 64-bit FNV-1a (two 32-bit lanes) as hex. Stable across platforms. */
export function stableHash(s: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) ^ (h2 >>> 13);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

// ---- public API ------------------------------------------------------------

export type ParseResult = { ok: true; txn: ParsedTxn } | { ok: false; reason: RejectReason; rawText: string };

export function parseSmsDetailed(input: string): ParseResult {
  const text = input.replace(/\s+/g, ' ').trim();
  const reject = (reason: RejectReason): ParseResult => ({ ok: false, reason, rawText: input.trim() });
  if (!text) return reject('not_a_transaction');
  if (OTP_RE.test(text) && !COMPLETED_RE.test(text)) return reject('otp');
  if (NOT_DONE_RE.test(text)) return reject('promo_or_reminder');
  const dir = direction(text);
  const amt = amount(text);
  if (amt === null) return reject(dir ? 'no_amount' : 'not_a_transaction');
  if (!dir) return reject('no_direction');

  const occurredOn = date(text);
  const ref = reference(text);
  return {
    ok: true,
    txn: {
      direction: dir,
      amountMinor: amt,
      currency: 'INR',
      merchant: merchant(text, dir),
      occurredOn,
      reference: ref,
      account: account(text),
      bank: bank(text),
      rawText: input.trim(),
      dedupeKey: ref ? `ref:${ref}` : `h:${stableHash(`${normalize(text)}|${amt}|${occurredOn ?? ''}`)}`,
    },
  };
}

/** Parse one SMS; null when it is not a completed debit/credit. */
export function parseSms(text: string): ParsedTxn | null {
  const r = parseSmsDetailed(text);
  return r.ok ? r.txn : null;
}

/** Sender headers like "VM-HDFCBK:", "JD-SBIUPI-S", "AX-ICICIT" that start a new message. */
const HEADER_RE = /^[A-Z]{2}-[A-Z0-9]{4,9}(?:-[A-Z])?\b/;

/**
 * Split a paste of many SMS into individual messages: blank lines and sender
 * headers start a new message. A block whose lines each look like a complete
 * transaction is split per line (people often paste one SMS per line).
 */
export function splitMessages(text: string): string[] {
  const out: string[] = [];
  for (const block of text.split(/\r?\n\s*\r?\n/)) {
    const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;
    // Header split.
    const chunks: string[][] = [];
    for (const line of lines) {
      if (chunks.length === 0 || HEADER_RE.test(line)) chunks.push([line]);
      else chunks[chunks.length - 1].push(line);
    }
    for (const chunk of chunks) {
      const looksComplete = (l: string) => amount(l) !== null && direction(l) !== null;
      if (chunk.length > 1 && chunk.filter(looksComplete).length >= 2) out.push(...chunk);
      else out.push(chunk.join(' '));
    }
  }
  return out;
}

export function parseSmsBatch(text: string): { txns: ParsedTxn[]; rejected: { rawText: string; reason: RejectReason }[] } {
  const txns: ParsedTxn[] = [];
  const rejected: { rawText: string; reason: RejectReason }[] = [];
  for (const msg of splitMessages(text)) {
    const r = parseSmsDetailed(msg);
    if (r.ok) txns.push(r.txn);
    else rejected.push({ rawText: r.rawText, reason: r.reason });
  }
  return { txns, rejected };
}
