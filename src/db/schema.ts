/**
 * Local SQLite schema (Drizzle). Mirrors supabase/migrations/*.sql (Postgres).
 *
 * Conventions
 *  - id: client-generated UUIDv7 (text)
 *  - money: integer minor units + ISO currency code
 *  - timestamps: ISO-8601 UTC text; expense/settlement dates: 'YYYY-MM-DD'
 *  - soft delete via deleted_at; rows are never hard-deleted (except child rows
 *    of an expense, which are replaced wholesale per revision)
 *  - sync columns: rev (bumped per edit), dirty (1 = needs push), server_seq
 */
import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const syncColumns = {
  createdAt: text('created_at').notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  deletedAt: text('deleted_at'),
  rev: integer('rev').notNull().default(1),
  dirty: integer('dirty').notNull().default(1),
  serverSeq: integer('server_seq'),
};

/** Anyone who can appear in a split. May or may not be a registered user. */
export const people = sqliteTable(
  'people',
  {
    id: text('id').primaryKey(),
    displayName: text('display_name').notNull(),
    phone: text('phone'),
    email: text('email'),
    upiVpa: text('upi_vpa'),
    userId: text('user_id'), // set when claimed by an account (M2)
    createdBy: text('created_by'), // person id of creator
    ...syncColumns,
  },
  (t) => [index('people_user_idx').on(t.userId)],
);

export const GROUP_TYPES = ['trip', 'home', 'couple', 'event', 'other', 'direct'] as const;
export type GroupType = (typeof GROUP_TYPES)[number];

export const groups = sqliteTable('groups', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  type: text('type', { enum: GROUP_TYPES }).notNull().default('other'),
  emoji: text('emoji'),
  defaultCurrency: text('default_currency').notNull().default('INR'),
  simplifyDebts: integer('simplify_debts', { mode: 'boolean' }).notNull().default(true),
  startOn: text('start_on'), // trip/event dates (YYYY-MM-DD), optional
  endOn: text('end_on'),
  archivedAt: text('archived_at'),
  createdBy: text('created_by'),
  ...syncColumns,
});

export const groupMembers = sqliteTable(
  'group_members',
  {
    id: text('id').primaryKey(),
    groupId: text('group_id').notNull().references(() => groups.id),
    personId: text('person_id').notNull().references(() => people.id),
    role: text('role', { enum: ['admin', 'member'] }).notNull().default('member'),
    ...syncColumns,
  },
  (t) => [uniqueIndex('group_members_unique').on(t.groupId, t.personId), index('group_members_person_idx').on(t.personId)],
);

export const categories = sqliteTable('categories', {
  id: text('id').primaryKey(), // system categories use stable ids like 'cat_food'
  name: text('name').notNull(),
  icon: text('icon').notNull(), // emoji (vector icon names in M4)
  kind: text('kind', { enum: ['expense', 'income'] }).notNull().default('expense'),
  color: text('color').notNull(),
  parentId: text('parent_id'),
  sortOrder: integer('sort_order').notNull().default(0),
  isSystem: integer('is_system', { mode: 'boolean' }).notNull().default(false),
  /**
   * 1 = another user's custom category, pulled only because a shared expense uses it (M2 sync).
   * Shown on those expenses, never offered in pickers, never pushed.
   */
  external: integer('external', { mode: 'boolean' }).notNull().default(false),
  ...syncColumns,
});

export const SPLIT_TYPE_VALUES = ['equal', 'exact', 'percent', 'shares', 'adjustment'] as const;

export const expenses = sqliteTable(
  'expenses',
  {
    id: text('id').primaryKey(),
    groupId: text('group_id').references(() => groups.id), // null = personal expense
    description: text('description').notNull(),
    merchant: text('merchant'), // normalized payee for "top merchants"
    notes: text('notes'),
    categoryId: text('category_id').notNull().references(() => categories.id),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull(),
    /**
     * Snapshot at entry time; analytics convert with this, never with today's rate.
     * A MINOR-unit factor: base minor units per one minor unit of `currency`
     * (= major rate × 10^(exp(base) − exp(currency)); see domain/fx.ts).
     */
    fxRateToBase: real('fx_rate_to_base').notNull().default(1),
    baseCurrency: text('base_currency').notNull().default('INR'),
    spentOn: text('spent_on').notNull(), // YYYY-MM-DD
    /**
     * Wall-clock 'HH:MM' (24 h), or null: no time known (older and imported expenses, recurring bills).
     * '' = the time was removed on this phone and the server hasn't been told yet. Sync says nothing
     * about a null, so a phone that never learned the time can't erase it (sync/mapping.ts).
     */
    spentTime: text('spent_time'),
    splitType: text('split_type', { enum: SPLIT_TYPE_VALUES }).notNull().default('equal'),
    recurringRuleId: text('recurring_rule_id'),
    receiptUri: text('receipt_uri'),
    createdBy: text('created_by'),
    ...syncColumns,
  },
  (t) => [
    index('expenses_group_date_idx').on(t.groupId, t.spentOn),
    index('expenses_date_idx').on(t.spentOn),
    index('expenses_category_idx').on(t.categoryId),
    // Lets the payer/split joins check liveness and group without touching the table rows.
    index('expenses_id_live_cover_idx').on(t.id, t.deletedAt, t.groupId, t.currency),
  ],
);

/** Who paid. Sum(amount_minor) == expenses.amount_minor (enforced in repo + server trigger). */
export const expensePayers = sqliteTable(
  'expense_payers',
  {
    id: text('id').primaryKey(),
    expenseId: text('expense_id').notNull().references(() => expenses.id),
    personId: text('person_id').notNull().references(() => people.id),
    amountMinor: integer('amount_minor').notNull(),
  },
  // Covering indexes: balance loading reads (expense_id, person_id, amount_minor) straight from the index.
  // The original single-column indexes are kept: dropping an index fails with "database table is
  // locked" on expo-sqlite while earlier statements on the table are unfinalized (fresh installs).
  (t) => [
    index('expense_payers_expense_idx').on(t.expenseId),
    index('expense_payers_person_idx').on(t.personId),
    index('expense_payers_expense_cover_idx').on(t.expenseId, t.personId, t.amountMinor),
    index('expense_payers_person_cover_idx').on(t.personId, t.expenseId, t.amountMinor),
  ],
);

/** Who owes what. Sum(amount_minor) == expenses.amount_minor. input_value keeps the raw % / shares. */
export const expenseSplits = sqliteTable(
  'expense_splits',
  {
    id: text('id').primaryKey(),
    expenseId: text('expense_id').notNull().references(() => expenses.id),
    personId: text('person_id').notNull().references(() => people.id),
    amountMinor: integer('amount_minor').notNull(),
    inputValue: real('input_value'),
  },
  (t) => [
    index('expense_splits_expense_idx').on(t.expenseId),
    index('expense_splits_person_idx').on(t.personId),
    index('expense_splits_expense_cover_idx').on(t.expenseId, t.personId, t.amountMinor),
    index('expense_splits_person_cover_idx').on(t.personId, t.expenseId, t.amountMinor),
  ],
);

export const SETTLEMENT_METHODS = ['cash', 'upi', 'bank', 'other'] as const;

/** 'deposit' = money handed to a member up front (a pooled trip kitty); 'settle_up' = clearing a debt. */
export const SETTLEMENT_KINDS = ['settle_up', 'deposit'] as const;

export const settlements = sqliteTable(
  'settlements',
  {
    id: text('id').primaryKey(),
    groupId: text('group_id').references(() => groups.id),
    fromPersonId: text('from_person_id').notNull().references(() => people.id),
    toPersonId: text('to_person_id').notNull().references(() => people.id),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull(),
    fxRateToBase: real('fx_rate_to_base').notNull().default(1),
    settledOn: text('settled_on').notNull(),
    /** Like expenses.spentTime, '' included. */
    settledTime: text('settled_time'),
    method: text('method', { enum: SETTLEMENT_METHODS }).notNull().default('cash'),
    externalRef: text('external_ref'), // UPI ref no.
    note: text('note'),
    kind: text('kind', { enum: SETTLEMENT_KINDS }).notNull().default('settle_up'),
    /** The (soft-deleted) expense this deposit was entered as, so it can be changed back. Soft reference. */
    sourceExpenseId: text('source_expense_id'),
    createdBy: text('created_by'),
    ...syncColumns,
  },
  (t) => [index('settlements_group_idx').on(t.groupId), index('settlements_date_idx').on(t.settledOn)],
);

export const recurringRules = sqliteTable('recurring_rules', {
  id: text('id').primaryKey(),
  kind: text('kind', { enum: ['expense', 'income'] }).notNull().default('expense'),
  /** 'auto' = add the expense on its due date; 'remind' = put a draft in the inbox to confirm. */
  mode: text('mode', { enum: ['auto', 'remind'] }).notNull().default('auto'),
  /** JSON template: ExpenseDraft (expense) or IncomeInput (income), without id/date. */
  templateJson: text('template_json').notNull(),
  freq: text('freq', { enum: ['daily', 'weekly', 'monthly', 'yearly'] }).notNull(),
  interval: integer('interval').notNull().default(1),
  byMonthDay: integer('by_month_day'),
  startsOn: text('starts_on').notNull(),
  endsOn: text('ends_on'),
  nextRunOn: text('next_run_on').notNull(),
  lastRunOn: text('last_run_on'),
  pausedAt: text('paused_at'),
  createdBy: text('created_by'),
  ...syncColumns,
});

/** Money received (salary, refunds, freelance…). Personal only; feeds Money Flow analytics. */
export const incomes = sqliteTable(
  'incomes',
  {
    id: text('id').primaryKey(),
    description: text('description').notNull(),
    source: text('source'), // payer / employer, normalized like expenses.merchant
    notes: text('notes'),
    categoryId: text('category_id').notNull().references(() => categories.id),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull(),
    fxRateToBase: real('fx_rate_to_base').notNull().default(1),
    receivedOn: text('received_on').notNull(), // YYYY-MM-DD
    recurringRuleId: text('recurring_rule_id'),
    createdBy: text('created_by'),
    ...syncColumns,
  },
  (t) => [index('incomes_date_idx').on(t.receivedOn)],
);

export const DRAFT_SOURCES = ['sms', 'paste', 'statement', 'recurring', 'share'] as const;
export const DRAFT_STATUSES = ['pending', 'added', 'dismissed'] as const;

/**
 * Inbox of detected-but-unconfirmed transactions (parsed SMS, statement rows,
 * "remind" recurring bills). Device-local. The words of a message are read and never kept: Android's
 * own backup copies this file.
 */
export const drafts = sqliteTable(
  'drafts',
  {
    id: text('id').primaryKey(),
    source: text('source', { enum: DRAFT_SOURCES }).notNull(),
    direction: text('direction', { enum: ['debit', 'credit'] }).notNull(),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull().default('INR'),
    merchant: text('merchant'),
    occurredOn: text('occurred_on').notNull(),
    reference: text('reference'), // UPI ref / txn id
    account: text('account'), // last 4 digits of account/card
    suggestedCategoryId: text('suggested_category_id'),
    suggestedGroupId: text('suggested_group_id'),
    /** For recurring reminders: the JSON template to prefill the editor. For messages: DraftNotes (repo/drafts.ts). */
    payloadJson: text('payload_json'),
    status: text('status', { enum: DRAFT_STATUSES }).notNull().default('pending'),
    resultId: text('result_id'), // expense/income created from this draft
    dedupeKey: text('dedupe_key').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [uniqueIndex('drafts_dedupe_idx').on(t.dedupeKey), index('drafts_status_idx').on(t.status, t.occurredOn)],
);

/** Auto-tracking rules: "merchant/description contains X" -> category and/or group. */
export const rules = sqliteTable('rules', {
  id: text('id').primaryKey(),
  pattern: text('pattern').notNull(), // case-insensitive substring
  categoryId: text('category_id'),
  groupId: text('group_id'),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  ...syncColumns,
});

export const BUDGET_PERIODS = ['monthly'] as const;

/**
 * Spending limits on MY share (true spending), in the base currency. Personal; synced owner-only.
 * category_id null = all spending. One live budget per category is enforced by the repo.
 */
export const budgets = sqliteTable(
  'budgets',
  {
    id: text('id').primaryKey(),
    categoryId: text('category_id'),
    period: text('period', { enum: BUDGET_PERIODS }).notNull().default('monthly'),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull(),
    startsOn: text('starts_on').notNull(), // YYYY-MM-DD; months before it are not judged
    ...syncColumns,
  },
  (t) => [index('budgets_category_idx').on(t.categoryId)],
);

/**
 * Group chat messages and per-expense comments (expense_id set). Synced to group members.
 * expense_id is a soft reference (no FK): a comment can arrive before its expense on another
 * phone. Soft delete clears the body; only the author may edit or delete (repo + server RLS).
 */
export const messages = sqliteTable(
  'messages',
  {
    id: text('id').primaryKey(),
    groupId: text('group_id').notNull(),
    expenseId: text('expense_id'),
    authorPersonId: text('author_person_id').notNull(),
    body: text('body').notNull(),
    editedAt: text('edited_at'),
    ...syncColumns,
  },
  (t) => [index('messages_group_created_idx').on(t.groupId, t.createdAt), index('messages_expense_created_idx').on(t.expenseId, t.createdAt)],
);

/**
 * The order the members dragged a group's expenses and payments into (one row per group, id = the
 * group's id). Shared: synced to every member, and the newest save wins as a whole, so two saved orders
 * never mix. Only ids in display order: amounts and dates live on the entries and are not touched.
 * No row, or a deleted one = no saved order. See domain/expenseOrder.ts for how it is applied.
 */
export const expenseOrders = sqliteTable('expense_orders', {
  id: text('id').primaryKey(),
  entryIds: text('entry_ids').notNull(), // JSON array of expense and settlement ids, top to bottom
  ...syncColumns,
});

/** Append-only audit trail. Synced, never edited. */
export const activityLog = sqliteTable(
  'activity_log',
  {
    id: text('id').primaryKey(),
    entityType: text('entity_type', { enum: ['expense', 'settlement', 'group', 'person', 'category', 'income', 'recurring', 'rule', 'budget'] }).notNull(),
    entityId: text('entity_id').notNull(),
    groupId: text('group_id'),
    action: text('action', { enum: ['create', 'update', 'delete', 'restore'] }).notNull(),
    actorPersonId: text('actor_person_id'),
    summary: text('summary').notNull(),
    beforeJson: text('before_json'),
    afterJson: text('after_json'),
    createdAt: text('created_at').notNull(),
    dirty: integer('dirty').notNull().default(1),
    serverSeq: integer('server_seq'),
  },
  (t) => [index('activity_group_idx').on(t.groupId, t.createdAt), index('activity_entity_idx').on(t.entityId)],
);

/**
 * Derived, device-local running totals: per group, currency and person,
 * paid - share + settlements paid - settlements received, over LIVE rows only.
 * Maintained by SQLite triggers (migration 0005) on expenses, expense_payers, expense_splits and
 * settlements, so every write path (repos, sync, raw SQL) keeps it exact. Never synced, never
 * written by app code. Balances read this instead of re-summing ~200k child rows after each edit.
 */
export const balanceTotals = sqliteTable(
  'balance_totals',
  {
    groupId: text('group_id').notNull(),
    currency: text('currency').notNull(),
    personId: text('person_id').notNull(),
    netMinor: integer('net_minor').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.currency, t.personId] })],
);

export const fxRates = sqliteTable(
  'fx_rates',
  {
    base: text('base').notNull(),
    quote: text('quote').notNull(),
    asOf: text('as_of').notNull(),
    rate: real('rate').notNull(),
  },
  (t) => [uniqueIndex('fx_rates_pk').on(t.base, t.quote, t.asOf)],
);

/** Device-local key/value (self person id, base currency, sync cursor...). Not synced. */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export type Person = typeof people.$inferSelect;
export type Group = typeof groups.$inferSelect;
export type GroupMember = typeof groupMembers.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Expense = typeof expenses.$inferSelect;
export type Settlement = typeof settlements.$inferSelect;
export type Activity = typeof activityLog.$inferSelect;
export type Income = typeof incomes.$inferSelect;
export type Draft = typeof drafts.$inferSelect;
export type Rule = typeof rules.$inferSelect;
export type RecurringRule = typeof recurringRules.$inferSelect;
export type Budget = typeof budgets.$inferSelect;
export type Message = typeof messages.$inferSelect;
