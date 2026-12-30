/**
 * Recurring bills & income (rent, SIPs, subscriptions, salary).
 *
 * A rule stores a template (an expense draft or income input without id/date)
 * plus a schedule. `materializeDue` turns every occurrence up to today into
 * either a real entry (mode 'auto') or an inbox draft (mode 'remind').
 *
 * Idempotency, without relying on one big transaction (saveExpense owns its own):
 *  - auto: an entry with (recurring_rule_id, date) already existing, even if
 *    the user later deleted it, is never recreated;
 *  - remind: drafts carry dedupe_key `rec:<ruleId>:<date>` (unique index);
 *  - next_run_on advances after each occurrence, so a crash mid-catch-up
 *    resumes where it stopped.
 */
import { and, asc, eq, isNull, lte, sql } from 'drizzle-orm';
import { formatMoney } from '../../domain/money';
import {
  CATCH_UP_CAP,
  isFinished,
  isIsoDate,
  nextOccurrenceUnbounded,
  occurrencesBetween,
  type RecurrenceSpec,
} from '../../domain/recurring';
import { nowIso } from '../../lib/dates';
import { uuidv7 } from '../../lib/id';
import { emitChange } from '../events';
import { drafts, expenses, incomes, recurringRules, type RecurringRule } from '../schema';
import type { AppDB } from '../types';
import { getSelfPersonId, logActivity, touched } from './common';
import { saveExpense, type ExpenseDraft } from './expenses';
import { saveIncome, type IncomeInput } from './incomes';

export type RecurringFreq = 'daily' | 'weekly' | 'monthly' | 'yearly';

export type RecurringTemplate =
  | { kind: 'expense'; draft: Omit<ExpenseDraft, 'id' | 'spentOn' | 'spentTime'> }
  | { kind: 'income'; income: Omit<IncomeInput, 'id' | 'receivedOn' | 'recurringRuleId'> };

export interface NewRecurringInput {
  template: RecurringTemplate;
  /** 'auto' adds the entry on its due date; 'remind' puts a draft in the Bills inbox. */
  mode: 'auto' | 'remind';
  freq: RecurringFreq;
  interval?: number; // every N periods, default 1
  startsOn: string; // YYYY-MM-DD, the first occurrence
  endsOn?: string | null;
  /** True when the caller already recorded the first occurrence (e.g. "save + repeat monthly"). */
  firstOccurrenceRecorded?: boolean;
  /** The expense/income id of that first occurrence, linked to the new rule. */
  firstOccurrenceId?: string;
}

export function recurringSpec(rule: Pick<RecurringRule, 'startsOn' | 'freq' | 'interval' | 'endsOn' | 'byMonthDay'>): RecurrenceSpec {
  return { startsOn: rule.startsOn, freq: rule.freq, interval: rule.interval, endsOn: rule.endsOn, byMonthDay: rule.byMonthDay };
}

function templateAmount(t: RecurringTemplate) {
  const src = t.kind === 'expense' ? t.draft : t.income;
  return { amountMinor: src.amountMinor, currency: src.currency, description: src.description, categoryId: src.categoryId };
}

/** Defensive copy that drops per-occurrence fields even if a caller passed them at runtime. */
function cleanTemplate(t: RecurringTemplate): RecurringTemplate {
  if (t.kind === 'expense') {
    const { id: _id, spentOn: _d, spentTime: _t, recurringRuleId: _r, ...draft } = t.draft as ExpenseDraft;
    return { kind: 'expense', draft };
  }
  const { id: _id, receivedOn: _d, recurringRuleId: _r, ...income } = t.income as IncomeInput;
  return { kind: 'income', income };
}

export function parseTemplate(json: string): RecurringTemplate | null {
  try {
    const t = JSON.parse(json) as RecurringTemplate;
    if (t && (t.kind === 'expense' ? t.draft : t.kind === 'income' ? t.income : null)) return t;
  } catch {
    // fall through
  }
  return null;
}

/** Create a recurring rule. Returns its id. */
export function createRecurring(db: AppDB, input: NewRecurringInput): string {
  const interval = input.interval ?? 1;
  if (!Number.isInteger(interval) || interval < 1 || interval > 366) throw new Error('Invalid interval');
  if (!isIsoDate(input.startsOn)) throw new Error('Invalid start date');
  if (input.endsOn && (!isIsoDate(input.endsOn) || input.endsOn < input.startsOn)) throw new Error('End date must be after the start');
  const template = cleanTemplate(input.template);
  const { amountMinor, currency, description } = templateAmount(template);
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new Error('Invalid amount');
  if (!description.trim()) throw new Error('Description is required');

  const me = getSelfPersonId(db);
  const id = uuidv7();
  const byMonthDay = input.freq === 'monthly' || input.freq === 'yearly' ? Number(input.startsOn.slice(8, 10)) : null;
  const spec: RecurrenceSpec = { startsOn: input.startsOn, freq: input.freq, interval, endsOn: input.endsOn ?? null, byMonthDay };
  const row = {
    id,
    kind: template.kind,
    mode: input.mode,
    templateJson: JSON.stringify(template),
    freq: input.freq,
    interval,
    byMonthDay,
    startsOn: input.startsOn,
    endsOn: input.endsOn ?? null,
    nextRunOn: input.firstOccurrenceRecorded ? nextOccurrenceUnbounded(spec, input.startsOn) : input.startsOn,
    lastRunOn: input.firstOccurrenceRecorded ? input.startsOn : null,
    createdBy: me,
  };
  db.transaction((tx) => {
    tx.insert(recurringRules).values(row).run();
    if (input.firstOccurrenceId) {
      const table = template.kind === 'expense' ? expenses : incomes;
      tx.update(table)
        .set({ recurringRuleId: id, ...touched(), rev: sql`${table.rev} + 1` })
        .where(eq(table.id, input.firstOccurrenceId))
        .run();
    }
    logActivity(tx, {
      entityType: 'recurring',
      entityId: id,
      groupId: template.kind === 'expense' ? template.draft.groupId : null,
      action: 'create',
      actorPersonId: me,
      summary: `Set up recurring “${description.trim()}” · ${formatMoney(amountMinor, currency)}`,
      after: row,
    });
  });
  emitChange('recurring');
  return id;
}

export interface RecurringListItem {
  rule: RecurringRule;
  template: RecurringTemplate | null;
  description: string;
  amountMinor: number;
  currency: string;
  categoryId: string | null;
  groupId: string | null;
  paused: boolean;
  finished: boolean;
}

export function listRecurring(db: AppDB): RecurringListItem[] {
  return db
    .select()
    .from(recurringRules)
    .where(isNull(recurringRules.deletedAt))
    .orderBy(asc(recurringRules.nextRunOn), asc(recurringRules.createdAt))
    .all()
    .map((rule) => {
      const template = parseTemplate(rule.templateJson);
      const a = template ? templateAmount(template) : null;
      return {
        rule,
        template,
        description: a?.description ?? '(unreadable template)',
        amountMinor: a?.amountMinor ?? 0,
        currency: a?.currency ?? 'INR',
        categoryId: a?.categoryId ?? null,
        groupId: template?.kind === 'expense' ? template.draft.groupId : null,
        paused: !!rule.pausedAt,
        finished: isFinished(recurringSpec(rule), rule.nextRunOn),
      };
    })
    .sort((x, y) => Number(x.paused || x.finished) - Number(y.paused || y.finished));
}

export function getRecurring(db: AppDB, id: string): RecurringRule | undefined {
  return db.select().from(recurringRules).where(eq(recurringRules.id, id)).get();
}

function logRule(db: AppDB, rule: RecurringRule, action: 'update' | 'delete', summary: string) {
  logActivity(db, { entityType: 'recurring', entityId: rule.id, groupId: null, action, actorPersonId: getSelfPersonId(db), summary, before: rule });
}

export function pauseRecurring(db: AppDB, id: string) {
  const rule = getRecurring(db, id);
  if (!rule || rule.pausedAt) return;
  db.update(recurringRules).set({ pausedAt: nowIso(), ...touched(), rev: sql`${recurringRules.rev} + 1` }).where(eq(recurringRules.id, id)).run();
  logRule(db, rule, 'update', 'Paused a recurring entry');
  emitChange('recurring');
}

/** Resume without back-filling the paused period: the next run is the first occurrence on/after today. */
export function resumeRecurring(db: AppDB, id: string, today: string) {
  const rule = getRecurring(db, id);
  if (!rule || !rule.pausedAt) return;
  const spec = recurringSpec(rule);
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const nextRunOn = rule.nextRunOn >= today ? rule.nextRunOn : nextOccurrenceUnbounded(spec, yesterday);
  db.update(recurringRules)
    .set({ pausedAt: null, nextRunOn, ...touched(), rev: sql`${recurringRules.rev} + 1` })
    .where(eq(recurringRules.id, id))
    .run();
  logRule(db, rule, 'update', 'Resumed a recurring entry');
  emitChange('recurring');
}

export function setRecurringMode(db: AppDB, id: string, mode: 'auto' | 'remind') {
  db.update(recurringRules).set({ mode, ...touched(), rev: sql`${recurringRules.rev} + 1` }).where(eq(recurringRules.id, id)).run();
  emitChange('recurring');
}

/** Stops future occurrences. Entries already created stay (they are real money). */
export function deleteRecurring(db: AppDB, id: string) {
  const rule = getRecurring(db, id);
  if (!rule || rule.deletedAt) return;
  db.update(recurringRules)
    .set({ deletedAt: nowIso(), ...touched(), rev: sql`${recurringRules.rev} + 1` })
    .where(eq(recurringRules.id, id))
    .run();
  logRule(db, rule, 'delete', 'Stopped a recurring entry');
  emitChange('recurring');
}

/** Insert a "confirm this bill" draft; returns 1 if new, 0 if it already existed. */
function remindDraft(db: AppDB, rule: RecurringRule, template: RecurringTemplate, date: string): number {
  const dedupeKey = `rec:${rule.id}:${date}`;
  if (db.select({ id: drafts.id }).from(drafts).where(eq(drafts.dedupeKey, dedupeKey)).get()) return 0;
  const a = templateAmount(template);
  db.insert(drafts)
    .values({
      id: uuidv7(),
      source: 'recurring',
      direction: template.kind === 'expense' ? 'debit' : 'credit',
      rawText: null,
      amountMinor: a.amountMinor,
      currency: a.currency,
      merchant: a.description,
      occurredOn: date,
      suggestedCategoryId: a.categoryId,
      suggestedGroupId: template.kind === 'expense' ? template.draft.groupId : null,
      payloadJson: JSON.stringify({ ruleId: rule.id, template }),
      dedupeKey,
      createdAt: nowIso(),
    })
    .onConflictDoNothing()
    .run();
  return 1;
}

/**
 * Deterministic UUID (RFC 9562 version 8) for one occurrence of a rule. Recurring rules sync to
 * all of a user's devices; if two phones materialize the same due bill before syncing, they create
 * the SAME id and sync merges them (LWW) instead of producing a duplicate expense.
 */
export function occurrenceId(ruleId: string, date: string): string {
  const input = `${ruleId}|${date}`;
  // Four independent 32-bit FNV-1a lanes (different offset bases) give 128 well-mixed bits.
  const lanes = [0x811c9dc5, 0x050c5d1f, 0x1b873593, 0x7feb352d].map((seed) => {
    let h = seed >>> 0;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b) >>> 0;
    h ^= h >>> 13;
    return h >>> 0;
  });
  const hex = lanes.map((n) => n.toString(16).padStart(8, '0')).join('');
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function materializeOne(db: AppDB, rule: RecurringRule, template: RecurringTemplate, date: string): number {
  if (rule.mode === 'remind') return remindDraft(db, rule, template, date);
  if (template.kind === 'expense') {
    const exists = db
      .select({ id: expenses.id })
      .from(expenses)
      .where(and(eq(expenses.recurringRuleId, rule.id), eq(expenses.spentOn, date)))
      .get();
    if (exists) return 0;
    const res = saveExpense(db, { ...template.draft, newId: occurrenceId(rule.id, date), spentOn: date, recurringRuleId: rule.id });
    // A template can go stale (e.g. a member left the group): ask the user instead of dropping it.
    return res.ok ? 1 : remindDraft(db, rule, template, date);
  }
  const exists = db
    .select({ id: incomes.id })
    .from(incomes)
    .where(and(eq(incomes.recurringRuleId, rule.id), eq(incomes.receivedOn, date)))
    .get();
  if (exists) return 0;
  try {
    saveIncome(db, { ...template.income, id: occurrenceId(rule.id, date), receivedOn: date, recurringRuleId: rule.id });
    return 1;
  } catch {
    return remindDraft(db, rule, template, date);
  }
}

/**
 * Create every occurrence due on or before `today` for active rules.
 * Returns how many entries/drafts were created. Safe to call repeatedly.
 * A long-dormant rule catches up at most CATCH_UP_CAP (most recent) occurrences.
 */
export function materializeDue(db: AppDB, today: string): number {
  const due = db
    .select()
    .from(recurringRules)
    .where(and(isNull(recurringRules.deletedAt), isNull(recurringRules.pausedAt), lte(recurringRules.nextRunOn, today)))
    .all();
  let created = 0;
  for (const rule of due) {
    const spec = recurringSpec(rule);
    if (isFinished(spec, rule.nextRunOn)) continue;
    const template = parseTemplate(rule.templateJson);
    const dates = occurrencesBetween(spec, rule.nextRunOn, today, 100_000).slice(-CATCH_UP_CAP);
    for (const date of template ? dates : []) {
      created += materializeOne(db, rule, template!, date);
      db.update(recurringRules)
        .set({ nextRunOn: nextOccurrenceUnbounded(spec, date), lastRunOn: date, ...touched(), rev: sql`${recurringRules.rev} + 1` })
        .where(eq(recurringRules.id, rule.id))
        .run();
    }
    if (!template || dates.length === 0) {
      // Unreadable template or nothing actually due: move the cursor past today so we don't rescan forever.
      db.update(recurringRules)
        .set({ nextRunOn: nextOccurrenceUnbounded(spec, today), ...touched(), rev: sql`${recurringRules.rev} + 1` })
        .where(eq(recurringRules.id, rule.id))
        .run();
    }
  }
  if (created) emitChange('recurring', 'drafts', 'expenses', 'incomes');
  return created;
}
