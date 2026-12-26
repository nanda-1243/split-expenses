import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { saveExpense } from '../src/db/repo/expenses';
import { createGroup, listGroupMembers } from '../src/db/repo/groups';
import {
  blockPerson,
  blockedPeople,
  deleteMessage,
  editMessage,
  listExpenseComments,
  listGroupMessages,
  listReports,
  markRead,
  MAX_MESSAGE_LENGTH,
  MessageRuleError,
  recordReport,
  sendMessage,
  totalUnread,
  unblockPerson,
  unreadByGroup,
  unreadCount,
} from '../src/db/repo/messages';
import { messages } from '../src/db/schema';
import { exportBackup } from '../src/db/repo/backup';
import { eraseLocalDataAndReset } from '../src/sync/account';
import { collectMessageNotices } from '../src/features/chat/notify';
import { clockTime, dayLabel } from '../src/features/chat/format';
import { DEFAULT_PREFS } from '../src/features/notifications/planner';
import { makeDb } from './helpers';

function setup() {
  const { db, me } = makeDb();
  const groupId = createGroup(db, { name: 'Flat', type: 'home', newMembers: [{ displayName: 'Asha' }, { displayName: 'Ravi' }] });
  const members = listGroupMembers(db, groupId);
  const asha = members.find((m) => m.displayName === 'Asha')!.id;
  const ravi = members.find((m) => m.displayName === 'Ravi')!.id;
  /** A message as if it had arrived from another phone. */
  const incoming = (author: string, body: string, createdAt: string, expenseId: string | null = null) => {
    const id = `m-${author}-${createdAt}`;
    db.insert(messages).values({ id, groupId, expenseId, authorPersonId: author, body, createdAt, updatedAt: createdAt, dirty: 0, serverSeq: 1 }).run();
    return id;
  };
  return { db, me, groupId, asha, ravi, incoming };
}

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof MessageRuleError ? e.code : String(e);
  }
  return 'OK';
};

describe('messages repo', () => {
  it('sends trimmed messages as the self person, dirty for sync, and refuses blank or over-long ones', () => {
    const { db, me, groupId } = setup();
    const id = sendMessage(db, { groupId, body: '  Rent paid  \r\n' });
    const row = db.select().from(messages).where(eq(messages.id, id)).get()!;
    expect([row.body, row.authorPersonId, row.dirty, row.rev, row.expenseId]).toEqual(['Rent paid', me, 1, 1, null]);
    expect(code(() => sendMessage(db, { groupId, body: '   \n ' }))).toBe('EMPTY');
    expect(code(() => sendMessage(db, { groupId, body: 'x'.repeat(MAX_MESSAGE_LENGTH + 1) }))).toBe('TOO_LONG');
    expect(code(() => sendMessage(db, { groupId, body: 'x'.repeat(MAX_MESSAGE_LENGTH) }))).toBe('OK');
  });

  it('only the author edits or deletes; delete clears the body and bumps rev', () => {
    const { db, groupId, asha, incoming } = setup();
    const mine = sendMessage(db, { groupId, body: 'hello' });
    const theirs = incoming(asha, 'hi', '2026-12-20T10:00:00.000Z');
    expect(code(() => editMessage(db, theirs, 'changed'))).toBe('NOT_AUTHOR');
    expect(code(() => deleteMessage(db, theirs))).toBe('NOT_AUTHOR');
    expect(code(() => editMessage(db, 'nope', 'x'))).toBe('NOT_FOUND');

    db.update(messages).set({ dirty: 0 }).where(eq(messages.id, mine)).run();
    editMessage(db, mine, 'hello all');
    let row = db.select().from(messages).where(eq(messages.id, mine)).get()!;
    expect([row.body, row.rev, row.dirty, row.editedAt !== null]).toEqual(['hello all', 2, 1, true]);
    editMessage(db, mine, 'hello all'); // unchanged: no new revision
    expect(db.select().from(messages).where(eq(messages.id, mine)).get()!.rev).toBe(2);

    deleteMessage(db, mine);
    row = db.select().from(messages).where(eq(messages.id, mine)).get()!;
    expect([row.body, row.rev, row.deletedAt !== null]).toEqual(['', 3, true]);
    expect(code(() => editMessage(db, mine, 'again'))).toBe('DELETED');
    const item = listGroupMessages(db, groupId).find((m) => m.id === mine)!;
    expect([item.deleted, item.body, item.authorName, item.mine]).toEqual([true, '', 'You', true]);
  });

  it('timeline is oldest-first, pages backwards in 50s, and labels expense comments', () => {
    const { db, me, groupId, asha, incoming } = setup();
    const r = saveExpense(db, {
      groupId,
      description: 'Groceries',
      categoryId: 'cat_food',
      currency: 'INR',
      amountMinor: 1200,
      spentOn: '2026-12-20',
      payers: [{ personId: me, amountMinor: 1200 }],
      splitType: 'equal',
      splitInputs: [{ personId: me }, { personId: asha }],
    });
    if (!r.ok) throw new Error('save failed');
    for (let i = 0; i < 60; i++) incoming(asha, `msg ${i}`, `2026-12-20T10:${String(i).padStart(2, '0')}:00.000Z`);
    incoming(asha, 'too pricey?', '2026-12-20T11:30:00.000Z', r.value.id);

    const page1 = listGroupMessages(db, groupId);
    expect(page1).toHaveLength(50);
    expect(page1.at(-1)!.body).toBe('too pricey?');
    expect(page1.at(-1)!.expenseDescription).toBe('Groceries');
    expect(page1[0].body).toBe('msg 11');
    const page2 = listGroupMessages(db, groupId, { before: page1[0].createdAt });
    expect(page2.map((m) => m.body)).toEqual(Array.from({ length: 11 }, (_, i) => `msg ${i}`));
    expect(page2[0].authorName).toBe('Asha');

    expect(listExpenseComments(db, r.value.id).map((m) => m.body)).toEqual(['too pricey?']);
  });

  it('unread counts others’ live messages after the last-read mark, per group and in total', () => {
    const { db, groupId, asha, ravi, incoming } = setup();
    const other = createGroup(db, { name: 'Trip', type: 'trip', newMembers: [] });
    incoming(asha, 'one', '2026-12-20T10:00:00.000Z');
    const two = incoming(ravi, 'two', '2026-12-20T11:00:00.000Z');
    sendMessage(db, { groupId: other, body: 'note to self' });
    expect(unreadCount(db, groupId)).toBe(2);
    expect(unreadCount(db, other)).toBe(0); // own messages are never unread
    expect([...unreadByGroup(db).entries()]).toEqual([[groupId, 2]]);
    db.update(messages).set({ deletedAt: '2026-12-20T12:00:00.000Z', body: '' }).where(eq(messages.id, two)).run();
    expect(totalUnread(db)).toBe(1);
    markRead(db, groupId, '2026-12-20T10:30:00.000Z');
    expect(unreadCount(db, groupId)).toBe(0);
    markRead(db, groupId, '2026-12-01T00:00:00.000Z'); // never moves backwards
    incoming(asha, 'three', '2026-12-20T10:45:00.000Z');
    expect(unreadCount(db, groupId)).toBe(1);
  });

  it('blocking hides a person’s messages and unread on this phone only, and is reversible', () => {
    const { db, me, groupId, asha, ravi, incoming } = setup();
    incoming(asha, 'spam spam', '2026-12-20T10:00:00.000Z');
    incoming(ravi, 'hello', '2026-12-20T10:01:00.000Z');
    blockPerson(db, asha);
    blockPerson(db, me); // you cannot block yourself
    expect(blockedPeople(db)).toEqual([{ id: asha, name: 'Asha' }]);
    expect(listGroupMessages(db, groupId).map((m) => m.body)).toEqual(['hello']);
    expect(unreadCount(db, groupId)).toBe(1);
    expect(db.select().from(messages).all()).toHaveLength(2); // nothing deleted, nothing synced
    unblockPerson(db, asha);
    expect(listGroupMessages(db, groupId)).toHaveLength(2);
  });

  it('reports are recorded locally (one per message), exported in backups and erased with local data', () => {
    const { db, groupId, asha, incoming } = setup();
    const id = incoming(asha, 'rude', '2026-12-20T10:00:00.000Z');
    recordReport(db, id, 'abuse', '  ', false);
    recordReport(db, id, 'spam', 'actually spam', true);
    expect(listReports(db).map((r) => [r.messageId, r.reason, r.note, r.sent])).toEqual([[id, 'spam', 'actually spam', true]]);
    sendMessage(db, { groupId, body: 'mine' });
    expect(exportBackup(db).messages).toHaveLength(2);
    blockPerson(db, asha);
    eraseLocalDataAndReset(db);
    expect(db.select().from(messages).all()).toHaveLength(0);
    expect([listReports(db), blockedPeople(db)]).toEqual([[], []]);
  });
});

describe('new-message notices', () => {
  const at = (hhmm: string) => new Date(`2026-12-20T${hhmm}:00`); // local time
  const prefsOn = { ...DEFAULT_PREFS, quiet: { enabled: true, start: '22:00', end: '08:00' } };
  const arrive = (db: ReturnType<typeof setup>['db'], groupId: string, author: string, body: string, seq: number, createdAt: string, expenseId: string | null = null) =>
    db.insert(messages).values({ id: `n${seq}`, groupId, expenseId, authorPersonId: author, body, createdAt, updatedAt: createdAt, dirty: 0, serverSeq: seq }).run();

  it('first run only sets the watermark; later arrivals notify once per group, newest text in the body', () => {
    const { db, groupId, asha, ravi } = setup();
    arrive(db, groupId, asha, 'old news', 1, '2026-12-19T10:00:00.000Z');
    expect(collectMessageNotices(db, prefsOn, at('12:00'), null)).toEqual([]);
    arrive(db, groupId, asha, 'Booked the villa', 2, '2026-12-20T10:00:00.000Z');
    arrive(db, groupId, ravi, 'Nice!   Paying\nnow', 3, '2026-12-20T10:01:00.000Z');
    expect(collectMessageNotices(db, prefsOn, at('12:00'), null)).toEqual([
      { groupId, title: '2 new messages in Flat', body: 'Ravi: Nice! Paying now', url: `/group/${groupId}?tab=chat` },
    ]);
    expect(collectMessageNotices(db, prefsOn, at('12:05'), null)).toEqual([]); // never twice
  });

  it('skips own, deleted, blocked, already-read messages and the chat on screen', () => {
    const { db, me, groupId, asha, ravi } = setup();
    collectMessageNotices(db, prefsOn, at('12:00'), null);
    arrive(db, groupId, me, 'from my other phone', 1, '2026-12-20T10:00:00.000Z');
    arrive(db, groupId, ravi, 'blocked', 2, '2026-12-20T10:00:00.000Z');
    blockPerson(db, ravi);
    expect(collectMessageNotices(db, prefsOn, at('12:00'), null)).toEqual([]);
    arrive(db, groupId, asha, 'on screen', 3, '2026-12-20T10:02:00.000Z');
    expect(collectMessageNotices(db, prefsOn, at('12:00'), groupId)).toEqual([]);
    markRead(db, groupId, '2026-12-20T11:00:00.000Z');
    arrive(db, groupId, asha, 'read already', 4, '2026-12-20T10:30:00.000Z');
    expect(collectMessageNotices(db, prefsOn, at('12:00'), null)).toEqual([]);
    arrive(db, groupId, asha, 'a comment', 5, '2026-12-20T11:30:00.000Z', 'some-expense');
    expect(collectMessageNotices(db, prefsOn, at('12:00'), null).map((n) => n.title)).toEqual(['New comment in Flat']);
  });

  it('waits out quiet hours, and the pref turns it off without a backlog', () => {
    const { db, groupId, asha } = setup();
    collectMessageNotices(db, prefsOn, at('12:00'), null);
    arrive(db, groupId, asha, 'late night', 1, '2026-12-20T17:00:00.000Z');
    expect(collectMessageNotices(db, prefsOn, at('23:00'), null)).toEqual([]);
    expect(collectMessageNotices(db, prefsOn, at('08:30'), null)).toHaveLength(1);
    arrive(db, groupId, asha, 'muted', 2, '2026-12-20T18:00:00.000Z');
    expect(collectMessageNotices(db, { ...prefsOn, messages: false }, at('12:00'), null)).toEqual([]);
    expect(collectMessageNotices(db, prefsOn, at('12:00'), null)).toEqual([]); // no backlog after re-enabling
  });
});

describe('chat time labels', () => {
  it('formats clock times and day separators in local time', () => {
    const now = new Date(2026, 11, 27, 15, 0);
    expect(clockTime(new Date(2026, 11, 27, 0, 5).toISOString())).toBe('12:05 am');
    expect(clockTime(new Date(2026, 11, 27, 21, 9).toISOString())).toBe('9:09 pm');
    expect(dayLabel(new Date(2026, 11, 27, 1).toISOString(), now)).toBe('Today');
    expect(dayLabel(new Date(2026, 11, 26, 23).toISOString(), now)).toBe('Yesterday');
    expect(dayLabel(new Date(2026, 11, 2).toISOString(), now)).toBe('2 Dec');
    expect(dayLabel(new Date(2025, 0, 2).toISOString(), now)).toBe('2 Jan 2025');
    expect(clockTime('nonsense')).toBe('');
  });
});
