/**
 * In-memory server with the protocol's semantics: one global seq, LWW by (rev, updated_at) with
 * ties to the server, per-row stale/rejected, RLS-equivalent visibility, person aliases, and
 * invites with merge. Used by tests; also handy as a dev loopback.
 *
 * Mirrors supabase/migrations/*_sync.sql. When the two disagree, the SQL is the authority and this
 * file is the bug; test/sync-pg.test.ts runs the same scenarios against real Postgres.
 */
import type { ClaimResult, ExpenseDoc, GroupInviteStatus, InviteMember, InvitePreview, InviteResult, PersonAlias, PullChange, PullResult, PushChanges, PushResult, PushResultItem, RegisterResult, Row, RowTable, SyncTable, SyncTransport } from './protocol';
import { ROW_TABLES } from './protocol';

type SRow = Row & { owner_user_id?: string | null; server_seq: number };
interface SExpense {
  expense: SRow;
  payers: ExpenseDoc['payers'];
  splits: ExpenseDoc['splits'];
}

const ms = (v: unknown) => {
  const n = new Date(String(v ?? '')).getTime();
  return Number.isNaN(n) ? 0 : n;
};
const newer = (a: Row, b: Row) => {
  // true when `a` is strictly newer than `b`
  const ar = Number(a.rev ?? 0);
  const br = Number(b.rev ?? 0);
  return ar !== br ? ar > br : ms(a.updated_at) > ms(b.updated_at);
};
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const PERSON_COLS: Partial<Record<SyncTable, string[]>> = {
  group_members: ['person_id'],
  settlements: ['from_person_id', 'to_person_id', 'created_by'],
  groups: ['created_by'],
  people: ['created_by'],
  incomes: ['created_by'],
  recurring_rules: ['created_by'],
  activity_log: ['actor_person_id'],
  messages: ['author_person_id'],
};

/** What a pull without a table list returns: the row tables builds up to 30 know. */
const OLD_BUILD_TABLES: readonly RowTable[] = ['people', 'groups', 'group_members', 'categories', 'recurring_rules', 'settlements', 'incomes', 'rules', 'budgets', 'activity_log', 'messages'];

class Rejected extends Error {}

export class FakeServer {
  seq = 0;
  readonly rows: Record<RowTable, Map<string, SRow>> = Object.fromEntries(ROW_TABLES.map((t) => [t, new Map()])) as never;
  readonly expenses = new Map<string, SExpense>();
  readonly aliases: PersonAlias[] = [];
  /** person_id null: a link for the whole group. */
  private readonly invites = new Map<string, { group_id: string; person_id: string | null; by: string; expires: number; usedBy: string | null; revoked: boolean }>();
  private tokenN = 0;

  constructor(systemCategoryIds: string[] = []) {
    for (const id of systemCategoryIds) {
      this.rows.categories.set(id, { id, name: id, icon: '•', color: '#000', kind: id.startsWith('inc_') ? 'income' : 'expense', is_system: true, rev: 1, updated_at: '1970-01-01T00:00:00.000Z', server_seq: 0, owner_user_id: null });
    }
  }

  /** `oldBuild`: pull the way builds up to 30 do, without saying which tables the app knows. */
  transport(uid: string, oldBuild = false): SyncTransport {
    return {
      register: async (self) => this.register(uid, self),
      push: async (c) => this.push(uid, clone(c)),
      pull: async (cursor, max) => this.pull(uid, cursor, max, oldBuild ? undefined : ROW_TABLES),
      createInvite: async (g, p) => this.createInvite(uid, g, p),
      createGroupInvite: async (g) => this.createGroupInvite(uid, g),
      previewInvite: async (t) => this.previewInvite(uid, t),
      claimInvite: async (t) => this.claimInvite(uid, t),
      claimGroupInvite: async (t, p) => this.claimGroupInvite(uid, t, p),
      groupInviteStatus: async (g) => this.groupInviteStatus(uid, g),
      revokeGroupInvites: async (g) => this.revokeGroupInvites(uid, g),
    };
  }

  // ---------------------------------------------------------------- RLS equivalents
  private myPersonIds(uid: string) {
    return new Set([...this.rows.people.values()].filter((p) => p.user_id === uid && !p.deleted_at).map((p) => p.id));
  }
  isGroupMember(uid: string, gid: string | null | undefined): boolean {
    if (!gid) return false;
    const mine = this.myPersonIds(uid);
    for (const m of this.rows.group_members.values()) if (m.group_id === gid && !m.deleted_at && mine.has(String(m.person_id))) return true;
    return this.rows.groups.get(gid)?.owner_user_id === uid;
  }
  private canAccess(uid: string, gid: unknown, owner: unknown) {
    return gid ? this.isGroupMember(uid, String(gid)) : owner === uid;
  }
  private canSeeRow(uid: string, t: RowTable, r: SRow): boolean {
    switch (t) {
      case 'people':
        return (
          r.user_id === uid ||
          r.owner_user_id === uid ||
          [...this.rows.group_members.values()].some((m) => m.person_id === r.id && this.isGroupMember(uid, String(m.group_id)))
        );
      case 'groups':
      case 'expense_orders':
        return this.isGroupMember(uid, r.id);
      case 'group_members':
        return this.isGroupMember(uid, String(r.group_id));
      case 'categories':
        return !!r.is_system || r.owner_user_id === uid || [...this.expenses.values()].some((e) => e.expense.category_id === r.id && this.canSeeExpense(uid, e));
      case 'settlements':
      case 'activity_log':
        return this.canAccess(uid, r.group_id, r.owner_user_id);
      case 'messages':
        return this.isGroupMember(uid, String(r.group_id));
      default:
        return r.owner_user_id === uid; // incomes, rules, recurring_rules
    }
  }
  private canSeeExpense(uid: string, e: SExpense) {
    return this.canAccess(uid, e.expense.group_id, e.expense.owner_user_id);
  }

  private resolve(id: unknown): unknown {
    let cur = id;
    for (let i = 0; i < 10; i++) {
      const a = this.aliases.find((x) => x.old_id === cur);
      if (!a) return cur;
      cur = a.new_id;
    }
    return cur;
  }

  // ---------------------------------------------------------------- register
  register(uid: string, self: Row): RegisterResult {
    const canon = [...this.rows.people.values()].find((p) => p.user_id === uid && !p.deleted_at);
    if (canon) return { person_id: canon.id, remapped: canon.id !== self.id };
    const existing = this.rows.people.get(self.id);
    if (existing && existing.user_id && existing.user_id !== uid) throw new Error('person belongs to another account');
    this.rows.people.set(self.id, { ...(existing ?? {}), ...self, user_id: uid, owner_user_id: existing?.owner_user_id ?? uid, server_seq: ++this.seq } as SRow);
    return { person_id: self.id, remapped: false };
  }

  // ---------------------------------------------------------------- push
  push(uid: string, changes: PushChanges): PushResult {
    const results: PushResultItem[] = [];
    for (const t of ROW_TABLES) for (const r of changes.rows[t] ?? []) results.push(this.applyRow(uid, t, r));
    for (const d of changes.expenses ?? []) results.push(this.applyExpense(uid, d));
    return { results };
  }

  private exists(t: RowTable, id: unknown) {
    return typeof id === 'string' && this.rows[t].has(id);
  }

  private checkRefs(t: RowTable, r: Row) {
    const need = (ok: boolean, what: string) => {
      if (!ok) throw new Rejected(`23503: missing ${what}`);
    };
    if (t === 'group_members') {
      need(this.exists('groups', r.group_id), 'group');
      need(this.exists('people', r.person_id), 'person');
    }
    if (t === 'settlements') {
      if (r.group_id) need(this.exists('groups', r.group_id), 'group');
      need(this.exists('people', r.from_person_id) && this.exists('people', r.to_person_id), 'person');
      if (r.from_person_id === r.to_person_id) throw new Rejected('23514: self settlement');
    }
    if (t === 'incomes') need(this.exists('categories', r.category_id), 'category');
    if (t === 'expense_orders') need(this.exists('groups', r.id), 'group');
  }

  private applyRow(uid: string, t: RowTable, incoming: Row): PushResultItem {
    try {
      const r: Row = { ...incoming };
      for (const c of PERSON_COLS[t] ?? []) if (r[c]) r[c] = this.resolve(r[c]);
      delete r.owner_user_id;
      delete r.server_seq;
      const cur = this.rows[t].get(r.id);
      if (t === 'categories' && (r.is_system || cur?.is_system)) return { table: t, id: r.id, status: 'stale', server_seq: cur?.server_seq ?? 0 };
      if (t === 'activity_log') {
        if (cur) return { table: t, id: r.id, status: 'stale', server_seq: cur.server_seq };
        if (!this.canAccess(uid, r.group_id, uid)) throw new Rejected('42501: rls');
        const row = { ...r, owner_user_id: uid, server_seq: ++this.seq } as SRow;
        this.rows[t].set(r.id, row);
        return { table: t, id: r.id, status: 'applied', server_seq: row.server_seq };
      }
      // Authorisation (RLS insert/update policies).
      const owner = cur?.owner_user_id ?? uid;
      const allowed = (() => {
        switch (t) {
          case 'people':
            if (cur) return cur.user_id === uid || (!cur.user_id && (cur.owner_user_id === uid || this.canSeeRow(uid, 'people', cur)));
            return true;
          case 'groups':
            return cur ? this.isGroupMember(uid, r.id) : true;
          case 'expense_orders':
            return this.isGroupMember(uid, r.id);
          case 'group_members':
            return this.isGroupMember(uid, String(r.group_id)) && (!cur || this.isGroupMember(uid, String(cur.group_id)));
          case 'settlements':
            return this.canAccess(uid, r.group_id, owner) && (!cur || this.canAccess(uid, cur.group_id, cur.owner_user_id));
          case 'messages':
            // Mirrors the server: members may post as one of their own people; only the author edits.
            if (cur) return cur.owner_user_id === uid && cur.group_id === r.group_id && cur.author_person_id === r.author_person_id;
            return this.isGroupMember(uid, String(r.group_id)) && this.myPersonIds(uid).has(String(r.author_person_id));
          default:
            return owner === uid;
        }
      })();
      if (!allowed) throw new Rejected('42501: new row violates row-level security policy');
      this.checkRefs(t, r);
      if (cur && !newer(r, cur)) return { table: t, id: r.id, status: 'stale', server_seq: cur.server_seq };
      // user_id is read-only on push: only register/claim set it.
      const row = { ...(cur ?? {}), ...r, user_id: t === 'people' ? (cur?.user_id ?? null) : r.user_id, owner_user_id: owner, server_seq: ++this.seq } as SRow;
      if (t !== 'people') delete row.user_id;
      this.rows[t].set(r.id, row);
      return { table: t, id: r.id, status: 'applied', server_seq: row.server_seq };
    } catch (e) {
      return { table: t, id: incoming.id, status: 'rejected', error: e instanceof Error ? e.message : String(e) };
    }
  }

  private applyExpense(uid: string, doc: ExpenseDoc): PushResultItem {
    const id = doc.expense.id;
    try {
      const ex: Row = { ...doc.expense };
      delete ex.owner_user_id;
      delete ex.server_seq;
      const cur = this.expenses.get(id);
      const owner = cur?.expense.owner_user_id ?? uid;
      if (!this.canAccess(uid, ex.group_id, owner) || (cur && !this.canSeeExpense(uid, cur))) throw new Rejected('42501: rls');
      if (ex.group_id && !this.exists('groups', ex.group_id)) throw new Rejected('23503: missing group');
      if (!this.exists('categories', ex.category_id)) throw new Rejected('23503: missing category');
      const payers = doc.payers.map((p) => ({ ...p, person_id: String(this.resolve(p.person_id)) }));
      const splits = doc.splits.map((s) => ({ ...s, person_id: String(this.resolve(s.person_id)) }));
      for (const p of [...payers, ...splits]) if (!this.exists('people', p.person_id)) throw new Rejected('23503: missing person');
      if (!ex.deleted_at) {
        const sum = (xs: { amount_minor: number }[]) => xs.reduce((a, x) => a + Number(x.amount_minor), 0);
        if (sum(payers) !== Number(ex.amount_minor) || sum(splits) !== Number(ex.amount_minor)) throw new Rejected('23514: sums');
      }
      if (cur && !newer(ex, cur.expense)) {
        this.rows.activity_log.set(`stale-${++this.tokenN}`, {
          id: `stale-${this.tokenN}`,
          entity_type: 'expense',
          entity_id: id,
          group_id: cur.expense.group_id ?? null,
          action: 'update',
          summary: 'Concurrent edit discarded (server version newer)',
          owner_user_id: uid,
          created_at: new Date().toISOString(),
          server_seq: ++this.seq,
        } as SRow);
        return { table: 'expenses', id, status: 'stale', server_seq: cur.expense.server_seq };
      }
      // Not in the push: the phone doesn't know about times, or knows none. Keep ours.
      const spent_time = ('spent_time' in ex ? ex.spent_time : cur?.expense.spent_time) || null;
      const expense = { ...ex, spent_time, owner_user_id: owner, server_seq: ++this.seq } as SRow;
      this.expenses.set(id, { expense, payers, splits });
      return { table: 'expenses', id, status: 'applied', server_seq: expense.server_seq };
    } catch (e) {
      return { table: 'expenses', id, status: 'rejected', error: e instanceof Error ? e.message : String(e) };
    }
  }

  // ---------------------------------------------------------------- pull
  pull(uid: string, cursor: number, max: number, tables: readonly RowTable[] = OLD_BUILD_TABLES): PullResult {
    type Item = { seq: number; change?: PullChange; alias?: PersonAlias };
    const items: Item[] = [];
    for (const t of ROW_TABLES) {
      if (!tables.includes(t)) continue;
      for (const r of this.rows[t].values()) {
        if (r.server_seq > cursor && this.canSeeRow(uid, t, r)) items.push({ seq: r.server_seq, change: { table: t, server_seq: r.server_seq, row: clone(r) } });
      }
    }
    for (const e of this.expenses.values()) {
      if (e.expense.server_seq > cursor && this.canSeeExpense(uid, e)) {
        items.push({ seq: e.expense.server_seq, change: { table: 'expenses', server_seq: e.expense.server_seq, doc: clone({ expense: e.expense, payers: e.payers, splits: e.splits }) as unknown as ExpenseDoc } });
      }
    }
    for (const a of this.aliases) if (a.server_seq > cursor) items.push({ seq: a.server_seq, alias: a });
    items.sort((a, b) => a.seq - b.seq);
    const page = items.slice(0, max);
    return {
      changes: page.filter((i) => i.change).map((i) => i.change!),
      aliases: page.filter((i) => i.alias).map((i) => clone(i.alias!)),
      next_cursor: page.length ? page[page.length - 1].seq : cursor,
      has_more: items.length > max,
    };
  }

  // ---------------------------------------------------------------- invites
  createInvite(uid: string, groupId: string, personId: string): InviteResult {
    if (!this.isGroupMember(uid, groupId)) throw new Error('42501: not a member of this group');
    const p = this.rows.people.get(personId);
    const m = [...this.rows.group_members.values()].find((x) => x.group_id === groupId && x.person_id === personId && !x.deleted_at);
    if (!p || !m || p.user_id) throw new Error('P0001: person is not an unclaimed member of this group');
    return this.newInvite(uid, groupId, personId, 14);
  }

  createGroupInvite(uid: string, groupId: string): InviteResult {
    if (!this.accountInGroup(uid, groupId)) throw new Error('42501: not a member of this group');
    const g = this.rows.groups.get(groupId);
    if (!g || g.deleted_at || g.type === 'direct') throw new Error('invite_not_allowed: not a shared group');
    return this.newInvite(uid, groupId, null, 7);
  }

  private newInvite(uid: string, groupId: string, personId: string | null, days: number): InviteResult {
    const token = `tok_${++this.tokenN}_${Math.random().toString(36).slice(2)}`;
    const expires = Date.now() + days * 86_400_000;
    this.invites.set(token, { group_id: groupId, person_id: personId, by: uid, expires, usedBy: null, revoked: false });
    return { token, expires_at: new Date(expires).toISOString() };
  }

  groupInviteStatus(uid: string, groupId: string): GroupInviteStatus {
    if (!this.accountInGroup(uid, groupId)) throw new Error('42501: not a member of this group');
    const on = [...this.invites.values()].filter((i) => i.group_id === groupId && i.person_id === null && !this.groupLinkProblem(i));
    return { expires_at: on.length ? new Date(Math.max(...on.map((i) => i.expires))).toISOString() : null };
  }

  revokeGroupInvites(uid: string, groupId: string): { revoked: number } {
    if (!this.accountInGroup(uid, groupId)) throw new Error('42501: not a member of this group');
    const on = [...this.invites.values()].filter((i) => i.group_id === groupId && i.person_id === null && !i.revoked);
    for (const i of on) i.revoked = true;
    return { revoked: on.length };
  }

  private activeMembers(gid: string) {
    return [...this.rows.group_members.values()].filter((m) => m.group_id === gid && !m.deleted_at).map((m) => this.rows.people.get(String(m.person_id))!).filter((p) => p && !p.deleted_at);
  }
  private accountInGroup(uid: string, gid: string) {
    return this.activeMembers(gid).some((p) => p.user_id === uid);
  }
  private groupLinkProblem(i: { group_id: string; by: string; expires: number; revoked: boolean }): string | null {
    if (i.revoked || !this.accountInGroup(i.by, i.group_id)) return 'invite_revoked';
    return i.expires < Date.now() ? 'invite_expired' : null;
  }
  /** Side by side in a live group, on a live bill, or paying each other: two people, whatever a link says. */
  private areTwoPeople(a: string, b: string): boolean {
    if (a === b) return false;
    const live = (gid: unknown) => !gid || !this.rows.groups.get(String(gid))?.deleted_at;
    for (const g of this.rows.groups.values()) {
      const ids = g.deleted_at ? [] : this.activeMembers(g.id).map((p) => p.id);
      if (ids.includes(a) && ids.includes(b)) return true;
    }
    for (const e of this.expenses.values()) {
      const ids = [...e.payers, ...e.splits].map((x) => x.person_id);
      if (!e.expense.deleted_at && live(e.expense.group_id) && ids.includes(a) && ids.includes(b)) return true;
    }
    return [...this.rows.settlements.values()].some((s) => !s.deleted_at && live(s.group_id) && [s.from_person_id, s.to_person_id].includes(a) && [s.from_person_id, s.to_person_id].includes(b));
  }

  previewInvite(uid: string, token: string): InvitePreview {
    const inv = this.invites.get(token);
    const g = inv && this.rows.groups.get(inv.group_id);
    if (!inv || !g || g.deleted_at) throw new Error('invite_invalid');
    const active = this.activeMembers(inv.group_id);
    const you = active.find((p) => p.user_id === uid);
    const self = [...this.myPersonIds(uid)][0];
    const members: InviteMember[] = active
      .filter((p) => inv.person_id === null || p.id === inv.person_id)
      .map((p) => ({ id: p.id, name: String(p.display_name), status: p.user_id ? 'joined' : !you && self && this.areTwoPeople(self, p.id) ? 'not_you' : 'free' }));
    if (!you) {
      const problem =
        inv.person_id === null ? this.groupLinkProblem(inv)
        : inv.usedBy ? 'invite_used'
        : inv.expires < Date.now() ? 'invite_expired'
        : !members.length ? 'invite_invalid'
        : members[0].status === 'joined' ? 'invite_taken'
        : null;
      if (problem) throw new Error(problem);
    }
    const from = [...this.rows.people.values()].find((p) => p.user_id === inv.by && !p.deleted_at);
    return {
      kind: inv.person_id === null ? 'group' : 'person',
      group_id: g.id,
      group_name: String(g.name),
      from_name: from ? String(from.display_name) : null,
      expires_at: new Date(inv.expires).toISOString(),
      you: you ? { id: you.id, name: String(you.display_name) } : null,
      members,
    };
  }

  claimGroupInvite(uid: string, token: string, personId: string): ClaimResult {
    const inv = this.invites.get(token);
    if (!inv || inv.person_id !== null) throw new Error('invite_invalid');
    const ph = this.activeMembers(inv.group_id).find((p) => p.id === personId);
    const problem = this.groupLinkProblem(inv);
    if (problem && ph?.user_id !== uid) throw new Error(problem);
    if (!ph) throw new Error('invite_name_gone');
    return { group_id: inv.group_id, person_id: personId, merged_from: this.linkPerson(uid, inv.group_id, personId) };
  }

  claimInvite(uid: string, token: string): ClaimResult {
    const inv = this.invites.get(token);
    if (!inv) throw new Error('invite_invalid');
    if (inv.person_id === null) throw new Error('invite_invalid_group_link');
    if (inv.usedBy) {
      const now = String(this.resolve(inv.person_id));
      if (inv.usedBy === uid && this.rows.people.get(now)?.user_id === uid) return { group_id: inv.group_id, person_id: now, merged_from: null };
      throw new Error('invite_used');
    }
    if (inv.expires < Date.now()) throw new Error('invite_expired');
    const merged_from = this.linkPerson(uid, inv.group_id, inv.person_id);
    inv.usedBy = uid;
    return { group_id: inv.group_id, person_id: inv.person_id, merged_from };
  }

  private linkPerson(uid: string, groupId: string, personId: string): string | null {
    const ph = this.activeMembers(groupId).find((p) => p.id === personId);
    if (!ph || this.rows.groups.get(groupId)?.deleted_at) throw new Error('invite_invalid');
    if (ph.user_id === uid) return null;
    if (ph.user_id) throw new Error('invite_taken');
    if (this.accountInGroup(uid, groupId)) throw new Error('invite_invalid_already_member');
    const old = [...this.rows.people.values()].find((p) => p.user_id === uid && !p.deleted_at && p.id !== ph.id);
    if (old && this.areTwoPeople(old.id, ph.id)) throw new Error('invite_invalid_someone_else');
    const bump = (r: SRow) => {
      r.server_seq = ++this.seq;
    };
    ph.user_id = uid;
    bump(ph);
    if (!old) return null;
    const now = new Date().toISOString();
    for (const m of this.rows.group_members.values()) {
      if (m.person_id !== old.id) continue;
      const dup = [...this.rows.group_members.values()].some((x) => x.group_id === m.group_id && x.person_id === ph.id);
      if (dup) m.deleted_at = m.deleted_at ?? now;
      else m.person_id = ph.id;
      m.rev = Number(m.rev ?? 1) + 1;
      m.updated_at = now;
      bump(m);
    }
    for (const e of this.expenses.values()) {
      let touched = false;
      for (const key of ['payers', 'splits'] as const) {
        const list = e[key] as { id: string; person_id: string; amount_minor: number; input_value?: number | null }[];
        const o = list.find((x) => x.person_id === old.id);
        if (!o) continue;
        touched = true;
        const n = list.find((x) => x.person_id === ph.id);
        if (n) {
          n.amount_minor += o.amount_minor;
          if (key === 'splits') n.input_value = n.input_value != null && o.input_value != null ? n.input_value + o.input_value : null;
          list.splice(list.indexOf(o), 1);
        } else o.person_id = ph.id;
      }
      if (e.expense.created_by === old.id) {
        e.expense.created_by = ph.id;
        touched = true;
      }
      if (touched) bump(e.expense);
    }
    for (const t of ['settlements', 'groups', 'people', 'incomes', 'recurring_rules', 'activity_log', 'messages'] as const) {
      for (const r of this.rows[t].values()) {
        let touched = false;
        for (const c of PERSON_COLS[t] ?? []) {
          if (r[c] === old.id) {
            r[c] = ph.id;
            touched = true;
          }
        }
        if (t === 'settlements' && touched && r.from_person_id === r.to_person_id) r.deleted_at = r.deleted_at ?? now;
        if (touched) bump(r);
      }
    }
    old.deleted_at = now;
    old.user_id = null;
    bump(old);
    this.aliases.push({ old_id: old.id, new_id: ph.id, server_seq: ++this.seq });
    return old.id;
  }
}
