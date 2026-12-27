/**
 * Which "New message in <group>" notifications a sync should raise. Pure over the local DB (no
 * Expo imports) so it is unit-tested; service.ts posts the result.
 *
 * - A device-local watermark (highest server_seq already considered) makes each message notify at
 *   most once, whatever its created_at (a friend's offline message can arrive hours later).
 * - The very first run, and joining from an invite, only sets the watermark: neither floods you.
 * - Never for your own messages, deleted ones, blocked people, read ones or the chat on screen.
 * - Inside quiet hours nothing is raised and the watermark waits, so the next sync after quiet
 *   hours reports what is still unread.
 */
import { and, desc, eq, gt, isNull, ne } from 'drizzle-orm';
import { getSelfPersonId, getSetting, setSetting } from '../../db/repo/common';
import { lastRead, listBlocked } from '../../db/repo/messages';
import { groups, messages, people } from '../../db/schema';
import type { AppDB } from '../../db/types';
import { shiftOutOfQuietHours, type NotificationPrefs } from '../notifications/planner';

const WATERMARK_KEY = 'chat_notified_seq';
/** Whose watermark it is: joining a group from an invite changes who "me" is and brings old messages along. */
const WATERMARK_ME_KEY = 'chat_notified_me';

export interface MessageNotice {
  groupId: string;
  title: string;
  body: string;
  url: string;
}

export const chatUrl = (groupId: string) => `/group/${groupId}?tab=chat`;

function clip(s: string, n: number) {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
}

export function collectMessageNotices(db: AppDB, prefs: NotificationPrefs, now: Date, activeGroupId: string | null): MessageNotice[] {
  const top = db.select({ s: messages.serverSeq }).from(messages).orderBy(desc(messages.serverSeq)).limit(1).get()?.s ?? 0;
  const me = getSelfPersonId(db);
  const stored = getSetting(db, WATERMARK_KEY);
  const storedMe = getSetting(db, WATERMARK_ME_KEY);
  if (storedMe !== me) setSetting(db, WATERMARK_ME_KEY, me);
  if (stored === undefined || (storedMe !== undefined && storedMe !== me)) {
    setSetting(db, WATERMARK_KEY, String(top));
    return [];
  }
  const mark = Number(stored) || 0;
  if (top <= mark) return [];
  if (prefs.messages && prefs.quiet.enabled && shiftOutOfQuietHours(now, prefs.quiet).getTime() !== now.getTime()) return [];
  setSetting(db, WATERMARK_KEY, String(top));
  if (!prefs.messages) return [];

  const blocked = new Set(listBlocked(db));
  const rows = db
    .select({ m: messages, author: people.displayName, groupName: groups.name, groupDeleted: groups.deletedAt })
    .from(messages)
    .innerJoin(groups, eq(groups.id, messages.groupId))
    .leftJoin(people, eq(people.id, messages.authorPersonId))
    .where(and(gt(messages.serverSeq, mark), ne(messages.authorPersonId, me), isNull(messages.deletedAt)))
    .orderBy(messages.createdAt)
    .all();

  const byGroup = new Map<string, { name: string; items: { author: string; body: string; comment: boolean }[] }>();
  for (const r of rows) {
    const gid = r.m.groupId;
    if (r.groupDeleted || gid === activeGroupId || blocked.has(r.m.authorPersonId)) continue;
    if (r.m.createdAt <= lastRead(db, gid)) continue;
    const g = byGroup.get(gid) ?? { name: r.groupName, items: [] };
    g.items.push({ author: r.author ?? 'Someone', body: r.m.body, comment: !!r.m.expenseId });
    byGroup.set(gid, g);
  }
  return [...byGroup.entries()].map(([groupId, g]) => {
    const last = g.items[g.items.length - 1];
    const n = g.items.length;
    return {
      groupId,
      title: n === 1 ? `New ${last.comment ? 'comment' : 'message'} in ${g.name}` : `${n} new messages in ${g.name}`,
      body: clip(`${last.author}: ${last.body}`, 140),
      url: chatUrl(groupId),
    };
  });
}

// The chat currently on screen (set by ChatTab), so it doesn't notify about itself.
let activeChat: string | null = null;
export const setActiveChat = (groupId: string | null) => {
  activeChat = groupId;
};
export const getActiveChat = () => activeChat;
