/**
 * "Asha added “Dinner” · ₹2,640" notifications: what other members did in shared groups, read from
 * the synced activity log. Pure over the local DB (no Expo imports) so it is unit-tested;
 * service.ts posts the result.
 *
 * - A device-local watermark (highest server_seq considered) makes each change notify at most once.
 * - The first run, and any change of who "me" is (joining a group from an invite, a second phone),
 *   only moves the watermark: the history that arrives with it is not news.
 * - Never for your own changes, or for the group on screen. Old changes (a friend's phone that was
 *   offline for days, a permission granted late) are skipped.
 * - In quiet hours nothing is raised and the watermark waits.
 */
import { format, parseISO } from 'date-fns';
import { and, asc, desc, eq, gt, isNotNull, ne } from 'drizzle-orm';
import { getSelfPersonId, getSetting, setSetting } from '../../db/repo/common';
import { getExpense } from '../../db/repo/expenses';
import { activityLog, groups, people, settlements } from '../../db/schema';
import type { AppDB } from '../../db/types';
import { formatMoney } from '../../domain/money';
import { shiftOutOfQuietHours, type NotificationPrefs } from './planner';

type ActivityLog = typeof activityLog.$inferSelect;

export const CHANGES_MARK_KEY = 'changes_notified';
const MAX_AGE_MS = 3 * 24 * 3600_000;
/** Lines shown in one notification; the rest is counted in its title. */
const MAX_LINES = 4;

export interface ChangeNotice {
  /** Stable per batch, so posting it twice shows one notification. */
  id: string;
  groupId: string;
  title: string;
  body: string;
  url: string;
}

interface Mark {
  me: string;
  seq: number;
}

function readMark(db: AppDB): Mark | null {
  try {
    const m = JSON.parse(getSetting(db, CHANGES_MARK_KEY) ?? 'null') as Mark | null;
    return m && typeof m.me === 'string' && Number.isFinite(m.seq) ? m : null;
  } catch {
    return null;
  }
}

export function collectChangeNotices(db: AppDB, prefs: NotificationPrefs, now: Date, activeGroupId: string | null): ChangeNotice[] {
  const me = getSelfPersonId(db);
  const top = db.select({ s: activityLog.serverSeq }).from(activityLog).orderBy(desc(activityLog.serverSeq)).limit(1).get()?.s ?? 0;
  const mark = readMark(db);
  if (!mark || mark.me !== me) {
    setSetting(db, CHANGES_MARK_KEY, JSON.stringify({ me, seq: top }));
    return [];
  }
  if (top <= mark.seq) return [];
  if (prefs.changes && prefs.quiet.enabled && shiftOutOfQuietHours(now, prefs.quiet).getTime() !== now.getTime()) return [];
  setSetting(db, CHANGES_MARK_KEY, JSON.stringify({ me, seq: top }));
  if (!prefs.changes) return [];

  const oldest = new Date(now.getTime() - MAX_AGE_MS).toISOString();
  const rows = db
    .select({ a: activityLog, actor: people.displayName, groupName: groups.name, groupDeleted: groups.deletedAt })
    .from(activityLog)
    .innerJoin(groups, eq(groups.id, activityLog.groupId))
    .innerJoin(people, eq(people.id, activityLog.actorPersonId))
    .where(and(gt(activityLog.serverSeq, mark.seq), isNotNull(activityLog.actorPersonId), ne(activityLog.actorPersonId, me), gt(activityLog.createdAt, oldest)))
    .orderBy(asc(activityLog.createdAt), asc(activityLog.id))
    .all();

  const byGroup = new Map<string, { name: string; entries: Map<string, { first: ActivityLog; last: ActivityLog; actor: string }> }>();
  for (const r of rows) {
    const gid = r.a.groupId!;
    if (gid === activeGroupId) continue;
    // A deleted group has one piece of news: that it was deleted.
    if (r.groupDeleted && !(r.a.entityType === 'group' && r.a.action === 'delete')) continue;
    const g = byGroup.get(gid) ?? { name: r.groupName, entries: new Map() };
    // Several edits of one entry are one line: what it is now, and who touched it last.
    const key = `${r.a.entityType}:${r.a.entityId}`;
    const seen = g.entries.get(key);
    g.entries.delete(key); // re-insert, so the newest change comes last
    g.entries.set(key, { first: seen?.first ?? r.a, last: r.a, actor: r.actor });
    byGroup.set(gid, g);
  }

  const notices: ChangeNotice[] = [];
  for (const [groupId, g] of byGroup) {
    // Added and deleted again before we heard of it: nothing to tell.
    const entries = [...g.entries.values()].filter((e) => !(e.first.action === 'create' && e.last.action === 'delete'));
    if (!entries.length) continue;
    const lines = entries.map((e) => describe(db, me, e)).reverse();
    notices.push({
      id: `change:${groupId}:${top}`,
      groupId,
      title: lines.length === 1 ? g.name : `${lines.length} changes in ${g.name}`,
      body: lines.slice(0, MAX_LINES).join('\n'),
      url: entries.length === 1 && entries[0].last.action === 'delete' && entries[0].last.entityType === 'group' ? '/groups' : `/group/${groupId}`,
    });
  }
  return notices;
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** One line, from my point of view. */
function describe(db: AppDB, me: string, { first, last, actor }: { first: ActivityLog; last: ActivityLog; actor: string }): string {
  if (last.entityType === 'expense') {
    const e = getExpense(db, last.entityId);
    const created = first.action === 'create';
    let what = lowerFirst(created && last.action === 'update' ? first.summary : last.summary);
    if (e && !e.deletedAt) {
      const amount = formatMoney(Math.abs(e.amountMinor), e.currency);
      const kind = e.amountMinor < 0 ? 'discount ' : '';
      const before = created ? null : amountBefore(first);
      if (created) what = `added ${kind}“${e.description}” · ${amount}`;
      else if (last.action === 'update' && before !== null && before !== e.amountMinor) what = `changed ${kind}“${e.description}” from ${formatMoney(Math.abs(before), e.currency)} to ${amount}`;
      const mine = e.splits.find((s) => s.personId === me)?.amountMinor ?? 0;
      return `${actor} ${what}. ${mine ? `Your share ${formatMoney(Math.abs(mine), e.currency)}.` : 'You’re not in it.'}`;
    }
    return `${actor} ${what}`;
  }
  if (last.entityType === 'settlement') {
    const s = db.select().from(settlements).where(eq(settlements.id, last.entityId)).get();
    if (s && !s.deletedAt) {
      const name = (id: string) => (id === me ? 'you' : (db.select({ n: people.displayName }).from(people).where(eq(people.id, id)).get()?.n ?? 'someone'));
      const from = s.fromPersonId === me ? 'You' : name(s.fromPersonId);
      const before = first.action === 'update' ? rowBefore(first) : null;
      if (before) {
        const what = `“${from} ${s.kind === 'deposit' ? `gave ${name(s.toPersonId)} a deposit` : `paid ${name(s.toPersonId)}`}”`;
        const now = formatMoney(s.amountMinor, s.currency);
        return typeof before.amountMinor === 'number' && before.amountMinor !== s.amountMinor
          ? `${actor} changed ${what} from ${formatMoney(before.amountMinor, s.currency)} to ${now}`
          : `${actor} changed ${what} · ${now}, on ${format(parseISO(s.settledOn), 'd MMM')}`;
      }
      const text = `${from} paid ${name(s.toPersonId)} ${formatMoney(s.amountMinor, s.currency)}${s.kind === 'deposit' ? ' as a deposit' : ''}`;
      return s.fromPersonId === last.actorPersonId ? text : `${text}, noted by ${actor}`;
    }
    return `${actor} ${lowerFirst(last.summary)}`;
  }
  return `${actor} ${lowerFirst(last.summary)}`;
}

/** The entry as it was before a logged change. */
function rowBefore(a: ActivityLog): Record<string, unknown> | null {
  try {
    const row: unknown = JSON.parse(a.beforeJson ?? 'null');
    return row && typeof row === 'object' ? (row as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function amountBefore(a: ActivityLog): number | null {
  const n = rowBefore(a)?.amountMinor;
  return typeof n === 'number' ? n : null;
}

// The group currently on screen (set by the group page), so it doesn't notify about itself.
let activeGroup: string | null = null;
export const setActiveGroup = (groupId: string | null) => {
  activeGroup = groupId;
};
export const getActiveGroup = () => activeGroup;
