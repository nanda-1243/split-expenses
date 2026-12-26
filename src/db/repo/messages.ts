/**
 * Group chat messages and per-expense comments (see docs/10-chat.md).
 *
 * - Offline-first: every write is a local row with dirty = 1; sync pushes it like any row table.
 * - Only the author may edit or delete (also enforced by the server's RLS + trigger).
 * - Deleting is a soft delete that clears the body, so the text leaves every phone on next sync.
 * - Read state ("last read" per group), blocked people and filed reports are device-local
 *   settings: they never sync.
 */
import { and, asc, desc, eq, gt, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import { nowIso } from '../../lib/dates';
import { uuidv7 } from '../../lib/id';
import { emitChange } from '../events';
import { expenses, groups, messages, people, type Message } from '../schema';
import type { AppDB } from '../types';
import { getSelfPersonId, getSetting, setSetting, type DbOrTx } from './common';

export const MAX_MESSAGE_LENGTH = 2000;
export const REPORT_REASONS = ['spam', 'abuse', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

const LAST_READ_KEY = (groupId: string) => `chat_last_read:${groupId}`;
const BLOCKED_KEY = 'chat_blocked';
const REPORTS_KEY = 'chat_reports';
const RULES_KEY = 'chat_rules_accepted';

/** The one-time "chat rules" acceptance (Play user-generated-content policy). Device-local. */
export const chatRulesAccepted = (db: DbOrTx) => getSetting(db, RULES_KEY) === '1';
export const acceptChatRules = (db: DbOrTx) => setSetting(db, RULES_KEY, '1');

export type MessageError = 'EMPTY' | 'TOO_LONG' | 'NOT_FOUND' | 'NOT_AUTHOR' | 'DELETED';

export class MessageRuleError extends Error {
  constructor(readonly code: MessageError) {
    super(code);
  }
}

export interface MessageItem {
  id: string;
  groupId: string;
  expenseId: string | null;
  /** Description of the expense a comment belongs to (null for plain chat or an unknown expense). */
  expenseDescription: string | null;
  authorPersonId: string;
  authorName: string;
  /** Empty when deleted. */
  body: string;
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
  mine: boolean;
}

/** Trimmed body, or throws EMPTY / TOO_LONG. */
export function normalizeBody(body: string): string {
  const b = body.replace(/\r\n?/g, '\n').trim();
  if (!b) throw new MessageRuleError('EMPTY');
  if (b.length > MAX_MESSAGE_LENGTH) throw new MessageRuleError('TOO_LONG');
  return b;
}

export function sendMessage(db: AppDB, input: { groupId: string; expenseId?: string | null; body: string }): string {
  const body = normalizeBody(input.body);
  const id = uuidv7();
  const now = nowIso();
  db.insert(messages)
    .values({ id, groupId: input.groupId, expenseId: input.expenseId ?? null, authorPersonId: getSelfPersonId(db), body, createdAt: now, updatedAt: now })
    .run();
  // Your own message is read by definition.
  markRead(db, input.groupId, now);
  emitChange('messages');
  return id;
}

function ownMessage(db: DbOrTx, id: string): Message {
  const m = db.select().from(messages).where(eq(messages.id, id)).get();
  if (!m) throw new MessageRuleError('NOT_FOUND');
  if (m.authorPersonId !== getSelfPersonId(db)) throw new MessageRuleError('NOT_AUTHOR');
  if (m.deletedAt) throw new MessageRuleError('DELETED');
  return m;
}

export function editMessage(db: AppDB, id: string, body: string) {
  const m = ownMessage(db, id);
  const next = normalizeBody(body);
  if (next === m.body) return;
  const now = nowIso();
  db.update(messages)
    .set({ body: next, editedAt: now, updatedAt: now, rev: sql`${messages.rev} + 1`, dirty: 1 })
    .where(eq(messages.id, id))
    .run();
  emitChange('messages');
}

export function deleteMessage(db: AppDB, id: string) {
  ownMessage(db, id);
  const now = nowIso();
  db.update(messages)
    .set({ body: '', deletedAt: now, updatedAt: now, rev: sql`${messages.rev} + 1`, dirty: 1 })
    .where(eq(messages.id, id))
    .run();
  emitChange('messages');
}

function toItems(db: DbOrTx, rows: Message[]): MessageItem[] {
  if (!rows.length) return [];
  const me = getSelfPersonId(db);
  const personIds = [...new Set(rows.map((r) => r.authorPersonId))];
  const names = new Map(db.select({ id: people.id, name: people.displayName }).from(people).where(inArray(people.id, personIds)).all().map((p) => [p.id, p.name]));
  const expenseIds = [...new Set(rows.map((r) => r.expenseId).filter((x): x is string => !!x))];
  const descs = new Map(
    expenseIds.length
      ? db.select({ id: expenses.id, d: expenses.description }).from(expenses).where(and(inArray(expenses.id, expenseIds), isNull(expenses.deletedAt))).all().map((e) => [e.id, e.d])
      : [],
  );
  return rows.map((r) => ({
    id: r.id,
    groupId: r.groupId,
    expenseId: r.expenseId,
    expenseDescription: r.expenseId ? (descs.get(r.expenseId) ?? null) : null,
    authorPersonId: r.authorPersonId,
    authorName: r.authorPersonId === me ? 'You' : (names.get(r.authorPersonId) ?? 'Someone'),
    body: r.deletedAt ? '' : r.body,
    createdAt: r.createdAt,
    editedAt: r.editedAt,
    deleted: !!r.deletedAt,
    mine: r.authorPersonId === me,
  }));
}

/**
 * The group's timeline (chat + expense comments), oldest first, at most `limit` messages before
 * `before` (an ISO created_at, for loading older pages). Blocked people's messages are hidden.
 */
export function listGroupMessages(db: DbOrTx, groupId: string, opts: { before?: string; limit?: number } = {}): MessageItem[] {
  const blocked = listBlocked(db);
  const conds = [eq(messages.groupId, groupId)];
  if (opts.before) conds.push(lt(messages.createdAt, opts.before));
  if (blocked.length) conds.push(sql`${messages.authorPersonId} NOT IN (${sql.join(blocked.map((b) => sql`${b}`), sql`, `)})`);
  const rows = db
    .select()
    .from(messages)
    .where(and(...conds))
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(opts.limit ?? 50)
    .all();
  return toItems(db, rows.reverse());
}

/** Comments on one expense, oldest first. Blocked people's comments are hidden. */
export function listExpenseComments(db: DbOrTx, expenseId: string): MessageItem[] {
  const blocked = new Set(listBlocked(db));
  const rows = db.select().from(messages).where(eq(messages.expenseId, expenseId)).orderBy(asc(messages.createdAt), asc(messages.id)).all();
  return toItems(db, rows.filter((r) => !blocked.has(r.authorPersonId)));
}

// ---------------------------------------------------------------- read state (device-local)

export function lastRead(db: DbOrTx, groupId: string): string {
  return getSetting(db, LAST_READ_KEY(groupId)) ?? '';
}

/** Mark everything up to `at` (default: now) as read in this group. Never moves backwards. */
export function markRead(db: DbOrTx, groupId: string, at: string = nowIso()) {
  if (at > lastRead(db, groupId)) setSetting(db, LAST_READ_KEY(groupId), at);
}

/** Live messages from other (unblocked) people newer than this group's last-read mark. */
export function unreadCount(db: DbOrTx, groupId: string): number {
  const blocked = listBlocked(db);
  const me = getSelfPersonId(db);
  const conds = [eq(messages.groupId, groupId), isNull(messages.deletedAt), ne(messages.authorPersonId, me), gt(messages.createdAt, lastRead(db, groupId))];
  if (blocked.length) conds.push(sql`${messages.authorPersonId} NOT IN (${sql.join(blocked.map((b) => sql`${b}`), sql`, `)})`);
  return db.get<{ n: number }>(sql`SELECT COUNT(*) AS n FROM ${messages} WHERE ${and(...conds)}`)?.n ?? 0;
}

/** Unread counts per live group (only groups with unread messages appear). */
export function unreadByGroup(db: DbOrTx): Map<string, number> {
  const out = new Map<string, number>();
  for (const g of db.select({ id: groups.id }).from(groups).where(isNull(groups.deletedAt)).all()) {
    const n = unreadCount(db, g.id);
    if (n) out.set(g.id, n);
  }
  return out;
}

export function totalUnread(db: DbOrTx): number {
  let n = 0;
  for (const v of unreadByGroup(db).values()) n += v;
  return n;
}

// ---------------------------------------------------------------- blocking (device-local)

export function listBlocked(db: DbOrTx): string[] {
  try {
    const v = JSON.parse(getSetting(db, BLOCKED_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function blockPerson(db: AppDB, personId: string) {
  if (personId === getSelfPersonId(db)) return;
  const list = new Set(listBlocked(db));
  list.add(personId);
  setSetting(db, BLOCKED_KEY, JSON.stringify([...list]));
  emitChange('messages', 'settings');
}

export function unblockPerson(db: AppDB, personId: string) {
  setSetting(db, BLOCKED_KEY, JSON.stringify(listBlocked(db).filter((p) => p !== personId)));
  emitChange('messages', 'settings');
}

/** Blocked people with their names, for Settings → Privacy & security. */
export function blockedPeople(db: DbOrTx): { id: string; name: string }[] {
  const ids = listBlocked(db);
  if (!ids.length) return [];
  const names = new Map(db.select({ id: people.id, name: people.displayName }).from(people).where(inArray(people.id, ids)).all().map((p) => [p.id, p.name]));
  return ids.map((id) => ({ id, name: names.get(id) ?? 'Someone' }));
}

// ---------------------------------------------------------------- reports (device-local record)

export interface LocalReport {
  messageId: string;
  reason: ReportReason;
  note: string | null;
  at: string;
  /** True once the server accepted it (sync signed in). */
  sent: boolean;
}

export function listReports(db: DbOrTx): LocalReport[] {
  try {
    const v = JSON.parse(getSetting(db, REPORTS_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? (v as LocalReport[]) : [];
  } catch {
    return [];
  }
}

/** Records a report on this device (the server copy is sent by features/chat/report.ts). */
export function recordReport(db: AppDB, messageId: string, reason: ReportReason, note: string | null, sent: boolean): LocalReport {
  const r: LocalReport = { messageId, reason, note: note?.trim() || null, at: nowIso(), sent };
  const list = listReports(db).filter((x) => x.messageId !== messageId);
  list.push(r);
  setSetting(db, REPORTS_KEY, JSON.stringify(list.slice(-200)));
  return r;
}

export function getMessage(db: DbOrTx, id: string): Message | undefined {
  return db.select().from(messages).where(eq(messages.id, id)).get();
}
